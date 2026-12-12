import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema.ts';
import type { ArtItem, City, LatLon } from './types.ts';

/** Kleiner globaler Wert, auf den Komponenten reagieren */
function store<T>(initial: T) {
  let value = initial;
  const subs = new Set<() => void>();
  return {
    get: () => value,
    set(v: T) {
      value = v;
      subs.forEach((f) => f());
    },
    use: () =>
      useSyncExternalStore(
        (f) => {
          subs.add(f);
          return () => subs.delete(f);
        },
        () => value,
      ),
  };
}

// --- Hinweise am unteren Rand ---------------------------------------------

export interface Toast {
  text: string;
  action?: { label: string; run: () => void };
}
export const toastStore = store<Toast | null>(null);
let toastTimer: ReturnType<typeof setTimeout>;
export function toast(text: string, action?: Toast['action'], ms = 5000) {
  clearTimeout(toastTimer);
  toastStore.set({ text, action });
  toastTimer = setTimeout(() => toastStore.set(null), ms);
}
export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

// --- Standort ----------------------------------------------------------------

export interface Position extends LatLon {
  accuracy: number;
  /** Zeitpunkt der Messung */
  at: number;
}
export const positionStore = store<Position | null>(null);
let watch: number | undefined;

const toPosition = (p: GeolocationPosition): Position => ({
  lat: p.coords.latitude,
  lon: p.coords.longitude,
  accuracy: p.coords.accuracy,
  at: Date.now(),
});

function startWatch() {
  watch ??= navigator.geolocation.watchPosition(
    (p) => positionStore.set(toPosition(p)),
    (e) => {
      if (e.code !== e.PERMISSION_DENIED || watch === undefined) return;
      navigator.geolocation.clearWatch(watch);
      watch = undefined;
      positionStore.set(null);
    },
    { enableHighAccuracy: true, maximumAge: 5000 },
  );
}

const FRESH = 60_000;
const USABLE = 15 * 60_000;

/**
 * Fragt den Standort ab. Beim ersten Mal erscheint die Rückfrage von Android.
 * Läuft die Ortung schon, gilt die letzte Messung. Ohne GPS-Empfang (Unterführung,
 * Gebäude) wird eine bis zu 15 Minuten alte Messung genutzt, statt abzubrechen.
 */
export async function locate(): Promise<Position> {
  const known = positionStore.get();
  const age = known && watch !== undefined ? Date.now() - known.at : Infinity;
  if (known && age < FRESH) return known;
  try {
    return await measure(age < USABLE ? 4000 : 15000);
  } catch (e) {
    if (known && age < USABLE && positionStore.get()) return known;
    throw e;
  }
}

function measure(timeout: number): Promise<Position> {
  return new Promise((ok, fail) => {
    if (!('geolocation' in navigator)) {
      fail(new Error('Dieses Gerät liefert keinen Standort.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const pos = toPosition(p);
        positionStore.set(pos);
        startWatch();
        ok(pos);
      },
      (e) =>
        fail(
          new Error(
            e.code === e.PERMISSION_DENIED
              ? 'Der Standort ist gesperrt. Erlaube ihn in den Browser-Einstellungen für diese Seite.'
              : 'Dein Standort wurde nicht gefunden. Versuche es im Freien noch einmal.',
          ),
        ),
      { enableHighAccuracy: true, timeout, maximumAge: 10000 },
    );
  });
}

/** Ist der Standort schon erlaubt, läuft er beim Öffnen gleich mit. */
export async function resumeLocation() {
  try {
    const p = await navigator.permissions.query({ name: 'geolocation' });
    if (p.state === 'granted') startWatch();
  } catch {
    // Ältere Browser kennen die Abfrage nicht, dann startet der Standort per Knopf
  }
}

// --- Verbindung -----------------------------------------------------------------

export function useOnline(): boolean {
  return useSyncExternalStore(
    (f) => {
      window.addEventListener('online', f);
      window.addEventListener('offline', f);
      return () => {
        window.removeEventListener('online', f);
        window.removeEventListener('offline', f);
      };
    },
    () => navigator.onLine,
  );
}

// --- Navigation über die Adresse, damit die Zurück-Taste funktioniert ---------------

export type Tab = 'karte' | 'liste' | 'route' | 'fortschritt' | 'mehr';
export type Sheet = 'filter' | 'stadt' | 'neu';
export interface Nav {
  tab: Tab;
  art?: string;
  sheet?: Sheet;
}

function parseHash(hash: string): Nav {
  const [path, query] = hash.replace(/^#\/?/, '').split('?');
  const q = new URLSearchParams(query);
  return {
    tab: (path || 'karte') as Tab,
    art: q.get('art') ?? undefined,
    sheet: (q.get('sheet') as Sheet | null) ?? undefined,
  };
}

function toHash(n: Nav): string {
  const q = new URLSearchParams();
  if (n.art) q.set('art', n.art);
  if (n.sheet) q.set('sheet', n.sheet);
  const s = q.toString();
  return `#/${n.tab}${s ? `?${s}` : ''}`;
}

export function useNav(): Nav {
  const hash = useSyncExternalStore(
    (f) => {
      window.addEventListener('hashchange', f);
      return () => window.removeEventListener('hashchange', f);
    },
    () => window.location.hash,
  );
  return useMemo(() => parseHash(hash), [hash]);
}

const currentNav = () => parseHash(window.location.hash);

export function go(n: Partial<Nav>, replace = false) {
  const next = toHash({ tab: n.tab ?? currentNav().tab, art: n.art, sheet: n.sheet });
  if (next === window.location.hash) return;
  if (replace) window.location.replace(next);
  else window.location.hash = next;
}

/** Schließt Werk oder Blatt, bleibt im selben Bereich */
export const closeOverlay = () => go({}, true);

// --- Daten -----------------------------------------------------------------------------

export function useSetting<T>(key: string, fallback: T): T {
  const row = useLiveQuery(() => db.settings.get(key), [key]);
  return (row?.value as T | undefined) ?? fallback;
}

/** undefined = lädt noch, null = keine Stadt gewählt */
export function useCity(): City | null | undefined {
  return useLiveQuery(async () => {
    const id = (await db.settings.get('city'))?.value as string | undefined;
    return ((id ? await db.cities.get(id) : undefined) ?? (await db.cities.toCollection().first())) ?? null;
  }, []);
}

/** Alle Werke im Gebiet der Stadt, dazu eigene Funde von überall */
export function useItems(city: City | null | undefined): ArtItem[] | undefined {
  return useLiveQuery(async () => {
    if (city === undefined) return undefined;
    const [arts, visits] = await Promise.all([db.artworks.toArray(), db.visits.toArray()]);
    const byId = new Map(visits.map((v) => [v.artworkId, v]));
    const b = city?.bbox;
    return arts
      .filter(
        (a) =>
          a.source === 'own' ||
          a.cityId === city?.id ||
          (b && a.lat >= b[0] && a.lat <= b[2] && a.lon >= b[1] && a.lon <= b[3]),
      )
      .map((a) => ({ ...a, visit: byId.get(a.id) }));
  }, [city]);
}

/** Zeigt ein Bild aus der Datenbank an und gibt den Speicher danach frei */
export function useBlobUrl(blob: Blob | undefined): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) return;
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}
