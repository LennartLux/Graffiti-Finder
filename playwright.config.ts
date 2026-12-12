import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  use: {
    ...devices['Pixel 7'],
    baseURL: 'http://localhost:4179/',
    locale: 'de-DE',
    geolocation: { latitude: 49.0094, longitude: 8.4044, accuracy: 10 },
    permissions: ['geolocation'],
    launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  webServer: {
    command: 'npx vite preview --port 4179 --strictPort',
    url: 'http://localhost:4179/',
    reuseExistingServer: false,
  },
});
