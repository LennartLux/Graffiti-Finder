import { useEffect, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, setSetting } from '../db/schema.ts';
import { removeCity } from '../db/store.ts';
import { closeOverlay, errorText, toast } from '../lib/hooks.ts';
import { formatDate } from '../lib/labels.ts';
import { cacheImages, installMap, installPack, loadCity, loadPacks, type Pack } from '../lib/packs.ts';
import type { City } from '../lib/types.ts';
import { searchCity, type CityHit } from '../sources/cities.ts';
import { SheetFrame } from './ui.tsx';

const MB = (b: number) => `${Math.max(1, Math.round(b / 1e6))} MB`;

export function CitySheet({ active }: { active: City | null }) {
  const cities = useLiveQuery(() => db.cities.orderBy('id').toArray(), []);
  const maps = useLiveQuery(() => db.maps.toCollection().primaryKeys(), []);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<CityHit[]>();
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    loadPacks().then(setPacks, () => {});
  }, []);

  /** Führt eine längere Aktion aus, zeigt den Fortschritt und fängt Fehler ab */
  async function run(label: string, job: () => Promise<string | void>) {
    setBusy(label);
    setNote('');
    try {
      const text = await job();
      if (text) setNote(text);
    } catch (e) {
      setNote(errorText(e));
    } finally {
      setBusy('');
    }
  }

  const search = (e: FormEvent) => {
    e.preventDefault();
    if (!q.trim()) return;
    void run('Suche Stadt …', async () => {
      const list = await searchCity(q.trim()).catch(() => {
        throw new Error('Die Städtesuche ist gerade nicht erreichbar.');
      });
      setHits(list);
      if (!list.length) return `Keine Stadt namens „${q.trim()}“ gefunden.`;
    });
  };

  const load = (city: City) =>
    run(`Lade ${city.name}. Das dauert meist unter einer Minute …`, async () => {
      const pack = packs.find((p) => p.city.id === city.id);
      const known = cities?.some((c) => c.id === city.id);
      if (pack && !known) {
        await installPack(pack);
        setHits(undefined);
        return `${city.name}: ${pack.count} Werke geladen.`;
      }
      const r = await loadCity(city);
      setHits(undefined);
      return [`${city.name}: ${r.count} Werke geladen.`, ...r.warnings].join(' ');
    });

  const saveImages = (city: City) =>
    run('Lade Bilder …', async () => {
      const arts = await db.artworks.where('cityId').equals(city.id).toArray();
      const failed = await cacheImages(arts, (i, n) => setBusy(`Lade Bilder: ${i} von ${n}`));
      return failed
        ? `${failed} Bilder konnten nicht geladen werden. Versuche es später noch einmal.`
        : 'Bilder sind offline verfügbar.';
    });

  const newPacks = packs.filter((p) => !cities?.some((c) => c.id === p.city.id));

  return (
    <SheetFrame title="Stadt wählen">
      <form className="row" onSubmit={search}>
        <input
          type="search"
          placeholder="Stadt suchen"
          aria-label="Stadt suchen"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button className="btn primary" disabled={!!busy}>
          Suchen
        </button>
      </form>
      <p className="busy" role="status">
        {busy || note}
      </p>
      {hits?.map((h) => {
        const { label, ...city } = h;
        return (
          <div className="city" key={h.id}>
            <span className="grow">
              <strong>{h.name}</strong>
              <small>{label}</small>
            </span>
            <button className="btn small primary" disabled={!!busy} onClick={() => void load(city)}>
              Laden
            </button>
          </div>
        );
      })}

      {!!newPacks.length && <h3>Sofort verfügbar</h3>}
      {newPacks.map((p) => (
        <div className="city" key={p.slug}>
          <span className="grow">
            <strong>{p.city.name}</strong>
            <small>{p.count} Werke</small>
          </span>
          <button className="btn small primary" disabled={!!busy} onClick={() => void load(p.city)}>
            Laden
          </button>
        </div>
      ))}

      {!!cities?.length && <h3>Deine Städte</h3>}
      {cities?.map((c) => {
        const pack = packs.find((p) => p.city.id === c.id);
        const hasMap = maps?.includes(c.id);
        return (
          <div className="city block" key={c.id}>
            <div className="row">
              <span className="grow">
                <strong>{c.name}</strong>
                <small>{c.loadedAt ? `Stand ${formatDate(c.loadedAt)}` : ''}</small>
              </span>
              {active?.id === c.id ? (
                <span className="badge">Aktiv</span>
              ) : (
                <button
                  className="btn small primary"
                  onClick={() => {
                    void setSetting('city', c.id);
                    closeOverlay();
                  }}
                >
                  Öffnen
                </button>
              )}
            </div>
            <div className="row wrap">
              <button className="btn small" disabled={!!busy} onClick={() => void load(c)}>
                Aktualisieren
              </button>
              <button className="btn small" disabled={!!busy} onClick={() => void saveImages(c)}>
                Bilder offline
              </button>
              {pack?.mapBytes && !hasMap && (
                <button
                  className="btn small"
                  disabled={!!busy}
                  onClick={() =>
                    void run('Lade Offline-Karte …', async () => {
                      await installMap(pack);
                      return 'Offline-Karte ist bereit.';
                    })
                  }
                >
                  Offline-Karte ({MB(pack.mapBytes)})
                </button>
              )}
              {hasMap && <span className="badge ok">Karte offline</span>}
              <button
                className="btn small danger"
                disabled={!!busy}
                onClick={() => {
                  if (!confirm(`${c.name} entfernen? Häkchen, Notizen und Fotos bleiben gespeichert, geplante Routen nicht.`))
                    return;
                  void removeCity(c.id).then(() => toast(`${c.name} entfernt`));
                }}
              >
                Entfernen
              </button>
            </div>
          </div>
        );
      })}
    </SheetFrame>
  );
}
