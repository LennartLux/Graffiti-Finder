import { addProtocol, setWorkerUrl, type StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { layers, namedFlavor } from '@protomaps/basemaps';
import { db, type OfflineMap } from '../db/schema.ts';

setWorkerUrl(new URL(workerUrl, document.baseURI).href);

export const ONLINE_STYLE = 'https://tiles.openfreemap.org/styles/bright';

let open: OfflineMap | undefined;

addProtocol('citymap', async ({ url }) => {
  const [cityId, ...tile] = url.replace('citymap://', '').split('/');
  if (open?.cityId !== cityId) open = await db.maps.get(cityId!);
  const pos = open?.tiles[tile.join('/')];
  if (!open || !pos) return { data: new ArrayBuffer(0) };
  const gz = open.blob.slice(pos[0], pos[0] + pos[1]);
  const data = await new Response(
    gz.stream().pipeThrough(new DecompressionStream('gzip')),
  ).arrayBuffer();
  return { data };
});

export function offlineStyle(map: OfflineMap): StyleSpecification {
  const base = new URL('map/', document.baseURI).href;
  const [s, w, n, e] = map.bbox;
  return {
    version: 8,
    glyphs: `${base}fonts/{fontstack}/{range}.pbf`,
    sprite: `${base}light`,
    sources: {
      protomaps: {
        type: 'vector',
        tiles: [`citymap://${map.cityId}/{z}/{x}/{y}`],
        maxzoom: map.maxZoom,
        bounds: [w, s, e, n],
        attribution: '<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>',
      },
    },
    layers: layers('protomaps', namedFlavor('light'), { lang: 'de' }),
  };
}

/** Ohne Netz und ohne Offline-Karte: leerer Grund, die Werke bleiben sichtbar */
export const EMPTY_STYLE: StyleSpecification = {
  version: 8,
  glyphs: `${new URL('map/', document.baseURI).href}fonts/{fontstack}/{range}.pbf`,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#e4e6df' } }],
};
