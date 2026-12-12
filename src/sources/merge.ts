import type { Artwork } from '../lib/types.ts';
import { distance } from '../lib/geo.ts';
import { similarity, tokens } from '../lib/text.ts';

export const SAME_RADIUS = 40;

/** Nimmt b in a auf. Angaben aus a haben Vorrang. */
export function absorb<T extends Artwork>(a: T, b: Artwork): T {
  const pages = new Set(a.images.map((i) => i.page));
  const urls = new Set(a.links.map((l) => l.url));
  return {
    ...a,
    title: a.title ?? b.title,
    artist: a.artist ?? b.artist,
    year: a.year ?? b.year,
    description: a.description ?? b.description,
    images: [...a.images, ...b.images.filter((i) => !pages.has(i.page))],
    links: [...a.links, ...b.links.filter((l) => !urls.has(l.url))],
    aliases: [...new Set([...a.aliases, b.id, ...b.aliases])],
  };
}

/** Verbindet sichere Dubletten: nah beieinander und Titel, Künstler oder Foto passen. */
export function mergeSources(main: Artwork[], extra: Artwork[], ignore: string[] = []): Artwork[] {
  const result = [...main];
  const rest: Artwork[] = [];
  for (const b of extra) {
    const words = tokens([b.title, b.artist].filter(Boolean).join(' '), ignore);
    let best = -1;
    let bestScore = 0.5;
    result.forEach((a, i) => {
      if (distance(a, b) > SAME_RADIUS) return;
      const samePhoto = a.images.some((x) => b.images.some((y) => y.page === x.page));
      const score = samePhoto
        ? 2
        : Math.max(
            similarity(tokens(a.title, ignore), words),
            similarity(tokens(a.artist, ignore), words),
          );
      if (score >= bestScore) {
        best = i;
        bestScore = score;
      }
    });
    if (best >= 0) result[best] = absorb(result[best]!, b);
    else rest.push(b);
  }
  return [...result, ...rest];
}

/** Unsichere Fälle: Einträge aus anderen Quellen in unmittelbarer Nähe */
export function possibleDuplicates<T extends Artwork>(art: Artwork, all: T[]): T[] {
  return all
    .filter((x) => x.id !== art.id && x.source !== art.source && distance(x, art) <= SAME_RADIUS)
    .sort((x, y) => distance(x, art) - distance(y, art))
    .slice(0, 4);
}
