// Zeichnet die App-Symbole: node scripts/make-icons.mjs
import { writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

// Kartennadel mit Sprühnebel. Maskierbar heißt: Motiv bleibt im sicheren Innenbereich.
const svg = (size, scale, radius) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
  <rect width="100" height="100" rx="${radius}" fill="#16181d"/>
  <g transform="translate(50 50) scale(${scale}) translate(-50 -50)">
    <path d="M50 88C34 66 24 55 24 39a26 26 0 0 1 52 0c0 16-10 27-26 49Z" fill="#d4145a"/>
    <circle cx="50" cy="39" r="10" fill="#f4f5f0"/>
    <g fill="#d4145a">
      <circle cx="17" cy="22" r="4"/><circle cx="10" cy="36" r="2.4"/><circle cx="84" cy="20" r="3.2"/>
      <circle cx="90" cy="35" r="4.4"/><circle cx="79" cy="66" r="2.6"/><circle cx="19" cy="62" r="3.4"/>
      <circle cx="28" cy="10" r="2.2"/><circle cx="70" cy="8" r="2.6"/>
    </g>
  </g>
</svg>`;

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, scale, radius] of [
  ['icon-192.png', 192, 0.9, 20],
  ['icon-512.png', 512, 0.9, 20],
  ['icon-maskable.png', 512, 0.68, 0],
]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block}</style>${svg(size, scale, radius)}`);
  await writeFile(new URL(`../public/${name}`, import.meta.url), await page.screenshot({ omitBackground: true }));
}
await browser.close();
