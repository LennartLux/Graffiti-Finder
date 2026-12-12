import { strFromU8, strToU8, unzip, zip, type AsyncZippable } from 'fflate';
import type { Artwork, City, Photo, SavedRoute, Visit } from '../lib/types.ts';
import { db, getSetting, setSetting, type ManualLink } from '../db/schema.ts';

const FORMAT = 'graffiti-backup';
const VERSION = 1;

interface BackupFile {
  format: typeof FORMAT;
  version: number;
  createdAt: number;
  artworks: Artwork[];
  visits: Visit[];
  photos: (Omit<Photo, 'blob'> & { type: string })[];
  cities: City[];
  routes: SavedRoute[];
  links: ManualLink[];
}

export async function createBackup(d = db): Promise<Blob> {
  const photos = await d.photos.toArray();
  const data: BackupFile = {
    format: FORMAT,
    version: VERSION,
    createdAt: Date.now(),
    artworks: await d.artworks.toArray(),
    visits: await d.visits.toArray(),
    photos: photos.map(({ id, artworkId, takenAt, blob }) => ({
      id,
      artworkId,
      takenAt,
      type: blob.type || 'image/jpeg',
    })),
    cities: await d.cities.toArray(),
    routes: await d.routes.toArray(),
    links: await d.links.toArray(),
  };
  const files: AsyncZippable = { 'data.json': strToU8(JSON.stringify(data)) };
  for (const p of photos)
    files[`photos/${p.id}`] = [new Uint8Array(await p.blob.arrayBuffer()), { level: 0 }];
  const bytes = await new Promise<Uint8Array>((ok, fail) =>
    zip(files, (e, out) => (e ? fail(e) : ok(out))),
  );
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
}

export async function markBackupDone(d = db): Promise<void> {
  await setSetting('lastBackup', Date.now(), d);
  await setSetting('changes', 0, d);
}

/** Erinnerung nach 20 neuen Einträgen oder 30 Tagen mit Änderungen */
export async function backupDue(d = db): Promise<boolean> {
  const changes = await getSetting('changes', 0, d);
  if (!changes) return false;
  const last = await getSetting('lastBackup', 0, d);
  return changes >= 20 || (last > 0 && Date.now() - last > 30 * 864e5);
}

export interface RestoreResult {
  visits: number;
  photos: number;
}

/**
 * Spielt ein Backup ein und ergänzt vorhandene Daten. Bei Konflikten gewinnt der neuere
 * Eintrag, es wird nichts gelöscht.
 */
export async function restoreBackup(file: Blob, d = db): Promise<RestoreResult> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const files = await new Promise<Record<string, Uint8Array>>((ok, fail) =>
    unzip(buf, (e, out) => (e ? fail(e) : ok(out))),
  ).catch(() => {
    throw new Error('Die Datei ist keine gültige Backup-Datei.');
  });
  let data: BackupFile;
  try {
    data = JSON.parse(strFromU8(files['data.json']!)) as BackupFile;
  } catch {
    throw new Error('Die Datei ist keine gültige Backup-Datei.');
  }
  if (data.format !== FORMAT) throw new Error('Die Datei ist keine gültige Backup-Datei.');
  if (data.version > VERSION)
    throw new Error('Das Backup stammt aus einer neueren App-Version. Bitte zuerst die App aktualisieren.');

  const photos: Photo[] = data.photos.flatMap(({ type, ...p }) => {
    const bytes = files[`photos/${p.id}`];
    return bytes ? [{ ...p, blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type }) }] : [];
  });
  await d.transaction(
    'rw',
    [d.artworks, d.visits, d.photos, d.cities, d.routes, d.links],
    async () => {
      const have = new Set(await d.artworks.toCollection().primaryKeys());
      await d.artworks.bulkAdd(data.artworks.filter((a) => !have.has(a.id)));
      for (const v of data.visits) {
        const cur = await d.visits.get(v.artworkId);
        if (!cur || cur.updatedAt < v.updatedAt) await d.visits.put(v);
      }
      const cityIds = new Set(await d.cities.toCollection().primaryKeys());
      await d.cities.bulkAdd(data.cities.filter((c) => !cityIds.has(c.id)));
      await d.photos.bulkPut(photos);
      await d.routes.bulkPut(data.routes);
      await d.links.bulkPut(data.links);
    },
  );
  return { visits: data.visits.length, photos: photos.length };
}
