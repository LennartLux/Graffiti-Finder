import type { Artwork, City } from './types.ts';
import { db, setSetting, type OfflineMap } from '../db/schema.ts';
import { saveCityData } from '../db/store.ts';
import { fetchCity } from '../sources/cities.ts';

/** Mitgeliefertes Stadtpaket aus public/cities */
export interface Pack {
  slug: string;
  city: City;
  count: number;
  builtAt: number;
  mapBytes?: number;
}

const asset = (path: string) => new URL(path, document.baseURI).href;

async function getAsset(path: string): Promise<Response> {
  const r = await fetch(asset(path)).catch(() => undefined);
  if (!r?.ok) throw new Error('Die Daten konnten nicht geladen werden. Prüfe deine Internetverbindung.');
  return r;
}

export const loadPacks = async (): Promise<Pack[]> =>
  (await getAsset('cities/index.json')).json() as Promise<Pack[]>;

export async function installPack(pack: Pack): Promise<void> {
  const artworks = (await (await getAsset(`cities/${pack.slug}/artworks.json`)).json()) as Artwork[];
  await saveCityData(pack.city, { artworks, complete: ['osm', 'commons'], warnings: [] });
  await setSetting('city', pack.city.id);
}

/** Lädt aktuelle Daten aus dem Netz und gibt Hinweise auf Lücken zurück. */
export async function loadCity(city: City): Promise<{ count: number; warnings: string[] }> {
  const data = await fetchCity(city);
  await saveCityData(city, data);
  await setSetting('city', city.id);
  return { count: data.artworks.length, warnings: data.warnings };
}

export async function installMap(pack: Pack): Promise<void> {
  const meta = (await (await getAsset(`cities/${pack.slug}/map.json`)).json()) as Omit<
    OfflineMap,
    'cityId' | 'blob'
  >;
  const blob = await (await getAsset(`cities/${pack.slug}/map.bin`)).blob();
  if (pack.mapBytes && blob.size !== pack.mapBytes)
    throw new Error('Die Offline-Karte wurde nicht vollständig geladen. Bitte noch einmal versuchen.');
  await db.maps.put({ ...meta, cityId: pack.city.id, blob });
}

const IMAGE_CACHE = 'art-images';

/** Legt Vorschaubilder für unterwegs ab. Gibt zurück, wie viele nicht geladen werden konnten. */
export async function cacheImages(
  arts: Artwork[],
  progress: (done: number, total: number) => void,
): Promise<number> {
  const cache = await caches.open(IMAGE_CACHE);
  const urls = [...new Set(arts.flatMap((a) => a.images.slice(0, 2).map((i) => i.thumb)))];
  let failed = 0;
  for (const [i, url] of urls.entries()) {
    progress(i, urls.length);
    if (await cache.match(url)) continue;
    const r = await fetch(url, { mode: 'cors' }).catch(() => undefined);
    if (r?.ok) await cache.put(url, r);
    else failed++;
    await new Promise((ok) => setTimeout(ok, 120));
  }
  progress(urls.length, urls.length);
  return failed;
}
