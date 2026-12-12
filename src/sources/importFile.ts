import type { ArtKind, Artwork } from '../lib/types.ts';
import { validLatLon } from '../lib/geo.ts';
import { safeUrl } from '../lib/text.ts';

type Row = Record<string, unknown>;

export interface ImportResult {
  artworks: Artwork[];
  skipped: number;
}

/** Zerlegt CSV mit Anführungszeichen, Zeilenumbrüchen in Feldern und , ; oder Tab als Trenner */
export function parseCsv(text: string): Row[] {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const sep = [',', ';', '\t'].reduce((best, c) =>
    firstLine.split(c).length > firstLine.split(best).length ? c : best,
  );
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  const head = rows.shift() ?? [];
  return rows
    .filter((r) => r.some((x) => x.trim()))
    .map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
}

const KEYS = {
  lat: ['lat', 'latitude', 'breitengrad', 'y'],
  lon: ['lon', 'lng', 'long', 'longitude', 'laengengrad', 'längengrad', 'x'],
  title: ['title', 'name', 'titel'],
  artist: ['artist', 'artists', 'artist_name', 'artistname', 'kuenstler', 'künstler', 'creator'],
  year: ['year', 'jahr', 'start_date', 'date', 'created', 'created_at'],
  description: ['description', 'beschreibung', 'text'],
  url: ['url', 'link', 'href', 'website', 'permalink'],
  id: ['id', 'uuid', 'slug'],
  kind: ['kind', 'type', 'art', 'artwork_type', 'category'],
};

/** Macht verschachtelte Objekte flach, damit z. B. location.lat gefunden wird */
function flatten(o: Row, depth = 0, out: Row = {}): Row {
  for (const [k, v] of Object.entries(o)) {
    const key = k.toLowerCase();
    if (v && typeof v === 'object' && !Array.isArray(v) && depth < 2) {
      const inner = v as Row;
      if (KEYS.artist.includes(key) && typeof inner.name === 'string') out[key] ??= inner.name;
      else flatten(inner, depth + 1, out);
    } else out[key] ??= v;
  }
  return out;
}

function pick(row: Row, keys: string[]): string | undefined {
  for (const k of keys) {
    const v = row[k];
    if (Array.isArray(v)) {
      const s = v
        .map((x) => (x && typeof x === 'object' ? String((x as Row).name ?? '') : String(x)))
        .filter(Boolean)
        .join(', ');
      if (s) return s;
    } else if ((typeof v === 'string' && v.trim()) || typeof v === 'number') return String(v).trim();
  }
  return undefined;
}

const num = (s: string | undefined) => (s ? Number(s.replace(',', '.')) : NaN);

function toKind(s: string | undefined): ArtKind {
  const t = s?.toLowerCase() ?? '';
  if (t.includes('graffiti')) return 'graffiti';
  if (t.includes('mural') || t.includes('wandbild')) return 'mural';
  if (t.includes('street')) return 'street_art';
  return 'other';
}

function rowsFromJson(j: unknown): Row[] {
  if (Array.isArray(j)) return j.filter((x): x is Row => !!x && typeof x === 'object');
  if (!j || typeof j !== 'object') return [];
  const o = j as Row;
  if (o.type === 'FeatureCollection' && Array.isArray(o.features))
    return o.features.flatMap((f: Row) => {
      const g = f.geometry as { type?: string; coordinates?: number[] } | null;
      if (g?.type !== 'Point' || !g.coordinates) return [{}];
      return [{ id: f.id, ...(f.properties as Row), lon: g.coordinates[0], lat: g.coordinates[1] }];
    });
  const list = Object.values(o).find((v) => Array.isArray(v) && typeof v[0] === 'object');
  return (list as Row[] | undefined) ?? [];
}

export function parseImport(text: string, fileName: string, cityId: string): ImportResult {
  let rows: Row[];
  if (/^\s*[[{]/.test(text)) {
    try {
      rows = rowsFromJson(JSON.parse(text));
    } catch {
      throw new Error('Die JSON-Datei ist beschädigt und kann nicht gelesen werden.');
    }
  } else rows = parseCsv(text);
  if (!rows.length) throw new Error('In der Datei wurden keine Einträge gefunden.');

  const prefix = fileName.replace(/\.[^.]+$/, '').replace(/\d{4}[-_]?\d{2}([-_]?\d{2})?/g, '').toLowerCase();
  const artworks = new Map<string, Artwork>();
  let skipped = 0;
  for (const raw of rows) {
    const r = flatten(raw);
    const lat = num(pick(r, KEYS.lat));
    const lon = num(pick(r, KEYS.lon));
    if (!validLatLon(lat, lon) || (lat === 0 && lon === 0)) {
      skipped++;
      continue;
    }
    const title = pick(r, KEYS.title);
    const url = safeUrl(pick(r, KEYS.url));
    const key = pick(r, KEYS.id) ?? url ?? `${lat.toFixed(5)},${lon.toFixed(5)},${title ?? ''}`;
    const id = `import:${prefix}:${key}`;
    artworks.set(id, {
      id,
      source: 'import',
      cityId,
      lat,
      lon,
      title,
      artist: pick(r, KEYS.artist),
      year: /\b(1[5-9]|20)\d\d\b/.exec(pick(r, KEYS.year) ?? '')?.[0],
      kind: toKind(pick(r, KEYS.kind)),
      indoor: false,
      restricted: false,
      description: pick(r, KEYS.description),
      images: [],
      links: url ? [{ label: 'Eintrag in der Quelle', url }] : [],
      verified: true,
      aliases: [],
    });
  }
  if (!artworks.size)
    throw new Error('Kein Eintrag enthält gültige Koordinaten (Spalten lat/lon oder latitude/longitude).');
  return { artworks: [...artworks.values()], skipped };
}
