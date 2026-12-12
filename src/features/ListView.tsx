import { distance, formatDistance } from '../lib/geo.ts';
import { go, locate, positionStore, toast, errorText } from '../lib/hooks.ts';
import { artTitle, KIND } from '../lib/labels.ts';
import type { ArtItem } from '../lib/types.ts';
import { StatusDot, Thumb } from './ui.tsx';

export function ListView({ items, total }: { items: ArtItem[]; total: number }) {
  const position = positionStore.use();
  const sorted = position
    ? [...items].sort((a, b) => distance(position, a) - distance(position, b))
    : [...items].sort((a, b) => artTitle(a).localeCompare(artTitle(b), 'de'));
  return (
    <main className="panel with-top">
      <div className="list-head">
        <h1>
          {items.length === total ? `${total} Werke` : `${items.length} von ${total} Werken`}
        </h1>
        {!position && (
          <button
            className="btn small"
            onClick={() => void locate().catch((e) => toast(errorText(e)))}
          >
            Nach Entfernung sortieren
          </button>
        )}
      </div>
      {!items.length && (
        <p className="empty">
          {total
            ? 'Kein Werk passt zu Suche und Filter. Setze die Filter zurück, um alle zu sehen.'
            : 'Hier sind noch keine Werke eingetragen. Lade eine Stadt oder lege mit + einen eigenen Fund an.'}
        </p>
      )}
      <ul className="cards">
        {sorted.map((a) => (
          <li key={a.id}>
            <button className="card" onClick={() => go({ art: a.id })}>
              <Thumb item={a} />
              <span className="card-text">
                <strong>{artTitle(a)}</strong>
                <small>{[a.artist, a.year, KIND[a.kind]].filter(Boolean).join(' · ')}</small>
                <span className="meta">
                  <StatusDot item={a} />
                  {position && <span>{formatDistance(distance(position, a))}</span>}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
