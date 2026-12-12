export type ArtKind = 'graffiti' | 'mural' | 'street_art' | 'other';
export type Source = 'osm' | 'commons' | 'import' | 'own';

export interface LatLon {
  lat: number;
  lon: number;
}

/** [Süd, West, Nord, Ost] */
export type BBox = [number, number, number, number];

export interface ArtImage {
  thumb: string;
  full: string;
  page: string;
  author: string;
  license: string;
  licenseUrl?: string;
}

export interface ArtLink {
  label: string;
  url: string;
}

export interface Artwork extends LatLon {
  /** `${source}:${Quell-ID}` – bleibt über Daten-Updates hinweg gleich */
  id: string;
  source: Source;
  cityId: string;
  title?: string;
  artist?: string;
  year?: string;
  kind: ArtKind;
  indoor: boolean;
  restricted: boolean;
  description?: string;
  images: ArtImage[];
  links: ArtLink[];
  /** false = automatisch gefunden, könnte ein Fehltreffer sein */
  verified: boolean;
  /** IDs, die in diesem Eintrag aufgegangen sind */
  aliases: string[];
  /** In der Quelle nicht mehr vorhanden, aber wegen eigener Daten behalten */
  stale?: boolean;
}

export interface Visit {
  artworkId: string;
  seenAt?: number;
  favorite: boolean;
  gone: boolean;
  /** Fehltreffer, vom Nutzer ausgeblendet */
  hidden: boolean;
  rating?: number;
  note?: string;
  updatedAt: number;
}

export interface Photo {
  id: string;
  artworkId: string;
  blob: Blob;
  takenAt: number;
}

export interface City {
  id: string;
  name: string;
  /** Namen für die Suche in Wikimedia-Kategorien */
  searchNames: string[];
  bbox: BBox;
  center: LatLon;
  loadedAt?: number;
}

export interface RouteLeg {
  /** Meter */
  distance: number;
  /** Sekunden */
  duration: number;
  steps: string[];
}

export interface SavedRoute {
  id: string;
  cityId: string;
  createdAt: number;
  start: LatLon;
  end?: LatLon;
  stopIds: string[];
  doneIds: string[];
  legs: RouteLeg[];
  /** [lon, lat][] */
  geometry: [number, number][];
  /** true = Luftlinie, weil kein Routendienst erreichbar war */
  straight: boolean;
  stopMinutes: number;
}

/** Werk samt eigener Einträge, wie es die Oberfläche anzeigt */
export interface ArtItem extends Artwork {
  visit?: Visit;
}
