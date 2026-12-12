import { useEffect, useState } from 'react';
import { createBackup, markBackupDone, restoreBackup } from '../backup/backup.ts';
import { db, setSetting } from '../db/schema.ts';
import { errorText, toast, useSetting } from '../lib/hooks.ts';
import { formatDate } from '../lib/labels.ts';
import type { City } from '../lib/types.ts';
import { parseImport } from '../sources/importFile.ts';

export async function saveBackup(): Promise<void> {
  const blob = await createBackup();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `graffiti-backup-${new Date().toISOString().slice(0, 10)}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  await markBackupDone();
}

export function More({ city }: { city: City | null }) {
  const lastBackup = useSetting<number>('lastBackup', 0);
  const nearby = useSetting<boolean>('nearby', true);
  const [busy, setBusy] = useState('');
  const [storage, setStorage] = useState('');
  const [persisted, setPersisted] = useState(true);

  useEffect(() => {
    void navigator.storage?.estimate?.().then((e) => {
      setStorage(`${Math.round((e.usage ?? 0) / 1e6)} MB belegt`);
    });
    void navigator.storage?.persisted?.().then(setPersisted);
  }, []);

  async function run(label: string, job: () => Promise<string>) {
    setBusy(label);
    try {
      toast(await job(), undefined, 8000);
    } catch (e) {
      toast(errorText(e), undefined, 8000);
    } finally {
      setBusy('');
    }
  }

  return (
    <main className="panel">
      <h1>Mehr</h1>
      <section className="box">
        <h2>Backup</h2>
        <p>
          Häkchen, Notizen und Fotos liegen nur auf diesem Handy.{' '}
          {lastBackup ? `Letztes Backup: ${formatDate(lastBackup)}.` : 'Du hast noch kein Backup.'}
        </p>
        <div className="row wrap">
          <button
            className="btn primary"
            disabled={!!busy}
            onClick={() =>
              void run('Erstelle Backup …', async () => {
                await saveBackup();
                return 'Backup liegt in deinen Downloads. Kopiere es am besten auch in eine Cloud.';
              })
            }
          >
            Backup erstellen
          </button>
          <label className="btn">
            Wiederherstellen
            <input
              type="file"
              accept=".zip,application/zip"
              hidden
              data-testid="restore"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file)
                  void run('Stelle wieder her …', async () => {
                    const r = await restoreBackup(file);
                    return `Wiederhergestellt: ${r.visits} Einträge und ${r.photos} Fotos.`;
                  });
              }}
            />
          </label>
        </div>
      </section>

      <section className="box">
        <h2>Daten importieren</h2>
        <p>
          Liest CSV, JSON und GeoJSON mit Koordinaten. Importiere nur Daten, die du verwenden darfst. Sie
          bleiben auf diesem Handy.
        </p>
        <label className="btn">
          Datei wählen
          <input
            type="file"
            accept=".csv,.json,.geojson,text/csv,application/json"
            hidden
            data-testid="import"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file)
                void run('Importiere …', async () => {
                  const r = parseImport(await file.text(), file.name, city?.id ?? '');
                  await db.artworks.bulkPut(r.artworks);
                  return (
                    `${r.artworks.length} Werke importiert.` +
                    (r.skipped ? ` ${r.skipped} Zeilen ohne gültige Koordinaten übersprungen.` : '')
                  );
                });
            }}
          />
        </label>
      </section>

      <section className="box">
        <h2>Einstellungen</h2>
        <label className="check">
          <input
            type="checkbox"
            checked={nearby}
            onChange={(e) => void setSetting('nearby', e.target.checked)}
          />
          Vibrieren, wenn ein offenes Werk näher als 50&nbsp;m ist
        </label>
        <small>Funktioniert nur, solange die App geöffnet ist.</small>
        <p>
          {storage}
          {!persisted &&
            '. Android darf die Daten bei Speichermangel löschen. Installiere die App auf dem Startbildschirm, um das zu verhindern.'}
        </p>
      </section>

      <section className="box">
        <h2>Weitere Karten im Netz</h2>
        <p>Diese Sammlungen dürfen nicht übernommen werden. Hier kannst du direkt nachsehen:</p>
        <ul className="links">
          <li>
            <a href="https://streetartcities.com/cities" target="_blank" rel="noreferrer">
              Street Art Cities
            </a>
          </li>
          <li>
            <a href="https://legal-walls.net" target="_blank" rel="noreferrer">
              Legal Walls
            </a>
          </li>
          {city?.name === 'Karlsruhe' && (
            <li>
              <a href="https://m.karlsruhe.de/db/kunst/karte" target="_blank" rel="noreferrer">
                Kunst im öffentlichen Raum, Stadt Karlsruhe
              </a>
            </li>
          )}
        </ul>
      </section>

      <section className="box">
        <h2>Quellen und Lizenzen</h2>
        <p>
          Werke und Straßenkarte: © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>
          -Mitwirkende, Lizenz ODbL. Fotos: Wikimedia Commons und Panoramax, Urheber und Lizenz stehen am
          jeweiligen Bild. Karten: <a href="https://openfreemap.org">OpenFreeMap</a>, OpenMapTiles und{' '}
          <a href="https://protomaps.com">Protomaps</a>. Fußwege: Valhalla, bereitgestellt vom{' '}
          <a href="https://www.fossgis.de">FOSSGIS e.V.</a> Städtesuche: Nominatim.
        </p>
      </section>
      {busy && (
        <p className="busy" role="status">
          {busy}
        </p>
      )}
    </main>
  );
}
