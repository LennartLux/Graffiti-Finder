import type { LatLon, RouteLeg } from '../lib/types.ts';
import { distance } from '../lib/geo.ts';
import { getJson, sleep } from '../lib/http.ts';
import { orderStops, walkSeconds } from './planner.ts';

const SERVER = 'https://valhalla1.openstreetmap.de/';
/** Der Dienst nimmt höchstens 10 Punkte pro Anfrage an (gemessen am 12.12.2026). */
const MAX_POINTS = 10;
/** So viele Stopps zwischen Start und Ziel sortiert der Dienst selbst, darüber sortiert die App. */
const MAX_OPTIMIZED = MAX_POINTS - 2;

interface Trip {
  locations: { original_index: number }[];
  legs: {
    shape: string;
    summary: { length: number; time: number };
    maneuvers: { instruction: string; length: number }[];
  }[];
}

export interface Path {
  legs: RouteLeg[];
  geometry: [number, number][];
  straight: boolean;
}

export interface OrderedPath<T> extends Path {
  stops: T[];
}

/** Valhalla kodiert Linien mit sechs Nachkommastellen */
export function decodeShape(s: string): [number, number][] {
  const out: [number, number][] = [];
  let i = 0;
  let lat = 0;
  let lon = 0;
  const next = () => {
    let shift = 0;
    let res = 0;
    let b: number;
    do {
      b = s.charCodeAt(i++) - 63;
      res |= (b & 31) << shift;
      shift += 5;
    } while (b >= 32);
    return res & 1 ? ~(res >> 1) : res >> 1;
  };
  while (i < s.length) {
    lat += next();
    lon += next();
    out.push([lon / 1e6, lat / 1e6]);
  }
  return out;
}

// Nutzungsregel des Dienstes: höchstens eine Anfrage pro Sekunde
let queue: Promise<unknown> = Promise.resolve();
function call(endpoint: 'route' | 'optimized_route', points: LatLon[]): Promise<Trip> {
  const run = async () => {
    const json = JSON.stringify({
      locations: points.map(({ lat, lon }) => ({ lat, lon })),
      costing: 'pedestrian',
      language: 'de-DE',
      units: 'kilometers',
    });
    try {
      const url = `${SERVER}${endpoint}?json=${encodeURIComponent(json)}`;
      const r = await getJson<{ trip: Trip }>(url, { timeout: 20000, tries: 2, backoff: 2000 });
      return r.trip;
    } finally {
      await sleep(1100);
    }
  };
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  return p;
}

function toPath(trips: Trip[]): Path {
  const legs: RouteLeg[] = [];
  const geometry: [number, number][] = [];
  for (const t of trips)
    for (const l of t.legs) {
      legs.push({
        distance: l.summary.length * 1000,
        duration: l.summary.time,
        steps: l.maneuvers.map((m) =>
          m.length > 0.01 ? `${m.instruction} (${Math.round(m.length * 1000)} m)` : m.instruction,
        ),
      });
      geometry.push(...decodeShape(l.shape));
    }
  return { legs, geometry, straight: false };
}

function straightPath(points: LatLon[]): Path {
  return {
    legs: points.slice(1).map((p, i) => ({
      distance: distance(points[i]!, p) * 1.3,
      duration: walkSeconds(points[i]!, p),
      steps: [],
    })),
    geometry: points.map((p) => [p.lon, p.lat]),
    straight: true,
  };
}

async function fixedPath(points: LatLon[]): Promise<Path> {
  const trips: Trip[] = [];
  for (let i = 0; i < points.length - 1; i += MAX_POINTS - 1)
    trips.push(await call('route', points.slice(i, i + MAX_POINTS)));
  return toPath(trips);
}

/** Sortiert die Stopps und holt den Fußweg. Ohne Verbindung bleibt eine Luftlinie. */
export async function buildPath<T extends LatLon>(
  start: LatLon,
  stops: T[],
  end?: LatLon,
): Promise<OrderedPath<T>> {
  if (!stops.length) throw new Error('Keine Stopps ausgewählt.');
  const own = orderStops(start, stops, end);
  const points = [start, ...own, ...(end ? [end] : [])];
  try {
    if (end && stops.length > 2 && stops.length <= MAX_OPTIMIZED) {
      const trip = await call('optimized_route', points);
      const order = trip.locations.map((l) => l.original_index).slice(1, -1);
      const sorted = order.map((i) => own[i - 1]).filter((x): x is T => !!x);
      if (sorted.length === stops.length) return { stops: sorted, ...toPath([trip]) };
    }
    return { stops: own, ...(await fixedPath(points)) };
  } catch {
    return { stops: own, ...straightPath(points) };
  }
}
