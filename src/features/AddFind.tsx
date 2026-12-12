import { useState } from 'react';
import { addFind } from '../lib/actions.ts';
import { errorText, go, locate, positionStore, toast } from '../lib/hooks.ts';
import { shrinkPhoto } from '../lib/image.ts';
import { KIND } from '../lib/labels.ts';
import type { ArtKind, City, LatLon } from '../lib/types.ts';
import { mapApi } from '../map/MapView.tsx';
import { BlobImage, Chip, Icon, SheetFrame } from './ui.tsx';

/** Entwurf bleibt erhalten, während auf der Karte der Ort verschoben wird */
export interface FindDraft {
  place?: LatLon;
  photo?: Blob;
  title: string;
  artist: string;
  kind: ArtKind;
  note: string;
}
export const emptyDraft: FindDraft = { title: '', artist: '', kind: 'graffiti', note: '' };

export function AddFind({
  city,
  draft,
  setDraft,
  pick,
}: {
  city: City | null;
  draft: FindDraft;
  setDraft: (d: FindDraft) => void;
  pick: (label: string, start?: LatLon) => Promise<LatLon | undefined>;
}) {
  const [busy, setBusy] = useState(false);
  const position = positionStore.use();
  const place = draft.place ?? position ?? undefined;
  const set = (p: Partial<FindDraft>) => setDraft({ ...draft, ...p });

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    try {
      const photo = await shrinkPhoto(file);
      // Standort im Moment der Aufnahme festhalten: Android entfernt ihn oft aus der Datei
      const here = draft.place ?? (await locate().catch(() => undefined));
      setDraft({ ...draft, photo, place: here && { lat: here.lat, lon: here.lon } });
      if (!here) toast('Standort nicht gefunden. Setze den Ort bitte auf der Karte.');
    } catch (e) {
      toast(errorText(e));
    }
  }

  async function choose() {
    const p = await pick('Karte verschieben, bis das Kreuz auf dem Werk liegt', place ?? mapApi.center());
    if (p) set({ place: p });
    go({ tab: 'karte', sheet: 'neu' }, true);
  }

  async function save() {
    if (!place) return;
    setBusy(true);
    try {
      const id = await addFind({ ...draft, lat: place.lat, lon: place.lon }, city?.id ?? '');
      setDraft(emptyDraft);
      go({ tab: 'karte', art: id }, true);
      mapApi.flyTo(place);
    } catch (e) {
      toast(`Speichern fehlgeschlagen: ${errorText(e)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetFrame
      title="Eigener Fund"
      footer={
        <button className="btn primary grow" disabled={!place || busy} onClick={() => void save()}>
          Fund speichern
        </button>
      }
    >
      <label className="photo-drop">
        {draft.photo ? (
          <BlobImage blob={draft.photo} alt="Aufgenommenes Foto" />
        ) : (
          <>
            <Icon name="camera" />
            Foto aufnehmen
          </>
        )}
        <input
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => void onPhoto(e.target.files?.[0])}
        />
      </label>
      <div className="row">
        <span className="grow" data-testid="place">
          {draft.place
            ? 'Ort ist gesetzt'
            : position
              ? `Dein Standort (auf ${Math.round(position.accuracy)} m genau)`
              : 'Noch kein Ort gesetzt'}
        </span>
        {!place && (
          <button
            className="btn small"
            onClick={() => void locate().catch((e) => toast(errorText(e)))}
          >
            Mein Standort
          </button>
        )}
        <button className="btn small" onClick={() => void choose()}>
          Auf Karte setzen
        </button>
      </div>
      <fieldset>
        <legend>Art</legend>
        <div className="chips">
          {(Object.entries(KIND) as [ArtKind, string][]).map(([k, label]) => (
            <Chip key={k} on={draft.kind === k} onClick={() => set({ kind: k })}>
              {label}
            </Chip>
          ))}
        </div>
      </fieldset>
      <label className="field">
        Titel
        <input value={draft.title} onChange={(e) => set({ title: e.target.value })} />
      </label>
      <label className="field">
        Künstler
        <input value={draft.artist} onChange={(e) => set({ artist: e.target.value })} />
      </label>
      <label className="field">
        Notiz
        <textarea rows={2} value={draft.note} onChange={(e) => set({ note: e.target.value })} />
      </label>
    </SheetFrame>
  );
}
