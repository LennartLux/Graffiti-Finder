export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class SourceError extends Error {}

/** In Node (Stadtpaket bauen) braucht es eine Kennung, im Browser ist der Header gesperrt. */
const headers: Record<string, string> =
  typeof window === 'undefined' ? { 'User-Agent': 'graffiti-map-citybuilder/0.1' } : {};

export interface FetchOptions {
  timeout?: number;
  tries?: number;
  body?: URLSearchParams;
  backoff?: number;
}

/** Holt JSON und wiederholt bei Überlastung. Fehlerseiten mit Status 200 gelten als Fehler. */
export async function getJson<T>(url: string, opt: FetchOptions = {}): Promise<T> {
  const { timeout = 30000, tries = 3, body, backoff = 3000 } = opt;
  let last = 'unbekannter Fehler';
  for (let i = 0; i < tries; i++) {
    // Ohne Netz sofort aufgeben, statt auf überlastete Server zu warten
    if (typeof navigator !== 'undefined' && navigator.onLine === false)
      throw new SourceError('keine Internetverbindung');
    if (i) await sleep(backoff * 2 ** (i - 1));
    try {
      const r = await fetch(url, {
        method: body ? 'POST' : 'GET',
        body,
        headers,
        signal: AbortSignal.timeout(timeout),
      });
      const text = await r.text();
      if (!r.ok) {
        last = `Status ${r.status}`;
        if (r.status !== 429 && r.status < 500) break;
        continue;
      }
      return JSON.parse(text) as T;
    } catch (e) {
      last = e instanceof SyntaxError ? 'ungültige Antwort' : 'nicht erreichbar';
    }
  }
  throw new SourceError(last);
}
