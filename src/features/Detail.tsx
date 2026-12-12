import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema.ts';
import { addPhoto, deleteArtwork, linkArtworks, updateVisit } from '../db/store.ts';
import { setGone, setSeen, toggleSelection } from '../lib/actions.ts';
import { distance, formatDistance } from '../lib/geo.ts';
import { closeOverlay, errorText, go, positionStore, toast, useSetting } from '../lib/hooks.ts';
import { shrinkPhoto } from '../lib/image.ts';
import { artTitle, formatDate, KIND, SOURCE } from '../lib/labels.ts';
import type { ArtImage, ArtItem } from '../lib/types.ts';
import { possibleDuplicates } from '../sources/merge.ts';
import { BlobImage, Icon, SheetFrame, StatusDot, Thumb } from './ui.tsx';

function Note({ item }: { item: ArtItem }) {
  // undefined = nicht bearbeitet, dann gilt immer der gespeicherte Stand
  const [draft, setDraft] = useState<string>();
  const latest = useRef(draft);
  latest.current = draft;
  const save = async () => {
    const value = latest.current;
    if (value === undefined) return;
    latest.current = undefined;
    await updateVisit(item.id, { note: value.trim() || undefined });
    setDraft((d) => (d === value ? undefined : d));
  };
  // Auch speichern, wenn das Blatt geschlossen wird, ohne das Feld zu verlassen
  useEffect(() => () => void save(), []);
  return (
    <label className="field">
      Notiz
      <textarea
        rows={2}
        value={draft ?? item.visit?.note ?? ''}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void save()}
      />
    </label>
  );
}

function SourceImage({ img, title }: { img: ArtImage; title: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <figure>
      {broken ? (
        <div className="img-missing">Bild ist offline nicht verfügbar</div>
      ) : (
        <a href={img.page} target="_blank" rel="noreferrer">
          <img src={img.thumb} alt={title} crossOrigin="anonymous" onError={() => setBroken(true)} />
        </a>
      )}
      <figcaption>
        Foto: {img.author},{' '}
        {img.licenseUrl ? (
          <a href={img.licenseUrl} target="_blank" rel="noreferrer">
            {img.license}
          </a>
        ) : (
          img.license
        )}
      </figcaption>
    </figure>
  );
}

export function Detail({ item, all }: { item: ArtItem; all: ArtItem[] }) {
  const v = item.visit;
  const position = positionStore.use();
  const photos = useLiveQuery(
    () => db.photos.where('artworkId').equals(item.id).sortBy('takenAt'),
    [item.id],
  );
  const selection = useSetting<string[]>('selection', []);
  const planned = selection.includes(item.id);
  const title = artTitle(item);
  const near = possibleDuplicates(item, all);
  const removable = item.source === 'own' || item.source === 'import';

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    try {
      await addPhoto(item.id, await shrinkPhoto(file));
      if (!v?.seenAt) await setSeen(item.id, true);
      toast('Foto gespeichert');
    } catch (e) {
      toast(errorText(e));
    }
  }

  async function removePhoto(id: string) {
    const photo = await db.photos.get(id);
    if (!photo) return;
    await db.photos.delete(id);
    toast('Foto gelöscht', { label: 'Rückgängig', run: () => void db.photos.put(photo) });
  }

  async function connect(other: ArtItem) {
    // Geprüfte Einträge bleiben der Haupteintrag
    const keepOther = !item.verified && other.verified;
    const [from, to] = keepOther ? [item.id, other.id] : [other.id, item.id];
    await linkArtworks(from, to);
    if (keepOther) go({ art: to }, true);
    toast('Einträge verbunden');
  }

  return (
    <SheetFrame
      title={title}
      footer={
        <>
          <button
            className={`btn grow ${v?.seenAt ? 'seen' : 'primary'}`}
            aria-pressed={!!v?.seenAt}
            onClick={() => void setSeen(item.id, !v?.seenAt)}
          >
            <Icon name="check" />
            {v?.seenAt ? 'Gesehen' : 'Abhaken'}
          </button>
          <button
            className={`btn square ${v?.favorite ? 'fav' : ''}`}
            aria-pressed={!!v?.favorite}
            aria-label="Favorit"
            onClick={() => void updateVisit(item.id, { favorite: !v?.favorite })}
          >
            <Icon name="star" />
          </button>
          <label className="btn square" aria-label="Foto aufnehmen">
            <Icon name="camera" />
            <input
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              onChange={(e) => {
                void onPhoto(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
        </>
      }
    >
      {(!!photos?.length || !!item.images.length) && (
        <div className="gallery">
          {photos?.map((p) => (
            <figure key={p.id}>
              <BlobImage blob={p.blob} alt={`Eigenes Foto: ${title}`} />
              <figcaption>
                Dein Foto, {formatDate(p.takenAt)}{' '}
                <button className="link" onClick={() => void removePhoto(p.id)}>
                  Löschen
                </button>
              </figcaption>
            </figure>
          ))}
          {item.images.map((i) => (
            <SourceImage key={i.page} img={i} title={title} />
          ))}
        </div>
      )}

      <p className="meta">
        <StatusDot item={item} />
        {position && <span>{formatDistance(distance(position, item))} entfernt</span>}
        {v?.seenAt && <span>am {formatDate(v.seenAt)}</span>}
      </p>
      {!item.verified && (
        <p className="hint">
          Automatisch aus einem Foto übernommen. Position und Motiv können abweichen.
        </p>
      )}
      {item.stale && (
        <p className="hint">In der Quelle nicht mehr eingetragen. Deine Einträge bleiben erhalten.</p>
      )}

      <dl className="facts">
        <dt>Künstler</dt>
        <dd>{item.artist ?? 'unbekannt'}</dd>
        <dt>Jahr</dt>
        <dd>{item.year ?? 'unbekannt'}</dd>
        <dt>Art</dt>
        <dd>
          {KIND[item.kind]}
          {item.indoor && ', im Gebäude'}
          {item.restricted && ', nicht frei zugänglich'}
        </dd>
        <dt>Quelle</dt>
        <dd>{SOURCE[item.source]}</dd>
      </dl>
      {item.description && <p>{item.description}</p>}

      <div className="row">
        <a
          className="btn grow"
          target="_blank"
          rel="noreferrer"
          href={`https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${item.lat},${item.lon}`}
        >
          Hinlaufen
        </a>
        <button className="btn grow" aria-pressed={planned} onClick={() => void toggleSelection(item.id)}>
          {planned ? 'Aus Auswahl nehmen' : 'Für Route vormerken'}
        </button>
      </div>

      <fieldset className="stars">
        <legend>Bewertung</legend>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            aria-label={`${n} von 5 Sternen`}
            aria-pressed={(v?.rating ?? 0) >= n}
            onClick={() => void updateVisit(item.id, { rating: v?.rating === n ? undefined : n })}
          >
            <Icon name="star" />
          </button>
        ))}
      </fieldset>
      <Note key={item.id} item={item} />

      {!!near.length && (
        <div className="near">
          <h3>Vielleicht dasselbe Werk?</h3>
          {near.map((o) => (
            <div className="near-row" key={o.id}>
              <Thumb item={o} />
              <button className="link grow" onClick={() => go({ art: o.id }, true)}>
                {artTitle(o)}
              </button>
              <button className="btn small" onClick={() => void connect(o)}>
                Verbinden
              </button>
            </div>
          ))}
        </div>
      )}

      <ul className="links">
        {item.links.map((l) => (
          <li key={l.url}>
            <a href={l.url} target="_blank" rel="noreferrer">
              {l.label}
            </a>
          </li>
        ))}
      </ul>
      <div className="row wrap">
        <button className="btn small" aria-pressed={!!v?.gone} onClick={() => void setGone(item.id, !v?.gone)}>
          {v?.gone ? 'Ist doch noch da' : 'Nicht mehr da'}
        </button>
        <button
          className="btn small"
          onClick={() => {
            const hidden = !v?.hidden;
            void updateVisit(item.id, { hidden });
            if (!hidden) return;
            closeOverlay();
            toast('Eintrag ausgeblendet', {
              label: 'Rückgängig',
              run: () => void updateVisit(item.id, { hidden: false }),
            });
          }}
        >
          {v?.hidden ? 'Wieder einblenden' : 'Kein Graffiti, ausblenden'}
        </button>
        {removable && (
          <button
            className="btn small danger"
            onClick={() => {
              if (!confirm(`„${title}“ mit allen Fotos und Notizen endgültig löschen?`)) return;
              closeOverlay();
              void deleteArtwork(item.id);
            }}
          >
            Eintrag löschen
          </button>
        )}
      </div>
    </SheetFrame>
  );
}
