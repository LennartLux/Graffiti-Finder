import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema.ts';
import { go } from '../lib/hooks.ts';
import { artTitle } from '../lib/labels.ts';
import type { ArtItem, City } from '../lib/types.ts';
import { BlobImage } from './ui.tsx';

function Bar({ label, seen, total }: { label: string; seen: number; total: number }) {
  return (
    <li className="bar">
      <span>
        {label}
        <b>
          {seen} von {total}
        </b>
      </span>
      <i style={{ '--part': total ? seen / total : 0 } as React.CSSProperties} aria-hidden />
    </li>
  );
}

const isSeen = (a: ArtItem) => !!a.visit?.seenAt;

export function Progress({ city, items }: { city: City | null; items: ArtItem[] }) {
  const photos = useLiveQuery(() => db.photos.orderBy('takenAt').reverse().toArray(), []);
  const titles = useLiveQuery(
    async () => new Map((await db.artworks.toArray()).map((a) => [a.id, artTitle(a)])),
    [],
  );
  const cities = useLiveQuery(async () => {
    const [list, arts, visits] = await Promise.all([
      db.cities.toArray(),
      db.artworks.toArray(),
      db.visits.toArray(),
    ]);
    const seen = new Set(visits.filter((v) => v.seenAt).map((v) => v.artworkId));
    const skip = new Set(visits.filter((v) => v.hidden).map((v) => v.artworkId));
    return list.map((c) => {
      const own = arts.filter(
        (a) => a.cityId === c.id && !skip.has(a.id) && (seen.has(a.id) || (!a.indoor && !a.restricted)),
      );
      return { c, total: own.length, seen: own.filter((a) => seen.has(a.id)).length };
    });
  }, []);

  const visible = items.filter(
    (a) => !a.visit?.hidden && (isSeen(a) || (!a.indoor && !a.restricted)),
  );
  const artists = new Map<string, ArtItem[]>();
  for (const a of visible)
    if (a.artist) artists.set(a.artist, [...(artists.get(a.artist) ?? []), a]);
  const topArtists = [...artists]
    .map(([name, list]) => ({ name, total: list.length, seen: list.filter(isSeen).length }))
    .sort((a, b) => b.seen - a.seen || b.total - a.total)
    .slice(0, 12);

  return (
    <main className="panel">
      <h1>Fortschritt</h1>
      {cities?.length ? (
        <ul className="bars">
          {cities.map(({ c, seen, total }) => (
            <Bar key={c.id} label={c.name} seen={seen} total={total} />
          ))}
        </ul>
      ) : (
        <p className="empty">Lade eine Stadt, um deinen Fortschritt zu sehen.</p>
      )}
      {!!topArtists.length && (
        <>
          <h2>Künstler in {city?.name ?? 'deinen Funden'}</h2>
          <ul className="bars">
            {topArtists.map((a) => (
              <Bar key={a.name} label={a.name} seen={a.seen} total={a.total} />
            ))}
          </ul>
        </>
      )}
      <h2>Deine Fotos</h2>
      {photos?.length ? (
        <div className="grid">
          {photos.map((p) => (
            <button key={p.id} onClick={() => go({ art: p.artworkId })} aria-label={titles?.get(p.artworkId) ?? 'Foto'}>
              <BlobImage blob={p.blob} alt={titles?.get(p.artworkId) ?? 'Eigenes Foto'} />
            </button>
          ))}
        </div>
      ) : (
        <p className="empty">Fotos, die du bei einem Werk aufnimmst, erscheinen hier.</p>
      )}
    </main>
  );
}
