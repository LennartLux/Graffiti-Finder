# Wandfunde

Private Web-App für Android: Graffiti und Wandbilder auf der Karte finden, filtern, abhaken und auf einer optimierten Route ablaufen. Häkchen, Notizen und Fotos liegen nur auf dem Handy.

## Starten

```powershell
npm install
npm run dev
```

| Befehl | Zweck |
|---|---|
| `npm test` | Unit-Tests |
| `npm run build` | App nach `dist/` bauen |
| `npm run e2e` | Tests im Browser gegen den letzten Build, nutzt echte Karten- und Routendienste |
| `npm run city -- "Stuttgart"` | Stadtpaket mit Offline-Karte erzeugen, danach neu bauen |

Standort und Installation funktionieren auf dem Handy nur über HTTPS. Deshalb muss die App veröffentlicht werden. [.github/workflows/pages.yml](.github/workflows/pages.yml) baut und veröffentlicht sie auf GitHub Pages, sobald der Branch `main` hochgeladen und in den Repository-Einstellungen unter „Pages“ die Quelle „GitHub Actions“ gewählt ist.

## Aufbau

- `src/sources` holt Werke aus OpenStreetMap, Wikimedia Commons und Dateien und verbindet Dubletten. Der Code läuft im Browser und in `scripts/build-city.mjs`.
- `src/db` speichert alles in IndexedDB. Eigene Einträge (`visits`, `photos`) sind von den Werken getrennt, ein Daten-Update überschreibt sie nie.
- `src/routing` wählt Werke passend zur Zeit aus und holt Fußwege von Valhalla.
- `src/map` zeigt online OpenFreeMap, offline den Stadtausschnitt aus der Datenbank.
- `src/features` enthält die Ansichten.

## Regeln der genutzten Dienste

- **Valhalla (FOSSGIS):** höchstens eine Anfrage pro Sekunde und 10 Punkte pro Anfrage. `src/routing/valhalla.ts` hält beides ein.
- **Overpass und Nominatim:** Abfragen nur auf Knopfdruck.
- **Protomaps:** Kartenausschnitte werden einmalig am PC erzeugt, nicht vom Handy geladen.
- **Bilder** erscheinen nur mit erkennbarer Lizenz und Urheberangabe, sonst gibt es einen Link.
- **Street Art Cities** und **legal-walls.net** erlauben keine Übernahme ohne Zustimmung. Importierte Dateien gehören nicht ins Repository.
