import type { ArtItem, LatLon } from '../lib/types.ts';
import { distance } from '../lib/geo.ts';

/** Fußwege sind im Schnitt etwa 30 % länger als die Luftlinie */
const DETOUR = 1.3;
const METERS_PER_SECOND = 4.8 / 3.6;

export const walkSeconds = (a: LatLon, b: LatLon) => (distance(a, b) * DETOUR) / METERS_PER_SECOND;

/** end = undefined bedeutet: Die Route darf irgendwo enden. */
export function tourSeconds(start: LatLon, stops: LatLon[], end?: LatLon): number {
  let sum = 0;
  let cur = start;
  for (const s of stops) {
    sum += walkSeconds(cur, s);
    cur = s;
  }
  return end ? sum + walkSeconds(cur, end) : sum;
}

/** Bringt Stopps in eine kurze Reihenfolge: nächster Nachbar, danach 2-opt und Verschieben. */
export function orderStops<T extends LatLon>(start: LatLon, stops: T[], end?: LatLon): T[] {
  const left = [...stops];
  let best: T[] = [];
  let cur: LatLon = start;
  while (left.length) {
    let i = 0;
    for (let j = 1; j < left.length; j++)
      if (distance(cur, left[j]!) < distance(cur, left[i]!)) i = j;
    const [next] = left.splice(i, 1);
    best.push(next!);
    cur = next!;
  }
  let cost = tourSeconds(start, best, end);
  for (let round = 0, better = true; better && round < 40; round++) {
    better = false;
    const tryTour = (t: T[]) => {
      const c = tourSeconds(start, t, end);
      if (c < cost - 0.01) {
        best = t;
        cost = c;
        better = true;
      }
    };
    for (let i = 0; i < best.length - 1; i++)
      for (let j = i + 1; j < best.length; j++)
        tryTour([...best.slice(0, i), ...best.slice(i, j + 1).reverse(), ...best.slice(j + 1)]);
    for (let i = 0; i < best.length; i++)
      for (let j = 0; j < best.length; j++) {
        if (i === j) continue;
        const t = [...best];
        const [x] = t.splice(i, 1);
        t.splice(j, 0, x!);
        tryTour(t);
      }
  }
  return best;
}

/** Wie lohnend ein Werk ist: Favoriten zuerst, dann geprüfte Werke und solche mit Bild */
export function artValue(a: ArtItem): number {
  let v = 1;
  if (a.visit?.favorite) v += 2;
  if (a.images.length) v += 0.5;
  if (a.verified) v += 0.3;
  if (a.visit?.seenAt) v *= 0.2;
  return v;
}

export interface BudgetInput {
  start: LatLon;
  end?: LatLon;
  candidates: ArtItem[];
  minutes: number;
  stopMinutes: number;
  maxStops?: number;
}

/** Füllt das Zeitbudget schrittweise mit dem Werk, das am meisten Wert pro Minute bringt. */
export function selectByBudget(o: BudgetInput): ArtItem[] {
  const { start, end, minutes, stopMinutes, maxStops = 40 } = o;
  const budget = minutes * 60;
  const stay = stopMinutes * 60;
  const left = new Set(o.candidates);
  let tour: ArtItem[] = [];
  while (tour.length < maxStops && left.size) {
    const base = tourSeconds(start, tour, end);
    let pick: { art: ArtItem; pos: number; score: number } | undefined;
    for (const art of left) {
      for (let pos = 0; pos <= tour.length; pos++) {
        const prev = tour[pos - 1] ?? start;
        const next = tour[pos] ?? end;
        const extra =
          walkSeconds(prev, art) +
          (next ? walkSeconds(art, next) - walkSeconds(prev, next) : 0);
        if (base + extra + stay * (tour.length + 1) > budget) continue;
        const score = artValue(art) / (extra + stay + 30);
        if (!pick || score > pick.score) pick = { art, pos, score };
      }
    }
    if (!pick) break;
    left.delete(pick.art);
    tour = orderStops(start, tour.toSpliced(pick.pos, 0, pick.art), end);
  }
  return tour;
}

/** Stopp, dessen Wegfall im Verhältnis zu seinem Wert am meisten Zeit spart */
export function weakestStop(start: LatLon, tour: ArtItem[], end?: LatLon): number {
  let worst = 0;
  let max = -1;
  tour.forEach((a, i) => {
    const without = tour.toSpliced(i, 1);
    const saved = tourSeconds(start, tour, end) - tourSeconds(start, without, end);
    const score = (saved + 60) / artValue(a);
    if (score > max) {
      max = score;
      worst = i;
    }
  });
  return worst;
}
