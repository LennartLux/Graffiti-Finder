import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { backupDue } from './backup/backup.ts';
import { db, setSetting } from './db/schema.ts';
import { AddFind, emptyDraft, type FindDraft } from './features/AddFind.tsx';
import { CitySheet } from './features/CitySheet.tsx';
import { Detail } from './features/Detail.tsx';
import { FilterSheet } from './features/FilterSheet.tsx';
import { ListView } from './features/ListView.tsx';
import { More, saveBackup } from './features/More.tsx';
import { Progress } from './features/Progress.tsx';
import { NextStopCard, RouteView } from './features/RouteView.tsx';
import { Icon } from './features/ui.tsx';
import { activeCount, applyFilter, DEFAULT_FILTER, type Filter } from './lib/filter.ts';
import { distance } from './lib/geo.ts';
import {
  errorText,
  go,
  locate,
  positionStore,
  resumeLocation,
  toast,
  toastStore,
  useCity,
  useItems,
  useNav,
  useSetting,
  type Tab,
} from './lib/hooks.ts';
import { artTitle } from './lib/labels.ts';
import type { ArtItem, LatLon } from './lib/types.ts';
import { mapApi, MapView } from './map/MapView.tsx';

const TABS: { id: Tab; label: string; icon: 'map' | 'list' | 'route' | 'chart' | 'more' }[] = [
  { id: 'karte', label: 'Karte', icon: 'map' },
  { id: 'liste', label: 'Liste', icon: 'list' },
  { id: 'route', label: 'Route', icon: 'route' },
  { id: 'fortschritt', label: 'Fortschritt', icon: 'chart' },
  { id: 'mehr', label: 'Mehr', icon: 'more' },
];

/** Meldet offene Werke in unmittelbarer Nähe, jedes nur einmal pro Sitzung */
function useNearby(items: ArtItem[] | undefined, enabled: boolean) {
  const position = positionStore.use();
  const told = useRef(new Set<string>());
  useEffect(() => {
    if (!enabled || !position || position.accuracy > 60 || !items) return;
    const hit = items.find(
      (a) =>
        !a.visit?.seenAt &&
        !a.visit?.gone &&
        !a.visit?.hidden &&
        !a.indoor &&
        !a.restricted &&
        !told.current.has(a.id) &&
        distance(position, a) < 50,
    );
    if (!hit) return;
    told.current.add(hit.id);
    navigator.vibrate?.([120, 80, 120]);
    toast(`Ganz nah: ${artTitle(hit)}`, { label: 'Ansehen', run: () => go({ art: hit.id }) }, 9000);
  }, [position, items, enabled]);
}

export function App() {
  const nav = useNav();
  const city = useCity();
  const all = useItems(city);
  const position = positionStore.use();
  const filter = { ...DEFAULT_FILTER, ...useSetting<Partial<Filter>>('filter', {}) };
  const nearbyOn = useSetting('nearby', true);
  const activeId = useSetting<string | null>('activeRoute', null);
  const active = useLiveQuery(
    async () => (activeId ? await db.routes.get(activeId) : undefined),
    [activeId],
  );
  const route = activeId ? active : undefined;
  const message = toastStore.use();
  const [draft, setDraft] = useState<FindDraft>(emptyDraft);
  const [picking, setPicking] = useState<{ label: string; done: (p?: LatLon) => void }>();

  const filterKey = JSON.stringify(filter);
  // Der Standort spielt nur beim Umkreisfilter eine Rolle
  const here = filter.radius ? position : null;
  const items = useMemo(
    () => applyFilter(all ?? [], filter, here ?? undefined),
    [all, filterKey, here],
  );
  const selected = useMemo(() => all?.find((a) => a.id === nav.art), [all, nav.art]);
  // Aus der Galerie lassen sich auch Werke anderer Städte öffnen
  const foreign = useLiveQuery(async () => {
    if (!nav.art) return undefined;
    const a = await db.artworks.get(nav.art);
    return a && { ...a, visit: await db.visits.get(a.id) };
  }, [nav.art]);
  const shown = selected ?? (foreign?.id === nav.art ? foreign : undefined);

  useNearby(all, nearbyOn);

  useEffect(() => {
    void resumeLocation();
    void navigator.storage?.persist?.();
    void backupDue().then((due) => {
      if (due)
        toast(
          'Zeit für ein Backup deiner Einträge',
          { label: 'Sichern', run: () => void saveBackup().catch((e) => toast(errorText(e))) },
          15000,
        );
    });
  }, []);

  // Beim ersten Start gleich zur Stadtauswahl
  useEffect(() => {
    if (city === null) go({ tab: 'karte', sheet: 'stadt' }, true);
  }, [city]);

  const pick = useCallback((label: string, start?: LatLon) => {
    go({ tab: 'karte' });
    if (start) mapApi.flyTo(start, 15);
    return new Promise<LatLon | undefined>((ok) => {
      setPicking({
        label,
        done: (p) => {
          setPicking(undefined);
          ok(p);
        },
      });
    });
  }, []);

  const onSelect = useCallback((id: string) => go({ tab: 'karte', art: id }), []);
  const onMap = nav.tab === 'karte';
  const filters = activeCount(filter);

  return (
    <div className="app">
      <MapView
        city={city ?? null}
        items={items}
        selected={nav.art}
        route={route}
        picking={!!picking}
        onSelect={picking ? () => {} : onSelect}
      />

      {picking ? (
        <div className="pick" role="dialog" aria-label={picking.label}>
          <p>{picking.label}</p>
          <div className="row">
            <button className="btn" onClick={() => picking.done()}>
              Abbrechen
            </button>
            <button className="btn primary grow" onClick={() => picking.done(mapApi.center())}>
              Diesen Punkt nehmen
            </button>
          </div>
        </div>
      ) : (
        <>
          {(onMap || nav.tab === 'liste') && (
            <header className="top">
              <button className="city-btn" onClick={() => go({ sheet: 'stadt' })}>
                {city?.name ?? 'Stadt wählen'}
                <Icon name="down" />
              </button>
              <input
                type="search"
                placeholder="Titel, Künstler, Notiz"
                aria-label="Werke durchsuchen"
                value={filter.text}
                onChange={(e) => void setSetting('filter', { ...filter, text: e.target.value })}
              />
              <button
                className={`icon-btn ${filters ? 'on' : ''}`}
                aria-label={filters ? `Filter, ${filters} aktiv` : 'Filter'}
                onClick={() => go({ sheet: 'filter' })}
              >
                <Icon name="filter" />
                {!!filters && <b>{filters}</b>}
              </button>
            </header>
          )}

          {nav.tab === 'liste' && <ListView items={items} total={all?.length ?? 0} />}
          {nav.tab === 'route' && (
            <RouteView city={city ?? null} items={items} all={all ?? []} active={route} pick={pick} />
          )}
          {nav.tab === 'fortschritt' && <Progress city={city ?? null} items={all ?? []} />}
          {nav.tab === 'mehr' && <More city={city ?? null} />}

          {onMap && (
            <div className="map-tools">
              <div className="fabs">
                <button
                  className="fab"
                  aria-label="Mein Standort"
                  onClick={() =>
                    void locate().then(
                      (p) => mapApi.flyTo(p),
                      (e) => toast(errorText(e)),
                    )
                  }
                >
                  <Icon name="locate" />
                </button>
                <button
                  className="fab accent"
                  aria-label="Eigenen Fund eintragen"
                  onClick={() => go({ sheet: 'neu' })}
                >
                  <Icon name="plus" />
                </button>
              </div>
              {route && <NextStopCard route={route} all={all ?? []} />}
            </div>
          )}

          <nav className="tabs" aria-label="Bereiche">
            {TABS.map((t) => (
              <button
                key={t.id}
                aria-current={nav.tab === t.id ? 'page' : undefined}
                onClick={() => go({ tab: t.id })}
              >
                <Icon name={t.icon} />
                {t.label}
              </button>
            ))}
          </nav>

          {shown && <Detail key={shown.id} item={shown} all={all ?? []} />}
          {nav.sheet === 'filter' && (
            <FilterSheet filter={filter} items={all ?? []} hits={items.length} />
          )}
          {nav.sheet === 'stadt' && city !== undefined && <CitySheet active={city} />}
          {nav.sheet === 'neu' && (
            <AddFind city={city ?? null} draft={draft} setDraft={setDraft} pick={pick} />
          )}
        </>
      )}

      {message && (
        <div className="toast" role="status">
          <span>{message.text}</span>
          {message.action && (
            <button
              onClick={() => {
                message.action!.run();
                toastStore.set(null);
              }}
            >
              {message.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
