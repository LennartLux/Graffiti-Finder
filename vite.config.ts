import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative Pfade: läuft unter jeder Adresse, auch unter name.github.io/projekt/
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Wandfunde',
        short_name: 'Wandfunde',
        description: 'Graffiti und Wandbilder finden, abhaken und ablaufen',
        lang: 'de',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f4f5f0',
        theme_color: '#16181d',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Die große Offline-Karte wird nur auf Wunsch geladen und liegt in der Datenbank
        globPatterns: ['**/*.{js,mjs,css,html,png,svg,pbf,json,webmanifest}'],
        globIgnores: ['cities/*/map.json'],
        maximumFileSizeToCacheInBytes: 6_000_000,
        runtimeCaching: [
          {
            urlPattern: ({ url }) =>
              ['thumb.wikimedia.org', 'upload.wikimedia.org'].includes(url.hostname) ||
              (url.hostname.includes('panoramax') && url.pathname.endsWith('.jpg')),
            handler: 'CacheFirst',
            options: {
              cacheName: 'art-images',
              expiration: { maxEntries: 3000 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  test: { include: ['tests/**/*.test.ts'], setupFiles: ['fake-indexeddb/auto'] },
});
