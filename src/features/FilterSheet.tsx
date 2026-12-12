import { useMemo } from 'react';
import { setSetting } from '../db/schema.ts';
import { DEFAULT_FILTER, type Filter } from '../lib/filter.ts';
import { closeOverlay, errorText, locate, positionStore, toast } from '../lib/hooks.ts';
import { KIND, SOURCE, STATUS } from '../lib/labels.ts';
import type { ArtItem } from '../lib/types.ts';
import { Chip, SheetFrame } from './ui.tsx';

const toggle = <T,>(list: T[], x: T) =>
  list.includes(x) ? list.filter((y) => y !== x) : [...list, x];
const entries = <K extends string>(o: Record<K, string>) => Object.entries(o) as [K, string][];

export function FilterSheet({
  filter,
  items,
  hits,
}: {
  filter: Filter;
  items: ArtItem[];
  hits: number;
}) {
  const position = positionStore.use();
  const set = (p: Partial<Filter>) => void setSetting('filter', { ...filter, ...p });
  const artists = useMemo(() => {
    const n = new Map<string, number>();
    for (const a of items) if (a.artist) n.set(a.artist, (n.get(a.artist) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'));
  }, [items]);

  async function setRadius(radius: number) {
    if (radius && !position) {
      try {
        await locate();
      } catch (e) {
        toast(errorText(e));
        return;
      }
    }
    set({ radius });
  }

  return (
    <SheetFrame
      title="Filter"
      footer={
        <>
          <button
            className="btn"
            onClick={() => void setSetting('filter', { ...DEFAULT_FILTER, text: filter.text })}
          >
            Zurücksetzen
          </button>
          <button className="btn primary grow" onClick={closeOverlay}>
            {hits === 1 ? '1 Werk zeigen' : `${hits} Werke zeigen`}
          </button>
        </>
      }
    >
      <fieldset>
        <legend>Status</legend>
        <div className="chips">
          {entries(STATUS).map(([k, label]) => (
            <Chip key={k} on={filter.status.includes(k)} onClick={() => set({ status: toggle(filter.status, k) })}>
              {label}
            </Chip>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Art</legend>
        <div className="chips">
          {entries(KIND).map(([k, label]) => (
            <Chip key={k} on={filter.kinds.includes(k)} onClick={() => set({ kinds: toggle(filter.kinds, k) })}>
              {label}
            </Chip>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Umkreis um deinen Standort</legend>
        <div className="chips">
          {[
            [0, 'Egal'],
            [500, '500 m'],
            [1000, '1 km'],
            [2000, '2 km'],
            [5000, '5 km'],
          ].map(([r, label]) => (
            <Chip key={r} on={filter.radius === r} onClick={() => void setRadius(r as number)}>
              {label}
            </Chip>
          ))}
        </div>
      </fieldset>
      <label className="field">
        Künstler
        <select value={filter.artist} onChange={(e) => set({ artist: e.target.value })}>
          <option value="">Alle</option>
          {filter.artist && !artists.some(([a]) => a === filter.artist) && (
            <option value={filter.artist}>{filter.artist} (0)</option>
          )}
          {artists.map(([a, n]) => (
            <option key={a} value={a}>
              {a} ({n})
            </option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend>Deine Bewertung</legend>
        <div className="chips">
          {[0, 3, 4, 5].map((n) => (
            <Chip key={n} on={filter.minRating === n} onClick={() => set({ minRating: n })}>
              {n === 0 ? 'Egal' : n === 5 ? '5 Sterne' : `Ab ${n} Sternen`}
            </Chip>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Quelle</legend>
        <div className="chips">
          {entries(SOURCE).map(([k, label]) => (
            <Chip key={k} on={filter.sources.includes(k)} onClick={() => set({ sources: toggle(filter.sources, k) })}>
              {label}
            </Chip>
          ))}
        </div>
      </fieldset>
      {(
        [
          ['withImage', 'Nur Werke mit Bild'],
          ['showIndoor', 'Auch Innenräume und private Orte'],
          ['showHidden', 'Auch ausgeblendete Einträge'],
        ] as const
      ).map(([k, label]) => (
        <label className="check" key={k}>
          <input type="checkbox" checked={filter[k]} onChange={(e) => set({ [k]: e.target.checked })} />
          {label}
        </label>
      ))}
    </SheetFrame>
  );
}
