import { beforeEach, describe, expect, it } from 'vitest';
import type { Artwork, City } from '../src/lib/types.ts';
import { GraffitiDb } from '../src/db/schema.ts';
import { addPhoto, linkArtworks, removeCity, saveCityData, updateVisit } from '../src/db/store.ts';
import { backupDue, createBackup, markBackupDone, restoreBackup } from '../src/backup/backup.ts';
import { mergeSources } from '../src/sources/merge.ts';
import { cleanTitle, groupPages, type CommonsPage } from '../src/sources/commons.ts';
import { commonsFile, toArtwork } from '../src/sources/overpass.ts';
import { parseCsv, parseImport } from '../src/sources/importFile.ts';

const city: City = {
  id: 'r1',
  name: 'Karlsruhe',
  searchNames: ['Karlsruhe'],
  bbox: [48.9, 8.2, 49.1, 8.6],
  center: { lat: 49, lon: 8.4 },
};
const art = (id: string, p: Partial<Artwork> = {}): Artwork => ({
  id,
  source: id.split(':')[0] as Artwork['source'],
  cityId: 'r1',
  lat: 49,
  lon: 8.4,
  kind: 'mural',
  indoor: false,
  restricted: false,
  images: [],
  links: [],
  verified: true,
  aliases: [],
  ...p,
});
const image = (page: string) => ({ thumb: 't', full: 'f', page, author: 'a', license: 'CC0' });
const both = ['osm', 'commons'] as ('osm' | 'commons')[];

let d: GraffitiDb;
let n = 0;
beforeEach(() => {
  d = new GraffitiDb(`test-${n++}`);
});

describe('Dubletten', () => {
  it('verbindet nahe Werke mit passendem Titel und übernimmt das Bild', () => {
    const r = mergeSources(
      [art('osm:n1', { title: 'Grünstreifen', artist: 'Czolk' })],
      [art('commons:5', { lat: 49.0002, title: 'Gruenstreifen Wandbild Czolk', images: [image('p')] })],
    );
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ id: 'osm:n1', aliases: ['commons:5'] });
    expect(r[0]!.images).toHaveLength(1);
  });
  it('lässt nahe Werke ohne passenden Namen und ferne Werke getrennt', () => {
    expect(mergeSources([art('osm:n1', { title: 'Vogel' })], [art('commons:5', { title: 'Tiger' })])).toHaveLength(2);
    expect(mergeSources([art('osm:n1')], [art('commons:5', { title: 'Graffiti Karlsruhe' })], ['Karlsruhe'])).toHaveLength(2);
    expect(
      mergeSources([art('osm:n1', { title: 'Vogel' })], [art('commons:5', { title: 'Vogel', lat: 49.01 })]),
    ).toHaveLength(2);
  });
  it('fasst mehrere Fotos desselben Ortes zusammen', () => {
    const page = (pageid: number, title: string, lat = 49): CommonsPage => ({
      pageid,
      title,
      coordinates: [{ lat, lon: 8.4 }],
      imageinfo: [
        {
          url: 'https://u/x.jpg?utm=1',
          thumburl: 'https://t/x.jpg?utm=1',
          descriptionurl: `https://c/${pageid}`,
          mime: 'image/jpeg',
          extmetadata: pageid === 3 ? {} : { LicenseShortName: { value: 'CC0' }, Artist: { value: '<a href="x">Max</a>' } },
        },
      ],
    });
    const r = groupPages(
      [page(2, 'File:Free Wall 2.jpg'), page(1, 'File:Free Wall 1.jpg'), page(3, 'File:Anderes.jpg')].map((p) => ({
        page: p,
        prefix: 'Graffiti in',
      })),
      city,
    );
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ id: 'commons:1', title: 'Free Wall', aliases: ['commons:2'] });
    expect(r[0]!.images[0]).toMatchObject({ author: 'Max', thumb: 'https://t/x.jpg' });
    // Ohne erkennbare Lizenz nur Link, kein Bild
    expect(r[1]!.images).toHaveLength(0);
    expect(r[1]!.links[0]!.url).toBe('https://c/3');
  });
});

describe('Quellen lesen', () => {
  it('bereinigt Dateinamen', () => {
    expect(cleanTitle('File:Vogel (Fassadenmalerei) - panoramio (2).jpg')).toBe('Vogel (Fassadenmalerei)');
    expect(cleanTitle('File:20240505 Karlsruhe Mühlburg Free Wall 03.jpg')).toBe('Karlsruhe Mühlburg Free Wall');
  });
  it('erkennt Commons-Dateien in OSM-Tags', () => {
    expect(commonsFile('File:a_b.jpg')).toBe('File:A b.jpg');
    expect(commonsFile('https://commons.wikimedia.org/wiki/File:K%C3%B6ln.jpg')).toBe('File:Köln.jpg');
    expect(commonsFile('Category:Murals')).toBeUndefined();
    expect(commonsFile('https://example.org/a.jpg')).toBeUndefined();
  });
  it('übernimmt keine gefährlichen Links und erkennt Innenräume', () => {
    const a = toArtwork(
      { type: 'way', id: 7, center: { lat: 1, lon: 2 }, tags: { artwork_type: 'mural', website: 'javascript:alert(1)', indoor: 'yes', access: 'private' } },
      'r1',
    )!;
    expect(a).toMatchObject({ id: 'osm:w7', indoor: true, restricted: true });
    expect(a.links).toHaveLength(1);
  });
});

describe('Daten-Update', () => {
  it('lässt Häkchen, Notizen und Fotos unverändert', async () => {
    await saveCityData(city, { artworks: [art('osm:n1'), art('osm:n2')], complete: both, warnings: [] }, d);
    await updateVisit('osm:n1', { seenAt: 5, note: 'toll', rating: 4 }, d);
    await addPhoto('osm:n1', new Blob(['x']), d);
    const before = [await d.visits.toArray(), await d.photos.count()];
    await saveCityData(city, { artworks: [art('osm:n3')], complete: both, warnings: [] }, d);
    expect([await d.visits.toArray(), await d.photos.count()]).toEqual(before);
    expect((await d.artworks.get('osm:n1'))?.stale).toBe(true);
    expect(await d.artworks.get('osm:n2')).toBeUndefined();
  });
  it('löscht nichts, wenn eine Quelle ausgefallen ist', async () => {
    await saveCityData(city, { artworks: [art('osm:n1'), art('commons:9')], complete: both, warnings: [] }, d);
    await saveCityData(city, { artworks: [art('commons:9')], complete: ['commons'], warnings: [] }, d);
    expect(await d.artworks.count()).toBe(2);
  });
  it('trennt verbundene Werke nicht, wenn eine Quelle ausfällt', async () => {
    const joined = art('osm:n1', { aliases: ['commons:9'], images: [image('p')] });
    await saveCityData(city, { artworks: [joined], complete: both, warnings: [] }, d);
    await updateVisit('osm:n1', { seenAt: 5 }, d);
    await saveCityData(city, { artworks: [art('commons:9')], complete: ['commons'], warnings: [] }, d);
    expect(await d.artworks.count()).toBe(1);
    await saveCityData(city, { artworks: [art('osm:n1')], complete: ['osm'], warnings: [] }, d);
    const a = (await d.artworks.get('osm:n1'))!;
    expect(a.images).toHaveLength(1);
    expect(a.aliases).toEqual(['commons:9']);
    expect((await d.visits.get('osm:n1'))?.seenAt).toBe(5);
  });
  it('zieht Häkchen um, wenn zwei Einträge verbunden werden, auch nach einem Update', async () => {
    const list = [art('osm:n1'), art('commons:9', { images: [image('p')] })];
    await saveCityData(city, { artworks: list, complete: both, warnings: [] }, d);
    await updateVisit('commons:9', { seenAt: 5, note: 'b' }, d);
    await updateVisit('osm:n1', { favorite: true, note: 'a' }, d);
    await linkArtworks('commons:9', 'osm:n1', d);
    await saveCityData(city, { artworks: list, complete: both, warnings: [] }, d);
    expect(await d.artworks.count()).toBe(1);
    expect(await d.visits.toArray()).toMatchObject([{ artworkId: 'osm:n1', seenAt: 5, favorite: true, note: 'a\nb' }]);
  });
  it('behält beim Entfernen einer Stadt Werke mit eigenen Einträgen', async () => {
    await saveCityData(city, { artworks: [art('osm:n1'), art('osm:n2')], complete: both, warnings: [] }, d);
    await updateVisit('osm:n1', { seenAt: 5 }, d);
    await removeCity('r1', d);
    expect((await d.artworks.toArray()).map((a) => a.id)).toEqual(['osm:n1']);
  });
});

describe('Backup', () => {
  it('stellt alles samt Fotos wieder her', async () => {
    await saveCityData(city, { artworks: [art('osm:n1')], complete: both, warnings: [] }, d);
    await updateVisit('osm:n1', { seenAt: 5, note: 'Grüße', rating: 3 }, d);
    await addPhoto('osm:n1', new Blob([new Uint8Array([1, 2, 3, 255])], { type: 'image/jpeg' }), d);
    const zip = await createBackup(d);
    const e = new GraffitiDb(`test-${n++}`);
    expect(await restoreBackup(zip, e)).toEqual({ visits: 1, photos: 1 });
    expect(await e.visits.toArray()).toEqual(await d.visits.toArray());
    expect(await e.artworks.toArray()).toEqual(await d.artworks.toArray());
    const blob = (await e.photos.toArray())[0]!.blob;
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([1, 2, 3, 255]);
    expect(blob.type).toBe('image/jpeg');
  });
  it('überschreibt neuere Einträge nicht', async () => {
    await updateVisit('osm:n1', { note: 'alt' }, d);
    const zip = await createBackup(d);
    await new Promise((r) => setTimeout(r, 5));
    await updateVisit('osm:n1', { note: 'neu' }, d);
    await restoreBackup(zip, d);
    expect((await d.visits.get('osm:n1'))?.note).toBe('neu');
  });
  it('lehnt fremde Dateien ab', async () => {
    await expect(restoreBackup(new Blob(['kein zip']), d)).rejects.toThrow('keine gültige Backup-Datei');
  });
  it('erinnert nach 20 Änderungen', async () => {
    for (let i = 0; i < 19; i++) await updateVisit('osm:n1', { rating: 1 }, d);
    expect(await backupDue(d)).toBe(false);
    await updateVisit('osm:n1', { rating: 2 }, d);
    expect(await backupDue(d)).toBe(true);
    await markBackupDone(d);
    expect(await backupDue(d)).toBe(false);
  });
});

describe('Import', () => {
  it('liest CSV mit Anführungszeichen, Semikolon und BOM', () => {
    expect(parseCsv('﻿name;lat\r\n"A;""B""\nC";1\r\n')).toEqual([{ name: 'A;"B"\nC', lat: '1' }]);
  });
  it('überspringt Zeilen ohne gültige Koordinaten', () => {
    const r = parseImport('id,title,latitude,longitude\n1,A,49,8.4\n2,B,,\n3,C,999,8\n', 'de-2026-12.csv', 'r1');
    expect(r.skipped).toBe(2);
    expect(r.artworks).toMatchObject([{ id: 'import:de-:1', title: 'A', lat: 49 }]);
  });
  it('liest verschachteltes JSON und GeoJSON', () => {
    const j = parseImport(
      JSON.stringify({ items: [{ id: 1, title: 'A', location: { lat: 49, lng: 8 }, artists: [{ name: 'X' }, { name: 'Y' }] }] }),
      'a.json',
      'r1',
    );
    expect(j.artworks[0]).toMatchObject({ lat: 49, lon: 8, artist: 'X, Y' });
    const g = parseImport(
      JSON.stringify({
        type: 'FeatureCollection',
        features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [8, 49] }, properties: { name: 'G' } }],
      }),
      'a.geojson',
      'r1',
    );
    expect(g.artworks[0]).toMatchObject({ lat: 49, lon: 8, title: 'G' });
  });
  it('meldet kaputte und leere Dateien verständlich', () => {
    expect(() => parseImport('{"a":', 'a.json', 'r1')).toThrow('beschädigt');
    expect(() => parseImport('', 'a.csv', 'r1')).toThrow('keine Einträge');
    expect(() => parseImport('a,b\n1,2', 'a.csv', 'r1')).toThrow('Koordinaten');
  });
});
