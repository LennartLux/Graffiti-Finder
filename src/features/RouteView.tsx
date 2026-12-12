import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, newId, setSetting } from '../db/schema.ts';
import { finishStop, setSeen, toggleSelection } from '../lib/actions.ts';
import { formatDistance, formatDuration } from '../lib/geo.ts';
import { errorText, go, locate, toast, useSetting } from '../lib/hooks.ts';
import { artTitle, formatDate } from '../lib/labels.ts';
import type { ArtItem, City, LatLon, SavedRoute } from '../lib/types.ts';
import { mapApi } from '../map/MapView.tsx';
import { orderStops, selectByBudget, weakestStop } from '../routing/planner.ts';
import { buildPath, type OrderedPath } from '../routing/valhalla.ts';
import { Chip, Icon, Thumb } from './ui.tsx';

interface Form {
  mode: 'budget' | 'selection';
  minutes: number;
  stopMinutes: number;
  start: LatLon | null;
  endMode: 'round' | 'free' | 'point';
  end: LatLon | null;
}
const DEFAULT_FORM: Form = {
  mode: 'budget',
  minutes: 120,
  stopMinutes: 5,
  start: null,
  endMode: 'round',
  end: null,
};

type PickPoint = (label: string, start?: LatLon) => Promise<LatLon | undefined>;

const total = (legs: SavedRoute['legs'], stops: number, stopMinutes: number) =>
  legs.reduce((s, l) => s + l.duration, 0) + stops * stopMinutes * 60;

/** Zeigt die Route nach dem Wechsel zur Karte in voller Größe */
function showOnMap(r: SavedRoute) {
  go({ tab: 'karte' });
  setTimeout(() => mapApi.fit(r.geometry), 50);
}

async function myPlace(): Promise<LatLon> {
  const { lat, lon } = await locate();
  return { lat, lon };
}

export function RouteView({
  city,
  items,
  all,
  active,
  pick,
}: {
  city: City | null;
  items: ArtItem[];
  all: ArtItem[];
  active?: SavedRoute;
  pick: PickPoint;
}) {
  return (
    <main className="panel">
      {active ? (
        <ActiveRoute route={active} all={all} />
      ) : (
        <Planner city={city} items={items} all={all} pick={pick} />
      )}
    </main>
  );
}

function Planner({
  city,
  items,
  all,
  pick,
}: {
  city: City | null;
  items: ArtItem[];
  all: ArtItem[];
  pick: PickPoint;
}) {
  const form = { ...DEFAULT_FORM, ...useSetting<Partial<Form>>('routeForm', {}) };
  const selection = useSetting<string[]>('selection', []);
  const chosen = all.filter((a) => selection.includes(a.id));
  const saved = useLiveQuery(() => db.routes.orderBy('createdAt').reverse().limit(10).toArray(), []);
  const [busy, setBusy] = useState('');
  const set = (p: Partial<Form>) => setSetting('routeForm', { ...form, ...p });
  const open = items.filter((a) => !a.visit?.gone && !a.visit?.seenAt);

  async function choosePoint(key: 'start' | 'end') {
    const p = await pick(
      key === 'start' ? 'Startpunkt wählen' : 'Zielpunkt wählen',
      form[key] ?? city?.center,
    );
    if (p) await set(key === 'start' ? { start: p } : { end: p, endMode: 'point' });
    go({ tab: 'route' }, true);
  }

  async function plan() {
    setBusy('Suche deinen Standort …');
    try {
      const start: LatLon = form.start ?? (await myPlace());
      const end: LatLon | undefined =
        form.endMode === 'round' ? start : form.endMode === 'point' ? (form.end ?? undefined) : undefined;
      setBusy('Berechne die beste Reihenfolge …');
      let stops: ArtItem[];
      if (form.mode === 'selection') stops = orderStops(start, chosen.filter((a) => !a.visit?.gone), end);
      else {
        stops = selectByBudget({
          start,
          end,
          candidates: open,
          minutes: form.minutes,
          stopMinutes: form.stopMinutes,
        });
        if (!stops.length)
          throw new Error(
            open.length
              ? 'In dieser Zeit ist kein Werk erreichbar. Wähle mehr Zeit oder einen näheren Startpunkt.'
              : 'Es gibt keine offenen Werke, die zu deinen Filtern passen.',
          );
      }
      let path: OrderedPath<ArtItem> = await buildPath(start, stops, end);
      // Echte Wege sind manchmal länger als geschätzt: schwächste Stopps streichen
      for (
        let i = 0;
        i < 4 &&
        form.mode === 'budget' &&
        !path.straight &&
        path.stops.length > 1 &&
        total(path.legs, path.stops.length, form.stopMinutes) > form.minutes * 63;
        i++
      ) {
        setBusy('Passe die Route an deine Zeit an …');
        const fewer = path.stops.toSpliced(weakestStop(start, path.stops, end), 1);
        path = await buildPath(start, fewer, end);
      }
      const route: SavedRoute = {
        id: newId(),
        cityId: city?.id ?? '',
        createdAt: Date.now(),
        start,
        end,
        stopIds: path.stops.map((s) => s.id),
        doneIds: [],
        legs: path.legs,
        geometry: path.geometry,
        straight: path.straight,
        stopMinutes: form.stopMinutes,
      };
      await db.routes.add(route);
      await setSetting('activeRoute', route.id);
      showOnMap(route);
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy('');
    }
  }

  return (
    <>
      <h1>Route planen</h1>
      <fieldset>
        <legend>Welche Werke?</legend>
        <div className="chips">
          <Chip on={form.mode === 'budget'} onClick={() => void set({ mode: 'budget' })}>
            Beste in meiner Zeit
          </Chip>
          <Chip on={form.mode === 'selection'} onClick={() => void set({ mode: 'selection' })}>
            Meine Auswahl ({chosen.length})
          </Chip>
        </div>
      </fieldset>
      {form.mode === 'budget' ? (
        <label className="field">
          <span>
            Zeit insgesamt: <strong>{formatDuration(form.minutes * 60)}</strong>
          </span>
          <input
            type="range"
            min={30}
            max={480}
            step={15}
            value={form.minutes}
            onChange={(e) => void set({ minutes: Number(e.target.value) })}
          />
          <small>{open.length} offene Werke passen zu deinen Filtern.</small>
        </label>
      ) : chosen.length ? (
        <ul className="chosen">
          {chosen.map((a) => (
            <li key={a.id}>
              <span className="grow">{artTitle(a)}</span>
              <button className="icon-btn" aria-label={`${artTitle(a)} entfernen`} onClick={() => void toggleSelection(a.id)}>
                <Icon name="close" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Öffne ein Werk und tippe auf „Für Route vormerken“.</p>
      )}
      <label className="field">
        <span>
          Zeit pro Werk: <strong>{form.stopMinutes} Min.</strong>
        </span>
        <input
          type="range"
          min={1}
          max={20}
          value={form.stopMinutes}
          onChange={(e) => void set({ stopMinutes: Number(e.target.value) })}
        />
      </label>
      <fieldset>
        <legend>Start</legend>
        <div className="chips">
          <Chip on={!form.start} onClick={() => void set({ start: null })}>
            Mein Standort
          </Chip>
          <Chip on={!!form.start} onClick={() => void choosePoint('start')}>
            {form.start ? 'Punkt auf der Karte (ändern)' : 'Punkt auf der Karte'}
          </Chip>
        </div>
      </fieldset>
      <fieldset>
        <legend>Ende</legend>
        <div className="chips">
          <Chip on={form.endMode === 'round'} onClick={() => void set({ endMode: 'round' })}>
            Zurück zum Start
          </Chip>
          <Chip on={form.endMode === 'free'} onClick={() => void set({ endMode: 'free' })}>
            Beim letzten Werk
          </Chip>
          <Chip on={form.endMode === 'point'} onClick={() => void choosePoint('end')}>
            {form.endMode === 'point' ? 'Punkt auf der Karte (ändern)' : 'Punkt auf der Karte'}
          </Chip>
        </div>
      </fieldset>
      <button
        className="btn primary wide"
        disabled={!!busy || (form.mode === 'selection' && !chosen.length)}
        onClick={() => void plan()}
      >
        {busy || 'Route berechnen'}
      </button>

      {!!saved?.length && <h2>Frühere Routen</h2>}
      <ul className="chosen">
        {saved?.map((r) => (
          <li key={r.id}>
            <button
              className="link grow"
              onClick={() => {
                void setSetting('activeRoute', r.id);
                showOnMap(r);
              }}
            >
              {formatDate(r.createdAt)}, {r.stopIds.length} Stopps
            </button>
            <button
              className="icon-btn"
              aria-label="Route löschen"
              onClick={() => {
                void db.routes.delete(r.id);
                toast('Route gelöscht', { label: 'Rückgängig', run: () => void db.routes.put(r) });
              }}
            >
              <Icon name="close" />
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

export const nextStop = (r: SavedRoute) => r.stopIds.findIndex((id) => !r.doneIds.includes(id));

/** Hält den Bildschirm an, solange die laufende Route zu sehen ist */
function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | undefined;
    let ended = false;
    const request = async () => {
      if (document.visibilityState !== 'visible') return;
      const l = await navigator.wakeLock?.request('screen').catch(() => undefined);
      if (ended) void l?.release();
      else lock = l;
    };
    void request();
    document.addEventListener('visibilitychange', request);
    return () => {
      ended = true;
      document.removeEventListener('visibilitychange', request);
      void lock?.release();
    };
  }, []);
}

export function NextStopCard({ route, all }: { route: SavedRoute; all: ArtItem[] }) {
  useWakeLock();
  const i = nextStop(route);
  const art = all.find((a) => a.id === route.stopIds[i]);
  if (i < 0)
    return (
      <div className="next">
        <p className="grow">
          <strong>Alle Stopps geschafft!</strong>
        </p>
        <button className="btn" onClick={() => void setSetting('activeRoute', null)}>
          Route beenden
        </button>
      </div>
    );
  const leg = route.legs[i];
  return (
    <div className="next" data-testid="next-stop">
      <button className="next-main" onClick={() => art && go({ art: art.id })}>
        {art && <Thumb item={art} />}
        <span>
          <small>
            Stopp {i + 1} von {route.stopIds.length}
            {leg && ` · ${formatDistance(leg.distance)} · ${formatDuration(leg.duration)}`}
          </small>
          <strong>{art ? artTitle(art) : 'Werk nicht mehr vorhanden'}</strong>
        </span>
      </button>
      <div className="row">
        {art && (
          <button className="btn primary grow" onClick={() => void setSeen(art.id, true)}>
            <Icon name="check" />
            Gesehen
          </button>
        )}
        <button className="btn" onClick={() => void finishStop(route.stopIds[i]!)}>
          Überspringen
        </button>
        {art && (
          <a
            className="btn"
            target="_blank"
            rel="noreferrer"
            href={`https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${art.lat},${art.lon}`}
          >
            Navi
          </a>
        )}
      </div>
    </div>
  );
}

function ActiveRoute({ route, all }: { route: SavedRoute; all: ArtItem[] }) {
  const i = nextStop(route);
  const from = i < 0 ? route.stopIds.length : i;
  const restLegs = route.legs.slice(from);
  const restStops = route.stopIds.filter((id) => !route.doneIds.includes(id)).length;
  const byId = new Map(all.map((a) => [a.id, a]));
  const meters = route.legs.reduce((s, l) => s + l.distance, 0);
  return (
    <>
      <h1>Deine Route</h1>
      <p className="meta big" data-testid="route-summary">
        <span>{route.stopIds.length} Stopps</span>
        <span>{formatDistance(meters)}</span>
        <span>noch {formatDuration(total(restLegs, restStops, route.stopMinutes))}</span>
      </p>
      {route.straight && (
        <p className="hint">
          Der Routendienst war nicht erreichbar. Die Linie zeigt die Luftlinie, Zeiten sind geschätzt.
        </p>
      )}
      <NextStopCard route={route} all={all} />
      {!!route.legs[from]?.steps.length && (
        <details className="steps">
          <summary>Wegbeschreibung zum nächsten Punkt</summary>
          <ol>
            {route.legs[from]!.steps.map((s, n) => (
              <li key={n}>{s}</li>
            ))}
          </ol>
        </details>
      )}
      <ol className="stops">
        {route.stopIds.map((id) => {
          const a = byId.get(id);
          return (
            <li key={id} className={route.doneIds.includes(id) ? 'done' : ''}>
              <button className="link" disabled={!a} onClick={() => go({ art: id })}>
                {a ? artTitle(a) : 'Werk nicht mehr vorhanden'}
              </button>
            </li>
          );
        })}
      </ol>
      <div className="row">
        <button className="btn grow" onClick={() => showOnMap(route)}>
          Auf der Karte zeigen
        </button>
        <button className="btn grow" onClick={() => void setSetting('activeRoute', null)}>
          Route beenden
        </button>
      </div>
    </>
  );
}
