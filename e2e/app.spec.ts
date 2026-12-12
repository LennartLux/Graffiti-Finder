import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/${name}.png` });
const tab = (page: Page, name: string) =>
  page.getByRole('navigation').getByRole('button', { name, exact: true }).click();
const sheet = (page: Page, name: string | RegExp) => page.getByRole('dialog', { name });

async function loadKarlsruhe(page: Page) {
  await page.goto('./');
  await sheet(page, 'Stadt wählen').getByRole('button', { name: 'Laden' }).click();
  await expect(page.getByText('Karlsruhe: 68 Werke geladen.')).toBeVisible();
  await page.getByRole('button', { name: 'Schließen' }).click();
  await expect(page.locator('.city-btn')).toHaveText('Karlsruhe');
}
const noErrors = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
};

test('Hauptweg: laden, filtern, abhaken, Route, eigener Fund, Backup', async ({ page }) => {
  const errors = noErrors(page);
  await loadKarlsruhe(page);
  await page.waitForTimeout(5000);
  await shot(page, '1-karte');

  await tab(page, 'Liste');
  await expect(page.getByRole('heading', { name: '49 von 68 Werken' })).toBeVisible();
  await shot(page, '2-liste');

  await page.getByRole('button', { name: /^Filter/ }).click();
  await page.getByText('Nur Werke mit Bild').click();
  await shot(page, '3-filter');
  await page.getByRole('button', { name: /Werke zeigen/ }).click();
  await expect(page.getByRole('heading', { name: '30 von 68 Werken' })).toBeVisible();

  await page.getByLabel('Werke durchsuchen').fill('free wall');
  await page.locator('.card').first().click();
  const detail = page.getByRole('dialog');
  await expect(detail.getByText('Automatisch aus einem Foto')).toBeVisible();
  await detail.getByRole('button', { name: 'Abhaken' }).click();
  await detail.getByRole('button', { name: '4 von 5 Sternen' }).click();
  await detail.getByLabel('Notiz').fill('Tolle Wand');
  await page.waitForTimeout(1500);
  await shot(page, '4-detail');
  // Android-Zurück schließt das Blatt, die Notiz ist trotzdem gespeichert
  await page.goBack();
  await expect(detail).toBeHidden();
  await page.locator('.card').first().click();
  await expect(detail.getByLabel('Notiz')).toHaveValue('Tolle Wand');
  await detail.getByRole('button', { name: 'Schließen' }).click();
  await page.getByLabel('Werke durchsuchen').fill('');

  await tab(page, 'Route');
  await shot(page, '5-planen');
  await page.getByRole('button', { name: 'Route berechnen' }).click();
  // Die App wechselt nach der Berechnung von selbst zur Karte
  await expect(page).toHaveURL(/#\/karte/, { timeout: 60000 });
  await expect(page.getByTestId('next-stop')).toBeVisible();
  await page.waitForTimeout(4000);
  await shot(page, '6-route-karte');
  await page.getByTestId('next-stop').getByRole('button', { name: 'Gesehen' }).click();
  await expect(page.getByTestId('next-stop')).toContainText('Stopp 2 von');
  await tab(page, 'Route');
  await expect(page.getByTestId('route-summary')).toContainText('Stopps');
  await expect(page.getByText('Luftlinie')).toHaveCount(0);
  await shot(page, '7-route');
  await page.locator('.panel').getByRole('button', { name: 'Route beenden' }).click();

  await tab(page, 'Karte');
  await page.getByRole('button', { name: 'Eigenen Fund eintragen' }).click();
  const find = sheet(page, 'Eigener Fund');
  await find.locator('input[type=file]').setInputFiles('public/icon-512.png');
  await expect(find.getByTestId('place')).toHaveText('Ort ist gesetzt');
  await find.getByLabel('Titel').fill('Mein Testfund');
  await find.getByRole('button', { name: 'Auf Karte setzen' }).click();
  await page.waitForTimeout(1200);
  await shot(page, '8-punkt');
  await page.getByRole('button', { name: 'Diesen Punkt nehmen' }).click();
  await expect(find.getByLabel('Titel')).toHaveValue('Mein Testfund');
  await shot(page, '9-fund');
  await find.getByRole('button', { name: 'Fund speichern' }).click();
  await expect(sheet(page, 'Mein Testfund').getByAltText('Eigenes Foto: Mein Testfund')).toBeVisible();
  await page.getByRole('button', { name: 'Schließen' }).click();

  await tab(page, 'Fortschritt');
  await expect(page.locator('.grid img')).toHaveCount(1);
  await shot(page, '10-fortschritt');

  await tab(page, 'Mehr');
  await shot(page, '11-mehr');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Backup erstellen' }).click();
  const zip = await (await download).path();

  // App-Daten löschen und aus der Datei wiederherstellen
  await page.evaluate(
    () =>
      new Promise((ok, fail) => {
        const r = indexedDB.deleteDatabase('graffiti');
        r.onsuccess = ok;
        r.onerror = fail;
      }),
  );
  await page.goto('./');
  await expect(sheet(page, 'Stadt wählen')).toBeVisible();
  await page.goto('./#/mehr');
  await page.getByTestId('restore').setInputFiles({
    name: 'b.zip',
    mimeType: 'application/zip',
    buffer: await readFile(zip),
  });
  await expect(page.getByText(/Wiederhergestellt: 3 Einträge und 1 Fotos/)).toBeVisible();
  await tab(page, 'Liste');
  await page.getByLabel('Werke durchsuchen').fill('Tolle Wand');
  await expect(page.locator('.card')).toHaveCount(1);
  await expect(page.locator('.card')).toContainText('Gesehen');
  expect(errors).toEqual([]);
});

test('Offline: Neustart im Flugmodus mit Karte, Werken, Abhaken und Route', async ({ page, context }) => {
  const errors = noErrors(page);
  await loadKarlsruhe(page);
  await page.locator('.city-btn').click();
  await page.getByRole('button', { name: /Offline-Karte/ }).click();
  await expect(page.getByText('Offline-Karte ist bereit.')).toBeVisible({ timeout: 30000 });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(2500);
  await context.setOffline(true);
  await page.goto('./');
  await page.reload();
  await expect(page.getByTestId('map')).toHaveAttribute('data-mode', 'offline');
  await page.getByRole('button', { name: 'Mein Standort' }).click();
  await page.waitForTimeout(5000);
  await shot(page, '12-offline');
  await page.locator('.city-btn').click();
  await page.getByRole('button', { name: 'Aktualisieren' }).click();
  await expect(page.getByText('Keine Datenquelle erreichbar')).toBeVisible({ timeout: 5000 });
  await page.getByRole('button', { name: 'Schließen' }).click();
  await tab(page, 'Liste');
  await page.locator('.card').first().click();
  await page.getByRole('button', { name: 'Abhaken' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Gesehen' })).toBeVisible();
  await page.getByRole('button', { name: 'Schließen' }).click();
  await tab(page, 'Route');
  await page.getByRole('button', { name: 'Route berechnen' }).click();
  // Die App wechselt nach der Berechnung von selbst zur Karte
  await expect(page).toHaveURL(/#\/karte/, { timeout: 60000 });
  await expect(page.getByTestId('next-stop')).toBeVisible();
  await tab(page, 'Route');
  await expect(page.getByText('Die Linie zeigt die Luftlinie')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('next-stop')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Ausfall der Datenquellen: verständliche Meldung, vorhandene Werke bleiben', async ({ page, context }) => {
  test.setTimeout(240_000);
  await loadKarlsruhe(page);
  await context.route(/overpass|wikimedia|wikidata|nominatim/, (r) => r.abort());
  await page.locator('.city-btn').click();
  await page.getByLabel('Stadt suchen').fill('Köln');
  await page.getByRole('button', { name: 'Suchen' }).click();
  await expect(page.getByText('Die Städtesuche ist gerade nicht erreichbar.')).toBeVisible({ timeout: 30000 });
  await page.getByRole('button', { name: 'Aktualisieren' }).click();
  await expect(page.getByText('Keine Datenquelle erreichbar')).toBeVisible({ timeout: 150_000 });
  await page.getByRole('button', { name: 'Schließen' }).click();
  await tab(page, 'Liste');
  await expect(page.getByRole('heading', { name: '49 von 68 Werken' })).toBeVisible();
});

test('Route mit vielen Stopps und freiem Ende folgt echten Wegen', async ({ page }) => {
  await loadKarlsruhe(page);
  await tab(page, 'Route');
  await page.getByLabel(/Zeit insgesamt/).fill('360');
  await page.getByRole('button', { name: 'Beim letzten Werk' }).click();
  await page.getByRole('button', { name: 'Route berechnen' }).click();
  // Die App wechselt nach der Berechnung von selbst zur Karte
  await expect(page).toHaveURL(/#\/karte/, { timeout: 60000 });
  await expect(page.getByTestId('next-stop')).toBeVisible();
  await tab(page, 'Route');
  await expect(page.getByTestId('route-summary')).toBeVisible();
  expect(await page.locator('.stops li').count()).toBeGreaterThan(10);
  await expect(page.getByText('Luftlinie')).toHaveCount(0);
  await expect(page.getByText('Wegbeschreibung')).toBeVisible();
});

test('In der Nähe: Hinweis erscheint, Antippen des Pins öffnet das Werk', async ({ page, context }) => {
  await loadKarlsruhe(page);
  const works = JSON.parse(await readFile('public/cities/karlsruhe/artworks.json', 'utf8'));
  const work = works.find((a: { title?: string }) => a.title === 'GRÜNSTREIFEN');
  await context.setGeolocation({ latitude: work.lat, longitude: work.lon, accuracy: 8 });
  await expect(page.getByText('Ganz nah: GRÜNSTREIFEN')).toBeVisible();
  await page.getByRole('button', { name: 'Mein Standort' }).click();
  await page.waitForTimeout(3000);
  const size = page.viewportSize()!;
  await page.getByTestId('map').click({ position: { x: size.width / 2, y: size.height / 2 } });
  await expect(sheet(page, 'GRÜNSTREIFEN')).toContainText('CZOLK, SULZER');
  await sheet(page, 'GRÜNSTREIFEN').getByRole('button', { name: 'Nicht mehr da' }).click();
  await expect(sheet(page, 'GRÜNSTREIFEN').locator('.status')).toHaveText('Nicht mehr da');
});

test('Standort gesperrt: Hinweis statt Absturz', async ({ browser }) => {
  const ctx = await browser.newContext({ permissions: [] });
  const page = await ctx.newPage();
  await page.goto('http://localhost:4179/');
  await page.getByRole('dialog').getByRole('button', { name: 'Laden' }).click();
  await expect(page.getByText('Karlsruhe: 68 Werke geladen.')).toBeVisible();
  await page.getByRole('button', { name: 'Schließen' }).click();
  await page.getByRole('button', { name: 'Mein Standort' }).click();
  await expect(page.getByText('Der Standort ist gesperrt')).toBeVisible();
  await ctx.close();
});
