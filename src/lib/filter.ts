import type { ArtItem, ArtKind, LatLon, Source } from './types.ts';
import { distance } from './geo.ts';
import { tokens } from './text.ts';

export type Status = 'open' | 'seen' | 'favorite' | 'gone';

export interface Filter {
  text: string;
  status: Status[];
  kinds: ArtKind[];
  sources: Source[];
  artist: string;
  /** Meter um den eigenen Standort, 0 = egal */
  radius: number;
  withImage: boolean;
  minRating: number;
  showIndoor: boolean;
  showHidden: boolean;
}

export const DEFAULT_FILTER: Filter = {
  text: '',
  status: [],
  kinds: [],
  sources: [],
  artist: '',
  radius: 0,
  withImage: false,
  minRating: 0,
  showIndoor: false,
  showHidden: false,
};

/** Status für die Farbe auf der Karte, wichtigster zuerst */
export function mainStatus(a: ArtItem): Status {
  if (a.visit?.gone) return 'gone';
  if (a.visit?.seenAt) return 'seen';
  if (a.visit?.favorite) return 'favorite';
  return 'open';
}

function hasStatus(a: ArtItem, s: Status): boolean {
  const v = a.visit;
  if (s === 'favorite') return !!v?.favorite;
  if (s === 'gone') return !!v?.gone;
  if (s === 'seen') return !!v?.seenAt;
  return !v?.seenAt && !v?.gone;
}

export function applyFilter(list: ArtItem[], f: Filter, here?: LatLon): ArtItem[] {
  const words = [...tokens(f.text)];
  const plain = f.text.trim().toLowerCase();
  return list.filter((a) => {
    if (!f.showHidden && a.visit?.hidden) return false;
    if (!f.showIndoor && (a.indoor || a.restricted)) return false;
    if (f.status.length && !f.status.some((s) => hasStatus(a, s))) return false;
    if (f.kinds.length && !f.kinds.includes(a.kind)) return false;
    if (f.sources.length && !f.sources.includes(a.source)) return false;
    if (f.artist && a.artist !== f.artist) return false;
    if (f.withImage && !a.images.length) return false;
    if (f.minRating && (a.visit?.rating ?? 0) < f.minRating) return false;
    if (f.radius && here && distance(here, a) > f.radius) return false;
    if (plain) {
      const hay = [a.title, a.artist, a.description, a.visit?.note].filter(Boolean).join(' ');
      const bag = [...tokens(hay)];
      const byWord = words.length > 0 && words.every((w) => bag.some((t) => t.includes(w)));
      if (!byWord && !hay.toLowerCase().includes(plain)) return false;
    }
    return true;
  });
}

/** Zahl der aktiven Filter für die Anzeige am Knopf */
export function activeCount(f: Filter): number {
  return (Object.keys(DEFAULT_FILTER) as (keyof Filter)[]).filter((k) => {
    if (k === 'text') return false;
    const v = f[k];
    return Array.isArray(v) ? v.length > 0 : v !== DEFAULT_FILTER[k];
  }).length;
}
