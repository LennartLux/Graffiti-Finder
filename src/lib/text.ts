/** Wörter, die bei Straßenkunst überall vorkommen und nichts über Gleichheit sagen */
const STOP = new Set(
  (
    'graffiti graffito mural murals wandbild wandmalerei street art streetart kunst bild foto panoramio ' +
    'der die das des dem den ein eine und am an im in auf bei von zu zur zum the of by with on at detail'
  ).split(' '),
);

function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function tokens(s: string | undefined, ignore: string[] = []): Set<string> {
  if (!s) return new Set();
  const skip = new Set(ignore.flatMap((x) => norm(x).split(' ')));
  return new Set(
    norm(s)
      .split(' ')
      .filter((t) => t.length > 1 && !/^\d+$/.test(t) && !STOP.has(t) && !skip.has(t)),
  );
}

/** Anteil gemeinsamer Wörter, gemessen am kürzeren Text (0–1) */
export function similarity(a: Set<string>, b: Set<string>): number {
  const min = Math.min(a.size, b.size);
  if (!min) return 0;
  let hit = 0;
  for (const t of a) if (b.has(t)) hit++;
  return hit / min;
}

export function stripHtml(s: string | undefined): string {
  return (s ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Nur http(s)-Adressen aus fremden Daten zulassen */
export function safeUrl(u: string | undefined): string | undefined {
  if (!u) return undefined;
  try {
    const url = new URL(u.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}
