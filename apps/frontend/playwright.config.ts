// Configurazione Playwright per gli E2E di Streamix — Fase 6 Blocco 3.
// I server NON vengono avviati da qui: vanno avviati prima con
// ~/workspace/fase6-b3/start-servers.sh (backend :8080, provider Xtream
// :18899, fwd-proxy :3129, export web :8899). `global-setup.ts` fa il
// preflight delle porte e fallisce con un messaggio chiaro se manca
// qualcosa. Niente `webServer` apposta: le porte sono fisse e condivise
// con i driver CDP dei blocchi precedenti.
// Proxy: Chromium headless in VM non raggiunge internet direttamente;
// il traffico esterno (Supabase) passa da :3129, il locale è in bypass.
// Niente API Chromium-only: la suite deve girare anche su WebKit.
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 2,
  retries: 1,
  reporter: [['list'], ['json', { outputFile: 'e2e/results.json' }]],
  use: {
    baseURL: 'http://127.0.0.1:8899',
    proxy: { server: 'http://127.0.0.1:3129', bypass: 'localhost,127.0.0.1' },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'desktop-chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'phone-chromium',
      use: {
        // Emulazione telefono su Chromium (NON il device 'iPhone 14':
        // quello usa WebKit, che in questo blocco non si testa).
        browserName: 'chromium',
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        userAgent:
          'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
      },
    },
    {
      name: 'tablet-chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1024, height: 768 } },
    },
    {
      // Motore WebKit (NON Safari vero): approssimazione del ramo HLS
      // nativo / video.audioTracks. Aggiunto in Fase 6 per il Blocco 4:
      // la suite è scritta senza API Chromium-only apposta.
      name: 'desktop-webkit',
      use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 800 } },
    },
  ],
});
