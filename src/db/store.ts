import type { Artwork, City, Visit } from '../lib/types.ts';
import type { CityData } from '../sources/cities.ts';
import { absorb } from '../sources/merge.ts';
import { db, getSetting, newId, setSetting, type GraffitiDb, type ManualLink } from './schema.ts';

const emptyVisit = (artworkId: string): Visit => ({
  artworkId,
  favorite: false,
  gone: false,
  hidden: false,
  updatedAt: 0,
});

async function countChange(d: GraffitiDb) {
  await setSetting('changes', (await getSetting('changes', 0, d)) + 1, d);
}

export async function updateVisit(
  artworkId: string,
  patch: Partial<Omit<Visit, 'artworkId' | 'updatedAt'>>,
  d = db,
): Promise<void> {
  await d.transaction('rw', d.visits, d.settings, async () => {
    const old = (await d.visits.get(artworkId)) ?? emptyVisit(artworkId);
    await d.visits.put({ ...old, ...patch, artworkId, updatedAt: Date.now() });
    await countChange(d);
  });
}

export async function addPhoto(artworkId: string, blob: Blob, d = db): Promise<void> {
  await d.transaction('rw', d.photos, d.settings, async () => {
    await d.photos.add({ id: newId(), artworkId, blob, takenAt: Date.now() });
    await countChange(d);
  });
}

/** Führt zwei Einträge des Nutzers zusammen, ohne etwas zu verlieren. */
export function mergeVisits(a: Visit | undefined, b: Visit, artworkId: string): Visit {
  if (!a) return { ...b, artworkId };
  const notes = [...new Set([a.note, b.note].filter((n): n is string => !!n?.trim()))];
  const seen = [a.seenAt, b.seenAt].filter((n): n is number => !!n);
  return {
    artworkId,
    seenAt: seen.length ? Math.min(...seen) : undefined,
    favorite: a.favorite || b.favorite,
    gone: a.gone || b.gone,
    hidden: a.hidden && b.hidden,
    rating: a.rating ?? b.rating,
    note: notes.length ? notes.join('\n') : undefined,
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
  };
}

/** Eigene Daten von einer aufgegangenen ID auf den Haupteintrag umziehen */
async function moveUserData(from: string, to: string, d: GraffitiDb) {
  const visit = await d.visits.get(from);
  if (visit) {
    await d.visits.put(mergeVisits(await d.visits.get(to), visit, to));
    await d.visits.delete(from);
  }
  await d.photos.where('artworkId').equals(from).modify({ artworkId: to });
}

function applyLinks(list: Artwork[], links: ManualLink[]): Artwork[] {
  const byId = new Map(list.map((a) => [a.id, a]));
  for (const { from, to } of links) {
    const a = byId.get(to);
    const b = byId.get(from);
    if (!a || !b) continue;
    byId.set(to, absorb(a, b));
    byId.delete(from);
  }
  return [...byId.values()];
}

/** Ist eine Quelle ausgefallen, bleibt die frühere Verbindung zwischen den Quellen bestehen. */
function fillGaps(data: CityData, old: Artwork[]): Artwork[] {
  if (data.complete.length === 2) return data.artworks;
  if (!data.complete.includes('osm')) {
    const absorbed = new Set(old.filter((o) => o.source === 'osm').flatMap((o) => o.aliases));
    return data.artworks.filter((a) => !absorbed.has(a.id));
  }
  const before = new Map(old.map((o) => [o.id, o]));
  return data.artworks.map((a) => {
    const o = before.get(a.id);
    if (!o?.aliases.length) return a;
    const joined = absorb(a, o);
    return { ...joined, aliases: joined.aliases.filter((x) => x !== a.id) };
  });
}

/**
 * Speichert frisch geladene Stadtdaten. Häkchen, Notizen und Fotos bleiben unangetastet:
 * Verschwundene Werke mit eigenen Einträgen werden behalten, Quellen, die gerade
 * ausgefallen sind, werden nicht verändert.
 */
export async function saveCityData(city: City, data: CityData, d = db): Promise<void> {
  await d.transaction(
    'rw',
    [d.artworks, d.visits, d.photos, d.cities, d.links, d.routes],
    async () => {
      const old = await d.artworks.where('cityId').equals(city.id).toArray();
      const loaded = fillGaps(data, old);
      const incoming = applyLinks(loaded, await d.links.toArray());
      const ids = new Set(incoming.map((a) => a.id));
      const covered = new Set(incoming.flatMap((a) => a.aliases));
      const remap = new Map<string, string>();
      for (const art of incoming) {
        for (const alias of art.aliases) {
          await moveUserData(alias, art.id, d);
          remap.set(alias, art.id);
        }
      }
      for (const o of old) {
        if (ids.has(o.id) || (o.source !== 'osm' && o.source !== 'commons')) continue;
        if (covered.has(o.id)) {
          await d.artworks.delete(o.id);
          continue;
        }
        if (!data.complete.includes(o.source)) continue;
        const own =
          (await d.visits.get(o.id)) ?? (await d.photos.where('artworkId').equals(o.id).first());
        if (own) await d.artworks.update(o.id, { stale: true });
        else await d.artworks.delete(o.id);
      }
      await d.artworks.bulkPut(incoming);
      if (remap.size)
        await d.routes
          .where('cityId')
          .equals(city.id)
          .modify((r) => {
            r.doneIds = [...new Set(r.doneIds.map((x) => remap.get(x) ?? x))];
            r.stopIds = r.stopIds.map((x) => remap.get(x) ?? x);
          });
      await d.cities.put({ ...city, loadedAt: Date.now() });
    },
  );
}

/** Nutzer bestätigt: „from“ und „to“ sind dasselbe Werk. */
export async function linkArtworks(from: string, to: string, d = db): Promise<void> {
  await d.transaction('rw', [d.artworks, d.visits, d.photos, d.links], async () => {
    const [a, b] = [await d.artworks.get(to), await d.artworks.get(from)];
    if (!a || !b) return;
    await moveUserData(from, to, d);
    await d.artworks.put(absorb(a, b));
    await d.artworks.delete(from);
    await d.links.put({ from, to });
  });
}

/** Löscht einen selbst angelegten oder importierten Eintrag samt eigener Daten. */
export async function deleteArtwork(id: string, d = db): Promise<void> {
  await d.transaction('rw', [d.artworks, d.visits, d.photos], async () => {
    await d.artworks.delete(id);
    await d.visits.delete(id);
    await d.photos.where('artworkId').equals(id).delete();
  });
}

/** Entfernt eine Stadt. Werke mit eigenen Einträgen bleiben in der Datenbank. */
export async function removeCity(cityId: string, d = db): Promise<void> {
  await d.transaction('rw', [d.artworks, d.visits, d.photos, d.cities, d.maps, d.routes], async () => {
    const keep = new Set([
      ...((await d.visits.toCollection().primaryKeys()) as string[]),
      ...(await d.photos.toArray()).map((p) => p.artworkId),
    ]);
    await d.artworks
      .where('cityId')
      .equals(cityId)
      .filter((a) => a.source !== 'own' && !keep.has(a.id))
      .delete();
    await d.routes.where('cityId').equals(cityId).delete();
    await d.maps.delete(cityId);
    await d.cities.delete(cityId);
  });
}
