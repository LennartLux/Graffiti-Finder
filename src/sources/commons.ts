import type { ArtImage, Artwork, City, LatLon } from '../lib/types.ts';
import { distance } from '../lib/geo.ts';
import { getJson, sleep, SourceError } from '../lib/http.ts';
import { similarity, stripHtml, tokens } from '../lib/text.ts';

const API = 'https://commons.wikimedia.org/w/api.php?';
const PREFIXES = ['Graffiti in', 'Street art in', 'Murals in'];
const MAX_PER_QUERY = 500;

export interface CommonsPage {
  pageid?: number;
  title: string;
  coordinates?: LatLon[];
  imageinfo?: {
    url: string;
    thumburl?: string;
    descriptionurl: string;
    mime?: string;
    extmetadata?: Record<string, { value: string }>;
  }[];
}
interface Response {
  query?: { pages?: CommonsPage[] };
  continue?: Record<string, string | number>;
  error?: { code: string };
}

const PROPS = {
  action: 'query',
  format: 'json',
  formatversion: '2',
  origin: '*',
  prop: 'coordinates|imageinfo',
  colimit: '50',
  iiprop: 'url|extmetadata|mime',
  iiurlwidth: '500',
  iiextmetadatafilter: 'LicenseShortName|LicenseUrl|Artist',
};

async function api(params: Record<string, string>): Promise<Response> {
  const r = await getJson<Response>(API + new URLSearchParams(params), { tries: 4 });
  if (r.error) throw new SourceError(r.error.code);
  return r;
}

const noQuery = (u: string) => u.split('?')[0]!;

/** Bild nur, wenn die Lizenz erkennbar ist – sonst undefined (dann wird nur verlinkt) */
export function pageImage(p: CommonsPage): ArtImage | undefined {
  const ii = p.imageinfo?.[0];
  const license = stripHtml(ii?.extmetadata?.LicenseShortName?.value);
  if (!ii || !license || !ii.thumburl || !ii.mime?.startsWith('image/')) return undefined;
  return {
    thumb: noQuery(ii.thumburl),
    full: noQuery(ii.url),
    page: ii.descriptionurl,
    author: stripHtml(ii.extmetadata?.Artist?.value) || 'unbekannt',
    license,
    licenseUrl: ii.extmetadata?.LicenseUrl?.value,
  };
}

export function cleanTitle(file: string): string {
  return file
    .replace(/^(File|Datei):/i, '')
    .replace(/\.(jpe?g|png|gif|webp|tiff?|svg)$/i, '')
    .replace(/_/g, ' ')
    .replace(/\s*\(\d+\)\s*$/, '')
    .replace(/\s*-\s*(panoramio|geo\.hlipp\.de)\b.*$/i, '')
    .replace(/[\s-]+\d{1,3}$/, '')
    .replace(/^(19|20)\d{6}\s+/, '')
    .trim();
}

/** Lizenz und Vorschaubild zu bekannten Commons-Dateien (Titel mit „File:“) */
export async function fetchFiles(titles: string[]): Promise<Map<string, ArtImage>> {
  const out = new Map<string, ArtImage>();
  for (let i = 0; i < titles.length; i += 50) {
    if (i) await sleep(500);
    const r = await api({ ...PROPS, titles: titles.slice(i, i + 50).join('|') });
    for (const p of r.query?.pages ?? []) {
      const img = pageImage(p);
      if (img) out.set(p.title.replace(/_/g, ' '), img);
    }
  }
  return out;
}

export async function fetchCommons(city: City): Promise<Artwork[]> {
  const pages = new Map<number, { page: CommonsPage; prefix: string }>();
  const [s, w, n, e] = city.bbox;
  const diagonal = distance({ lat: s, lon: w }, { lat: n, lon: e });
  const radius = Math.min(40, Math.ceil(diagonal / 2000) + 1);
  const near = `nearcoord:${radius}km,${city.center.lat},${city.center.lon}`;
  for (const name of city.searchNames) {
    for (const prefix of PREFIXES) {
      let cont: Record<string, string> = {};
      for (let got = 0; got < MAX_PER_QUERY; ) {
        const r = await api({
          ...PROPS,
          generator: 'search',
          gsrnamespace: '6',
          gsrlimit: '50',
          gsrsearch: `deepcat:"${prefix} ${name.replace(/"/g, '')}" ${near}`,
          ...cont,
        });
        const list = r.query?.pages ?? [];
        for (const page of list) {
          if (page.pageid && page.coordinates?.[0] && !pages.has(page.pageid))
            pages.set(page.pageid, { page, prefix });
        }
        got += list.length;
        await sleep(700);
        if (!r.continue || !list.length) break;
        cont = Object.fromEntries(Object.entries(r.continue).map(([k, v]) => [k, String(v)]));
      }
    }
  }
  return groupPages([...pages.values()], city);
}

/** Mehrere Fotos desselben Werks (nah beieinander, ähnlicher Name) werden ein Eintrag. */
export function groupPages(list: { page: CommonsPage; prefix: string }[], city: City): Artwork[] {
  const groups: { art: Artwork; words: Set<string> }[] = [];
  const sorted = [...list].sort((a, b) => a.page.pageid! - b.page.pageid!);
  for (const { page, prefix } of sorted) {
    const { lat, lon } = page.coordinates![0]!;
    const title = cleanTitle(page.title);
    const words = tokens(title, city.searchNames);
    const id = `commons:${page.pageid}`;
    const img = pageImage(page);
    const link = {
      label: 'Foto auf Wikimedia Commons',
      url:
        page.imageinfo?.[0]?.descriptionurl ?? `https://commons.wikimedia.org/?curid=${page.pageid}`,
    };
    const hit = groups.find((g) => {
      if (distance(g.art, { lat, lon }) > 25) return false;
      return g.art.title === title || similarity(g.words, words) >= 0.6;
    });
    if (hit) {
      hit.art.aliases.push(id);
      if (img) hit.art.images.push(img);
      else hit.art.links.push(link);
      continue;
    }
    groups.push({
      words,
      art: {
        id,
        source: 'commons',
        cityId: city.id,
        lat,
        lon,
        title,
        kind:
          prefix === 'Murals in' ? 'mural' : prefix === 'Graffiti in' ? 'graffiti' : 'street_art',
        indoor: false,
        restricted: false,
        images: img ? [img] : [],
        links: [link],
        verified: false,
        aliases: [],
      },
    });
  }
  return groups.map((g) => g.art);
}
