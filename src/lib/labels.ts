import type { ArtItem, ArtKind, Source } from './types.ts';
import type { Status } from './filter.ts';

export const KIND: Record<ArtKind, string> = {
  graffiti: 'Graffiti',
  mural: 'Wandbild',
  street_art: 'Street Art',
  other: 'Sonstiges',
};
export const SOURCE: Record<Source, string> = {
  osm: 'OpenStreetMap',
  commons: 'Wikimedia',
  import: 'Import',
  own: 'Eigener Fund',
};
export const STATUS: Record<Status, string> = {
  open: 'Offen',
  seen: 'Gesehen',
  favorite: 'Favorit',
  gone: 'Nicht mehr da',
};
/** Dieselben Werte stehen als CSS-Variablen in style.css */
export const STATUS_COLOR: Record<Status, string> = {
  open: '#d4145a',
  seen: '#1c8550',
  favorite: '#e09a00',
  gone: '#858a94',
};

export const artTitle = (a: Pick<ArtItem, 'title' | 'kind' | 'artist'>) =>
  a.title || (a.artist ? `${KIND[a.kind]} von ${a.artist}` : `${KIND[a.kind]} ohne Titel`);

export const formatDate = (t: number) =>
  new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
