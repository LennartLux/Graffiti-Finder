import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AttributionControl,
  Map as GlMap,
  type ExpressionSpecification,
  type GeoJSONSource,
} from 'maplibre-gl';
import { db } from '../db/schema.ts';
import { mainStatus } from '../lib/filter.ts';
import { positionStore, useOnline } from '../lib/hooks.ts';
import { STATUS_COLOR } from '../lib/labels.ts';
import type { ArtItem, City, LatLon, SavedRoute } from '../lib/types.ts';
import { EMPTY_STYLE, offlineStyle, ONLINE_STYLE } from './style.ts';

interface Props {
  city: City | null;
  items: ArtItem[];
  selected?: string;
  route?: SavedRoute;
  /** Fadenkreuz in der Mitte zum Auswählen eines Punktes */
  picking: boolean;
  onSelect: (id: string) => void;
}

let map: GlMap | undefined;

/** Zugriff für andere Ansichten */
export const mapApi = {
  center(): LatLon | undefined {
    const c = map?.getCenter();
    return c && { lat: c.lat, lon: c.lng };
  },
  flyTo(p: LatLon, zoom = 16) {
    map?.flyTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), zoom), duration: 700 });
  },
  fit(points: [number, number][]) {
    if (!map || !points.length) return;
    const lons = points.map((p) => p[0]);
    const lats = points.map((p) => p[1]);
    map.fitBounds(
      [
        [Math.min(...lons), Math.min(...lats)],
        [Math.max(...lons), Math.max(...lats)],
      ],
      { padding: { top: 110, bottom: 190, left: 50, right: 50 }, maxZoom: 16, duration: 700 },
    );
  },
};

const empty = { type: 'FeatureCollection' as const, features: [] };

const byStatus: ExpressionSpecification = [
  'match',
  ['get', 'status'],
  'seen',
  STATUS_COLOR.seen,
  'favorite',
  STATUS_COLOR.favorite,
  'gone',
  STATUS_COLOR.gone,
  STATUS_COLOR.open,
];

/** Eigene Ebenen müssen nach jedem Wechsel der Grundkarte neu angelegt werden. */
function addLayers(m: GlMap) {
  if (m.getSource('art')) return;
  const font = ['Noto Sans Regular'];
  m.addSource('route', { type: 'geojson', data: empty });
  m.addSource('art', {
    type: 'geojson',
    data: empty,
    cluster: true,
    clusterRadius: 44,
    clusterMaxZoom: 14,
  });
  m.addSource('stops', { type: 'geojson', data: empty });
  m.addSource('me', { type: 'geojson', data: empty });
  m.addLayer({
    id: 'route-case',
    type: 'line',
    source: 'route',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': '#fff', 'line-width': 9 },
  });
  m.addLayer({
    id: 'route-line',
    type: 'line',
    source: 'route',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': '#2456e6', 'line-width': 5 },
  });
  m.addLayer({
    id: 'clusters',
    type: 'circle',
    source: 'art',
    filter: ['has', 'point_count'],
    paint: {
      'circle-color': '#16181d',
      'circle-radius': ['step', ['get', 'point_count'], 18, 10, 23, 50, 29],
      'circle-stroke-width': 3,
      'circle-stroke-color': '#fff',
    },
  });
  m.addLayer({
    id: 'cluster-count',
    type: 'symbol',
    source: 'art',
    filter: ['has', 'point_count'],
    layout: {
      'text-field': ['get', 'point_count_abbreviated'],
      'text-font': font,
      'text-size': 15,
      'text-allow-overlap': true,
    },
    paint: { 'text-color': '#fff' },
  });
  m.addLayer({
    id: 'art',
    type: 'circle',
    source: 'art',
    filter: ['!', ['has', 'point_count']],
    paint: {
      'circle-color': byStatus,
      'circle-radius': ['case', ['get', 'selected'], 14, 9],
      'circle-stroke-width': 3,
      'circle-stroke-color': ['case', ['get', 'selected'], '#16181d', '#fff'],
      'circle-opacity': ['case', ['get', 'verified'], 1, 0.75],
    },
  });
  m.addLayer({
    id: 'stops',
    type: 'circle',
    source: 'stops',
    paint: {
      'circle-color': ['case', ['get', 'done'], STATUS_COLOR.seen, '#2456e6'],
      'circle-radius': 13,
      'circle-stroke-width': 2.5,
      'circle-stroke-color': '#fff',
    },
  });
  m.addLayer({
    id: 'stop-number',
    type: 'symbol',
    source: 'stops',
    layout: {
      'text-field': ['get', 'n'],
      'text-font': font,
      'text-size': 14,
      'text-allow-overlap': true,
    },
    paint: { 'text-color': '#fff' },
  });
  m.addLayer({
    id: 'me',
    type: 'circle',
    source: 'me',
    paint: {
      'circle-color': '#2456e6',
      'circle-radius': 8,
      'circle-stroke-width': 3,
      'circle-stroke-color': '#fff',
    },
  });
}

const setData = (id: string, data: GeoJSON.GeoJSON) =>
  (map?.getSource(id) as GeoJSONSource | undefined)?.setData(data);

const point = (p: LatLon, properties: Record<string, unknown> = {}): GeoJSON.Feature => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
  properties,
});

export function MapView({ city, items, selected, route, picking, onSelect }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [styleNo, setStyleNo] = useState(0);
  const [onlineFailed, setOnlineFailed] = useState(false);
  const online = useOnline();
  const position = positionStore.use();
  const offline = useLiveQuery(async () => (await db.maps.get(city?.id ?? '')) ?? null, [city?.id]);
  const select = useRef(onSelect);
  select.current = onSelect;

  const mode = online && !onlineFailed ? 'online' : offline ? 'offline' : 'empty';
  const ready = offline !== undefined;

  useEffect(() => setOnlineFailed(false), [online]);

  // Karte anlegen, sobald feststeht, welche Grundkarte passt
  useEffect(() => {
    if (!ready || !box.current) return;
    const style =
      mode === 'online' ? ONLINE_STYLE : mode === 'offline' ? offlineStyle(offline!) : EMPTY_STYLE;
    if (map) {
      map.setStyle(style, { diff: false });
      return;
    }
    const m = new GlMap({
      container: box.current,
      style,
      center: city ? [city.center.lon, city.center.lat] : [10.4, 51.2],
      zoom: city ? 12 : 5,
      maxZoom: 19,
      attributionControl: false,
      pitchWithRotate: false,
      dragRotate: false,
    });
    map = m;
    m.touchZoomRotate.disableRotation();
    m.addControl(new AttributionControl({ compact: true }), 'bottom-left');
    m.on('style.load', () => {
      addLayers(m);
      setStyleNo((n) => n + 1);
    });
    m.on('error', (e) => {
      // Grundkarte nicht ladbar, obwohl das Handy „online“ meldet
      if (!m.isStyleLoaded() && !m.getSource('art')) setOnlineFailed(true);
      console.warn('Karte:', e.error?.message);
    });
    m.on('click', async (e) => {
      const r = 14;
      const hits = m.queryRenderedFeatures(
        [
          [e.point.x - r, e.point.y - r],
          [e.point.x + r, e.point.y + r],
        ],
        { layers: ['stops', 'art', 'clusters'] },
      );
      const f = hits[0];
      if (!f) return;
      if (f.properties.cluster_id !== undefined) {
        const src = m.getSource('art') as GeoJSONSource;
        const zoom = await src.getClusterExpansionZoom(f.properties.cluster_id as number);
        const [lon, lat] = (f.geometry as GeoJSON.Point).coordinates as [number, number];
        m.easeTo({ center: [lon, lat], zoom: Math.min(zoom + 0.3, 18) });
      } else select.current(f.properties.id as string);
    });
  }, [ready, mode, offline?.cityId]);

  useEffect(
    () => () => {
      map?.remove();
      map = undefined;
    },
    [],
  );

  useEffect(() => {
    if (city) map?.jumpTo({ center: [city.center.lon, city.center.lat], zoom: 12 });
  }, [city?.id]);

  useEffect(() => {
    const onRoute = new Set(route?.stopIds);
    setData('art', {
      type: 'FeatureCollection',
      features: items
        .filter((a) => !onRoute.has(a.id))
        .map((a) =>
          point(a, {
            id: a.id,
            status: mainStatus(a),
            selected: a.id === selected,
            verified: a.verified,
          }),
        ),
    });
  }, [items, selected, route, styleNo]);

  const stops = useLiveQuery(() => db.artworks.bulkGet(route?.stopIds ?? []), [route?.stopIds]);
  useEffect(() => {
    setData(
      'route',
      route
        ? {
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: route.geometry },
            properties: {},
          }
        : empty,
    );
    setData('stops', {
      type: 'FeatureCollection',
      features: route
        ? (stops ?? []).flatMap((a, i) =>
            a
              ? [point(a, { id: a.id, n: String(i + 1), done: route.doneIds.includes(a.id) })]
              : [],
          )
        : [],
    });
  }, [route, stops, styleNo]);

  useEffect(() => {
    setData('me', position ? point(position) : empty);
  }, [position, styleNo]);

  return (
    <div className="map">
      <div ref={box} className="map-canvas" data-testid="map" data-mode={mode} />
      {picking && <div className="crosshair" aria-hidden />}
      {mode === 'empty' && ready && (
        <p className="map-note">Keine Verbindung. Werke werden ohne Straßenkarte gezeigt.</p>
      )}
    </div>
  );
}
