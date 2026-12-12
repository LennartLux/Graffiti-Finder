import type { LatLon } from './types.ts';

const R = 6371000;
const rad = (d: number) => (d * Math.PI) / 180;

/** Luftlinie in Metern */
export function distance(a: LatLon, b: LatLon): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function validLatLon(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

export function formatDistance(m: number): string {
  if (m < 995) return `${Math.round(m / 10) * 10} m`;
  return `${(m / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} km`;
}

export function formatDuration(seconds: number): string {
  const min = Math.round(seconds / 60);
  if (min < 60) return `${min} Min.`;
  const rest = min % 60;
  return rest ? `${Math.floor(min / 60)} Std. ${rest} Min.` : `${min / 60} Std.`;
}
