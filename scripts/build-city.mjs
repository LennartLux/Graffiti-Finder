// Baut ein Stadtpaket: npm run city -- "Karlsruhe" [--no-map] [--only-map] [--maxzoom=15]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { FetchSource, PMTiles } from 'pmtiles';
import { fetchCity, searchCity } from '../src/sources/cities.ts';

const args = process.argv.slice(2);
const name = args.find((a) => !a.startsWith('--'));
if (!name) throw new Error('Aufruf: npm run city -- "Stadtname"');
const maxZoom = Number(args.find((a) => a.startsWith('--maxzoom='))?.split('=')[1] ?? 15);

const [hit] = await searchCity(name);
if (!hit) throw new Error(`Stadt „${name}“ nicht gefunden`);
const { label, ...city } = hit;
const slug = city.name
  .toLowerCase()
  .replace(/ä/g, 'ae')
  .replace(/ö/g, 'oe')
  .replace(/ü/g, 'ue')
  .replace(/ß/g, 'ss')
  .replace(/[^a-z0-9]+/g, '-');
const dir = new URL(`../public/cities/${slug}/`, import.meta.url);
await mkdir(dir, { recursive: true });
console.log(`${label} → public/cities/${slug}`);

const indexFile = new URL('../public/cities/index.json', import.meta.url);
const index = JSON.parse(await readFile(indexFile, 'utf8').catch(() => '[]'));
const entry = { ...index.find((c) => c.city.id === city.id), slug, city };

if (!args.includes('--only-map')) {
  const data = await fetchCity(city);
  data.warnings.forEach((w) => console.warn('!', w));
  if (data.complete.length < 2)
    throw new Error('Paket unvollständig, nichts gespeichert. Bitte später wiederholen.');
  await writeFile(new URL('artworks.json', dir), JSON.stringify(data.artworks));
  entry.builtAt = Date.now();
  entry.count = data.artworks.length;
  const withImage = data.artworks.filter((a) => a.images.length).length;
  console.log(`${data.artworks.length} Werke, ${withImage} mit Bild`);
}

if (!args.includes('--no-map')) {
  const tx = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
  const ty = (lat, z) => {
    const r = (lat * Math.PI) / 180;
    return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
  };
  // Protomaps hält tägliche Ausgaben etwa eine Woche vor
  let source;
  for (let d = 1; d <= 6 && !source; d++) {
    const day = new Date(Date.now() - d * 864e5).toISOString().slice(0, 10).replaceAll('-', '');
    const url = `https://build.protomaps.com/${day}.pmtiles`;
    const r = await fetch(url, { headers: { Range: 'bytes=0-126' } });
    if (r.status === 206) source = url;
  }
  if (!source) throw new Error('Keine aktuelle Protomaps-Karte gefunden');
  const pm = new PMTiles(new FetchSource(source));
  const [s, w, n, e] = city.bbox;
  const jobs = [];
  for (let z = 0; z <= maxZoom; z++)
    for (let x = tx(w, z); x <= tx(e, z); x++)
      for (let y = ty(n, z); y <= ty(s, z); y++) jobs.push([z, x, y]);
  console.log(`${jobs.length} Kartenkacheln aus ${source}`);
  const tiles = {};
  const parts = [];
  let offset = 0;
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const [z, x, y] = jobs[next++];
      let t;
      for (let i = 0; ; i++) {
        try {
          t = await pm.getZxy(z, x, y);
          break;
        } catch (err) {
          if (i === 4) throw err;
          await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
        }
      }
      if (!t) continue;
      const gz = gzipSync(Buffer.from(t.data), { level: 9 });
      tiles[`${z}/${x}/${y}`] = [offset, gz.length];
      offset += gz.length;
      parts.push(gz);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  await writeFile(new URL('map.bin', dir), Buffer.concat(parts));
  await writeFile(new URL('map.json', dir), JSON.stringify({ maxZoom, bbox: city.bbox, tiles }));
  entry.mapBytes = offset;
  console.log(`Offline-Karte: ${(offset / 1e6).toFixed(1)} MB`);
}

const others = index.filter((c) => c.city.id !== city.id);
await writeFile(indexFile, JSON.stringify([...others, entry], null, 2));
