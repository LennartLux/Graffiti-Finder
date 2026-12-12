import type { ArtImage, ArtKind, ArtLink, Artwork, BBox, City } from '../lib/types.ts';
import { getJson, sleep, SourceError } from '../lib/http.ts';
import { safeUrl } from '../lib/text.ts';
import { fetchFiles } from './commons.ts';

const SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

export interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export async function queryOverpass(bbox: BBox): Promise<OsmElement[]> {
  const data =
    `[out:json][timeout:60];` +
    `nwr[artwork_type~"mural|graffiti|street_art"](${bbox.join(',')});out tags center;`;
  let last: unknown;
  for (const [i, url] of SERVERS.entries()) {
    if (i && globalThis.navigator?.onLine === false) break;
    if (i) await sleep(2000);
    try {
      const r = await getJson<{ elements?: OsmElement[]; remark?: string }>(url, {
        body: new URLSearchParams({ data }),
        timeout: 70000,
        tries: 2,
        backoff: 8000,
      });
      // Bei Zeitüberschreitung liefert Overpass Teildaten mit „remark“
      if (!r.elements || r.remark?.includes('error'))
        throw new SourceError('unvollständige Antwort');
      return r.elements;
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

const RESTRICTED = new Set(['private', 'no', 'customers', 'permit']);

export function toArtwork(el: OsmElement, cityId: string): Artwork | undefined {
  const t = el.tags ?? {};
  const lat = el.center?.lat ?? el.lat;
  const lon = el.center?.lon ?? el.lon;
  if (lat === undefined || lon === undefined) return undefined;
  const type = t.artwork_type ?? '';
  const kind: ArtKind = type.includes('graffiti')
    ? 'graffiti'
    : type.includes('mural')
      ? 'mural'
      : 'street_art';
  const links: ArtLink[] = [
    { label: 'Eintrag in OpenStreetMap', url: `https://www.openstreetmap.org/${el.type}/${el.id}` },
  ];
  const add = (label: string, url: string | undefined) => {
    const safe = safeUrl(url);
    if (safe) links.push({ label, url: safe });
  };
  add('Webseite', t.website ?? t.url);
  const wiki = /^([a-z-]+):(.+)$/.exec(t.wikipedia ?? '');
  if (wiki)
    add('Wikipedia', `https://${wiki[1]}.wikipedia.org/wiki/${encodeURIComponent(wiki[2]!)}`);
  if (t.image && !commonsFile(t.image)) add('Bild im Web', t.image);
  if (t.mapillary)
    add(
      'Straßenfoto bei Mapillary',
      `https://www.mapillary.com/app/?pKey=${encodeURIComponent(t.mapillary.split(';')[0]!)}`,
    );
  return {
    id: `osm:${el.type[0]}${el.id}`,
    source: 'osm',
    cityId,
    lat,
    lon,
    title: t['name:de'] ?? t.name,
    artist: t.artist_name?.replace(/;\s*/g, ', '),
    year: t.start_date,
    kind,
    indoor: (!!t.indoor && t.indoor !== 'no') || t.location === 'indoor',
    restricted: RESTRICTED.has(t.access ?? ''),
    description: t['description:de'] ?? t.description,
    images: [],
    links,
    verified: true,
    aliases: [],
  };
}

/** Commons-Dateititel aus einem OSM-Tag, falls es auf eine einzelne Datei zeigt */
export function commonsFile(v: string | undefined): string | undefined {
  if (!v) return undefined;
  let s = v.split(';')[0]!.trim();
  const page = /commons\.wikimedia\.org\/wiki\/((?:File|Datei):[^?#]+)/i.exec(s);
  const upload =
    /upload\.wikimedia\.org\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/?#]+)/i.exec(s);
  try {
    if (page) s = decodeURIComponent(page[1]!);
    else if (upload) s = 'File:' + decodeURIComponent(upload[1]!);
  } catch {
    return undefined;
  }
  if (!/^(File|Datei):/i.test(s)) return undefined;
  s = s
    .replace(/^(File|Datei):\s*/i, '')
    .replace(/_/g, ' ')
    .trim();
  return s ? `File:${s[0]!.toUpperCase()}${s.slice(1)}` : undefined;
}

interface WikidataResponse {
  entities?: Record<
    string,
    { claims?: { P18?: { mainsnak: { datavalue?: { value: string } } }[] } }
  >;
}

async function wikidataImages(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 50) {
    if (i) await sleep(500);
    const params = new URLSearchParams({
      action: 'wbgetentities',
      format: 'json',
      origin: '*',
      props: 'claims',
      ids: ids.slice(i, i + 50).join('|'),
    });
    const r = await getJson<WikidataResponse>('https://www.wikidata.org/w/api.php?' + params);
    for (const [id, e] of Object.entries(r.entities ?? {})) {
      const f = e.claims?.P18?.[0]?.mainsnak.datavalue?.value;
      if (f) out.set(id, `File:${f}`);
    }
  }
  return out;
}

interface PanoramaxItem {
  id: string;
  properties: { license?: string };
  assets: { thumb?: { href: string }; sd?: { href: string } };
  links?: { rel: string; href: string }[];
  providers?: { name: string }[];
}

async function panoramaxImages(ids: string[]): Promise<Map<string, ArtImage>> {
  const out = new Map<string, ArtImage>();
  for (let i = 0; i < ids.length; i += 50) {
    const r = await getJson<{ features?: PanoramaxItem[] }>(
      `https://api.panoramax.xyz/api/search?limit=50&ids=${ids.slice(i, i + 50).join(',')}`,
    );
    for (const f of r.features ?? []) {
      const thumb = safeUrl(f.assets.thumb?.href);
      if (!thumb || !f.properties.license) continue;
      out.set(f.id, {
        thumb,
        full: safeUrl(f.assets.sd?.href) ?? thumb,
        page: `https://api.panoramax.xyz/?pic=${f.id}`,
        author: f.providers?.at(-1)?.name ?? 'Panoramax',
        license: f.properties.license,
        licenseUrl: f.links?.find((l) => l.rel === 'license')?.href,
      });
    }
  }
  return out;
}

const UUID = /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;

type Tagged = { art: Artwork; tags: Record<string, string> };

/** Bilder sind Beiwerk: Fällt ein Bilddienst aus, bleiben die Werke trotzdem erhalten. */
async function attachImages(list: Tagged[], warn: (m: string) => void) {
  const files = new Map<Artwork, string>();
  const qids = new Map<Artwork, string>();
  const pics = new Map<Artwork, string>();
  for (const { art, tags } of list) {
    const f = commonsFile(tags.wikimedia_commons) ?? commonsFile(tags.image);
    if (f) files.set(art, f);
    else if (/^Q\d+$/.test(tags.wikidata ?? '')) qids.set(art, tags.wikidata!);
    const p = UUID.exec(tags.panoramax ?? '');
    if (p) pics.set(art, p[0].toLowerCase());
  }
  try {
    if (qids.size) {
      const m = await wikidataImages([...new Set(qids.values())]);
      for (const [art, q] of qids) if (m.has(q)) files.set(art, m.get(q)!);
    }
    if (files.size) {
      const m = await fetchFiles([...new Set(files.values())]);
      for (const [art, f] of files) {
        const img = m.get(f);
        if (img) art.images.push(img);
      }
    }
  } catch {
    warn('Einige Bilder von Wikimedia fehlen noch.');
  }
  try {
    if (pics.size) {
      const m = await panoramaxImages([...new Set(pics.values())]);
      for (const [art, id] of pics) {
        const img = m.get(id);
        if (img) art.images.push(img);
      }
    }
  } catch {
    warn('Einige Bilder von Panoramax fehlen noch.');
  }
}

export async function fetchOsm(
  city: City,
  warn: (m: string) => void = () => {},
): Promise<Artwork[]> {
  const els = await queryOverpass(city.bbox);
  const list: Tagged[] = els.flatMap((el) => {
    const art = toArtwork(el, city.id);
    return art ? [{ art, tags: el.tags ?? {} }] : [];
  });
  await attachImages(list, warn);
  return list.map((p) => p.art);
}
