import { db, getSetting, newId, setSetting } from '../db/schema.ts';
import { updateVisit } from '../db/store.ts';
import type { ArtKind, LatLon, SavedRoute } from './types.ts';

/** Hakt einen Stopp auf der laufenden Route ab, egal von wo aus */
export async function finishStop(id: string): Promise<void> {
  const routeId = await getSetting<string | null>('activeRoute', null);
  if (!routeId) return;
  await db.routes
    .where('id')
    .equals(routeId)
    .modify((r: SavedRoute) => {
      if (r.stopIds.includes(id) && !r.doneIds.includes(id)) r.doneIds.push(id);
    });
}

export async function setSeen(id: string, seen: boolean): Promise<void> {
  await updateVisit(id, { seenAt: seen ? Date.now() : undefined });
  if (seen) await finishStop(id);
}

export async function setGone(id: string, gone: boolean): Promise<void> {
  await updateVisit(id, { gone });
  if (gone) await finishStop(id);
}

/** Vormerken für „Meine Auswahl“ in der Routenplanung */
export async function toggleSelection(id: string): Promise<void> {
  const list = await getSetting<string[]>('selection', []);
  await setSetting('selection', list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
}

export interface FindInput extends LatLon {
  title: string;
  artist: string;
  kind: ArtKind;
  note: string;
  photo?: Blob;
}

export async function addFind(f: FindInput, cityId: string): Promise<string> {
  const id = `own:${newId()}`;
  await db.transaction('rw', [db.artworks, db.visits, db.photos, db.settings], async () => {
    await db.artworks.add({
      id,
      source: 'own',
      cityId,
      lat: f.lat,
      lon: f.lon,
      title: f.title.trim() || undefined,
      artist: f.artist.trim() || undefined,
      year: undefined,
      kind: f.kind,
      indoor: false,
      restricted: false,
      images: [],
      links: [],
      verified: true,
      aliases: [],
    });
    await updateVisit(id, { seenAt: Date.now(), note: f.note.trim() || undefined });
    if (f.photo)
      await db.photos.add({ id: newId(), artworkId: id, blob: f.photo, takenAt: Date.now() });
  });
  return id;
}
