import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ArtItem } from '../src/lib/types.ts';
import { activeCount, applyFilter, DEFAULT_FILTER } from '../src/lib/filter.ts';
import { formatDistance, formatDuration } from '../src/lib/geo.ts';
import { orderStops, selectByBudget, tourSeconds } from '../src/routing/planner.ts';
import { buildPath, decodeShape } from '../src/routing/valhalla.ts';

const item = (id: string, lat: number, lon: number, p: Partial<ArtItem> = {}): ArtItem => ({
  id,
  source: 'osm',
  cityId: 'r1',
  lat,
  lon,
  kind: 'mural',
  indoor: false,
  restricted: false,
  images: [],
  links: [],
  verified: true,
  aliases: [],
  ...p,
});
const visit = (p = {}) => ({ artworkId: '', favorite: false, gone: false, hidden: false, updatedAt: 0, ...p });
const start = { lat: 49, lon: 8.4 };

afterEach(() => vi.unstubAllGlobals());

describe('Reihenfolge', () => {
  it('findet auf einer Linie den direkten Weg', () => {
    const stops = [3, 1, 4, 2].map((i) => item(String(i), 49, 8.4 + i / 100));
    expect(orderStops(start, stops).map((s) => s.id)).toEqual(['1', '2', '3', '4']);
  });
  it('ist für kleine Rundwege höchstens 5 % länger als das Optimum', () => {
    const permute = <T,>(a: T[]): T[][] =>
      a.length < 2 ? [a] : a.flatMap((x, i) => permute(a.toSpliced(i, 1)).map((r) => [x, ...r]));
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 10; k++) {
      const stops = Array.from({ length: 7 }, (_, i) => item(String(i), 49 + rnd() / 20, 8.4 + rnd() / 20));
      const best = Math.min(...permute(stops).map((p) => tourSeconds(start, p, start)));
      const got = orderStops(start, stops, start);
      expect(new Set(got).size).toBe(7);
      expect(tourSeconds(start, got, start)).toBeLessThanOrEqual(best * 1.05);
    }
  });
});

describe('Zeitbudget', () => {
  const many = Array.from({ length: 30 }, (_, i) => item(String(i), 49 + (i % 6) / 300, 8.4 + Math.floor(i / 6) / 300));
  it('hält die Zeit ein, auch beim Rundweg', () => {
    for (const minutes of [20, 60, 120]) {
      const t = selectByBudget({ start, end: start, candidates: many, minutes, stopMinutes: 5 });
      expect(t.length).toBeGreaterThan(0);
      expect(tourSeconds(start, t, start) + t.length * 300).toBeLessThanOrEqual(minutes * 60);
    }
  });
  it('bevorzugt Favoriten und meldet unerreichbare Ziele mit einer leeren Auswahl', () => {
    const list = [item('a', 49.003, 8.4), item('b', 48.997, 8.4, { visit: visit({ favorite: true }) })];
    expect(selectByBudget({ start, candidates: list, minutes: 11, stopMinutes: 5 }).map((a) => a.id)).toEqual(['b']);
    expect(selectByBudget({ start, candidates: [item('x', 50, 9)], minutes: 60, stopMinutes: 5 })).toEqual([]);
  });
});

describe('Routendienst', () => {
  it('dekodiert Linien mit sechs Nachkommastellen', () => {
    expect(decodeShape('_izlhA~rlgdF_{geC~ywl@_kwzCn`{nI')).toEqual([
      [-120.2, 38.5],
      [-120.95, 40.7],
      [-126.453, 43.252],
    ]);
  });
  it('liefert ohne Verbindung eine gekennzeichnete Luftlinie', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
    const r = await buildPath(start, [item('a', 49.01, 8.4)]);
    expect(r.straight).toBe(true);
    expect(r.geometry).toHaveLength(2);
    expect(r.legs[0]!.distance).toBeGreaterThan(1000);
  }, 15000);
});

describe('Grenzen des Routendienstes', () => {
  it('schickt nie mehr als 10 Punkte pro Anfrage und verliert keinen Abschnitt', async () => {
    const sizes: number[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      const n = JSON.parse(new URL(url).searchParams.get('json')!).locations.length as number;
      sizes.push(n);
      const leg = { shape: '_izlhA~rlgdF', summary: { length: 1, time: 60 }, maneuvers: [] };
      return new Response(
        JSON.stringify({ trip: { locations: [], legs: Array.from({ length: n - 1 }, () => leg) } }),
      );
    });
    const stops = Array.from({ length: 21 }, (_, i) => item(String(i), 49 + i / 500, 8.4));
    const r = await buildPath(start, stops, start);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(10);
    expect(r.straight).toBe(false);
    expect(r.legs).toHaveLength(22);
  }, 15000);
});

describe('Filter', () => {
  const list = [
    item('a', 49, 8.4, { title: 'Großer Vogel', artist: 'Dome', images: [{} as never] }),
    item('b', 49.02, 8.4, { source: 'commons', kind: 'graffiti', visit: visit({ seenAt: 1, rating: 4, favorite: true }) }),
    item('c', 49, 8.4, { indoor: true }),
    item('d', 49, 8.4, { visit: visit({ hidden: true }) }),
    item('e', 49, 8.4, { visit: visit({ gone: true }) }),
  ];
  const ids = (p: object, here?: typeof start) =>
    applyFilter(list, { ...DEFAULT_FILTER, ...p }, here).map((a) => a.id).join('');
  it('blendet Innenräume und Fehltreffer standardmäßig aus', () => {
    expect(ids({})).toBe('abe');
    expect(ids({ showIndoor: true, showHidden: true })).toBe('abcde');
  });
  it('filtert nach allen Merkmalen', () => {
    expect(ids({ status: ['open'] })).toBe('a');
    expect(ids({ status: ['seen'] })).toBe('b');
    expect(ids({ status: ['favorite'] })).toBe('b');
    expect(ids({ status: ['gone'] })).toBe('e');
    expect(ids({ kinds: ['graffiti'] })).toBe('b');
    expect(ids({ sources: ['commons'] })).toBe('b');
    expect(ids({ artist: 'Dome' })).toBe('a');
    expect(ids({ withImage: true })).toBe('a');
    expect(ids({ minRating: 4 })).toBe('b');
    expect(ids({ radius: 500 }, start)).toBe('ae');
    expect(ids({ text: 'grosser vog' })).toBe('a');
    expect(ids({ text: 'gibtsnicht' })).toBe('');
  });
  it('zählt aktive Filter', () => {
    expect(activeCount({ ...DEFAULT_FILTER, text: 'x', kinds: ['mural'], radius: 500 })).toBe(2);
  });
});

it('formatiert Strecken und Zeiten', () => {
  expect([formatDistance(47), formatDistance(996), formatDistance(1540)]).toEqual(['50 m', '1 km', '1,5 km']);
  expect([formatDuration(300), formatDuration(3600), formatDuration(5400)]).toEqual(['5 Min.', '1 Std.', '1 Std. 30 Min.']);
});
