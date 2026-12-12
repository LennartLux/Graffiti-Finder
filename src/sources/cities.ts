import type { Artwork, City } from '../lib/types.ts';
import { getJson } from '../lib/http.ts';
import { fetchCommons } from './commons.ts';
import { fetchOsm } from './overpass.ts';
import { mergeSources } from './merge.ts';

interface Place {
  osm_type: string;
  osm_id: number;
  lat: string;
  lon: string;
  name: string;
  display_name: string;
  boundingbox: [string, string, string, string];
  namedetails?: Record<string, string>;
}

export interface CityHit extends City {
  label: string;
}

export async function searchCity(q: string): Promise<CityHit[]> {
  const params = new URLSearchParams({
    q,
    format: 'jsonv2',
    limit: '5',
    namedetails: '1',
    'accept-language': 'de',
    featureType: 'settlement',
  });
  const list = await getJson<Place[]>('https://nominatim.openstreetmap.org/search?' + params, {
    tries: 2,
  });
  return list.map((p) => {
    const [s, n, w, e] = p.boundingbox.map(Number) as [number, number, number, number];
    return {
      id: `${p.osm_type[0]}${p.osm_id}`,
      name: p.name,
      label: p.display_name,
      searchNames: [...new Set([p.namedetails?.['name:en'] ?? p.name, p.name])],
      bbox: [s, w, n, e],
      center: { lat: Number(p.lat), lon: Number(p.lon) },
    };
  });
}

export type CitySource = 'osm' | 'commons';

export interface CityData {
  artworks: Artwork[];
  /** Quellen, die vollständig geladen wurden */
  complete: CitySource[];
  warnings: string[];
}

export async function fetchCity(city: City): Promise<CityData> {
  const warnings: string[] = [];
  const complete: CitySource[] = [];
  const [osm, commons] = await Promise.allSettled([
    fetchOsm(city, (m) => warnings.push(m)),
    fetchCommons(city),
  ]);
  if (osm.status === 'fulfilled') complete.push('osm');
  else warnings.push('OpenStreetMap ist gerade überlastet. Versuche es später noch einmal.');
  if (commons.status === 'fulfilled') complete.push('commons');
  else warnings.push('Wikimedia Commons war nicht erreichbar.');
  if (!complete.length)
    throw new Error('Keine Datenquelle erreichbar. Prüfe deine Internetverbindung.');
  const artworks = mergeSources(
    osm.status === 'fulfilled' ? osm.value : [],
    commons.status === 'fulfilled' ? commons.value : [],
    city.searchNames,
  );
  return { artworks, complete, warnings };
}
