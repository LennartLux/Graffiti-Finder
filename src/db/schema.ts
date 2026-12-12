import Dexie, { type EntityTable, type Table } from 'dexie';
import type { Artwork, City, Photo, SavedRoute, Visit } from '../lib/types.ts';

export interface OfflineMap {
  cityId: string;
  blob: Blob;
  maxZoom: number;
  bbox: [number, number, number, number];
  tiles: Record<string, [offset: number, length: number]>;
}

/** Vom Nutzer bestätigt: „from“ ist dasselbe Werk wie „to“ */
export interface ManualLink {
  from: string;
  to: string;
}

export class GraffitiDb extends Dexie {
  artworks!: EntityTable<Artwork, 'id'>;
  visits!: EntityTable<Visit, 'artworkId'>;
  photos!: EntityTable<Photo, 'id'>;
  cities!: EntityTable<City, 'id'>;
  routes!: EntityTable<SavedRoute, 'id'>;
  links!: EntityTable<ManualLink, 'from'>;
  maps!: EntityTable<OfflineMap, 'cityId'>;
  settings!: Table<{ key: string; value: unknown }, string>;

  constructor(name = 'graffiti') {
    super(name);
    this.version(1).stores({
      artworks: 'id, cityId, source',
      visits: 'artworkId',
      photos: 'id, artworkId, takenAt',
      cities: 'id',
      routes: 'id, cityId, createdAt',
      links: 'from',
      maps: 'cityId',
      settings: 'key',
    });
  }
}

export const db = new GraffitiDb();

export async function getSetting<T>(key: string, fallback: T, d = db): Promise<T> {
  return ((await d.settings.get(key))?.value as T | undefined) ?? fallback;
}

export async function setSetting(key: string, value: unknown, d = db): Promise<void> {
  await d.settings.put({ key, value });
}

export const newId = () => crypto.randomUUID();
