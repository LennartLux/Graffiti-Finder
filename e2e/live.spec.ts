import { expect, test } from '@playwright/test';

// Nutzt die echten Datenquellen. Schlägt fehl, wenn diese gerade überlastet sind.
test('Neue Stadt live laden, aktualisieren, Bilder sichern, Datei importieren', async ({ page }) => {
  test.setTimeout(400_000);
  await page.goto('./');
  const dialog = page.getByRole('dialog');
  await page.getByLabel('Stadt suchen').fill('Heidelberg');
  await page.getByRole('button', { name: 'Suchen' }).click();
  await dialog
    .locator('.city', { hasText: 'Baden-Württemberg' })
    .first()
    .getByRole('button', { name: 'Laden' })
    .click();
  const status = dialog.getByRole('status');
  await expect(status).toContainText(/Heidelberg: \d+ Werke geladen/, { timeout: 180_000 });
  console.log(await status.innerText());

  await page.getByRole('button', { name: 'Schließen' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Liste' }).click();
  await page.locator('.card').first().click();
  await dialog.getByRole('button', { name: 'Abhaken' }).click();
  await dialog.getByLabel('Notiz').fill('bleibt erhalten');
  await page.getByRole('button', { name: 'Schließen' }).click();

  await page.locator('.city-btn').click();
  await page.getByRole('button', { name: 'Aktualisieren' }).click();
  await expect(status).toContainText(/Lade Heidelberg/);
  await expect(status).toContainText(/Heidelberg: \d+ Werke geladen/, { timeout: 180_000 });
  await page.getByRole('button', { name: 'Bilder offline' }).click();
  await expect(status).toContainText(/offline verfügbar|konnten nicht geladen/, { timeout: 120_000 });
  console.log(await status.innerText());
  await page.getByRole('button', { name: 'Schließen' }).click();

  await page.getByLabel('Werke durchsuchen').fill('bleibt erhalten');
  await expect(page.locator('.card')).toHaveCount(1);

  await page.getByRole('navigation').getByRole('button', { name: 'Mehr' }).click();
  await page.getByTestId('import').setInputFiles({
    name: 'test.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('title;artist;lat;lon\nImportiertes Werk;Anna;49.41;8.69\nKaputt;;;\n'),
  });
  await expect(page.getByText('1 Werke importiert. 1 Zeilen ohne gültige Koordinaten übersprungen.')).toBeVisible();
  await page.getByRole('navigation').getByRole('button', { name: 'Liste' }).click();
  await page.getByLabel('Werke durchsuchen').fill('Importiertes');
  await expect(page.locator('.card')).toContainText('Anna');
});
