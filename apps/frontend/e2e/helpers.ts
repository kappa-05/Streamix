// Helper E2E condivisi — flusso provato dai driver CDP dei Blocchi 4-10
// (boot/login Xtream/cataloghi/player/preferiti), riscritto con le API
// Playwright (niente CDP, niente API Chromium-only).
import { expect, type Page } from '@playwright/test';

export const XTREAM_HOST = 'http://127.0.0.1:18899';
export const M3U_URL = 'http://127.0.0.1:18899/playlist-serie.m3u';
export const M3U_LIVE_URL = 'http://127.0.0.1:18899/playlist-live.m3u';
export const XTREAM_USER = 'test';
export const XTREAM_PASS = 'test';

/** Domanda di primo avvio (modifica Giuseppe, 2026-12-11): con
 *  Supabase configurato e profilo pulito, la domanda "Vuoi un account
 *  Streamix?" compare sopra il login IPTV. Se c'è, la si chiude con
 *  "Continua senza account" (la scelta è ricordata in localStorage e
 *  non ricompare). Se non c'è (Supabase non configurato o scelta già
 *  fatta), non fa nulla. Va chiamata prima di interagire con il login
 *  IPTV, perché la domanda copre la modale sotto. */
export async function dismissFirstRunPrompt(page: Page) {
  const title = page.getByText('Vuoi un account Streamix?', { exact: true });
  try {
    await title.waitFor({ state: 'visible', timeout: 8000 });
  } catch {
    return; // Niente domanda: si continua come prima.
  }
  await page.getByText('Continua senza account', { exact: true }).click();
  await expect(title).toBeHidden({ timeout: 10_000 });
}

/** Dopo una ricarica l'account salvato viene ripristinato da solo (niente
 *  modale); se invece la modale compare, fa il login Xtream. */
export async function ensureLoggedInXtream(page: Page) {
  const modal = page.getByText('Carica Playlist IPTV');
  try {
    await modal.waitFor({ state: 'visible', timeout: 8000 });
    await loginXtream(page);
    return;
  } catch {
    // Niente modale: sessione ripristinata, attende l'header utente.
  }
  await expect(page.getByText('Ciao test')).toBeVisible({ timeout: 20_000 });
}

/** Porta lo switch "Bypass CORS (Proxy Locale)" allo stato voluto. */
export async function setProxyToggle(page: Page, wantOn: boolean) {
  const sw = page.locator('input[role="switch"]').first();
  await expect(sw).toBeVisible({ timeout: 10_000 });
  if ((await sw.isChecked()) !== wantOn) await sw.click();
}

/** Boot gate: la modale login IPTV deve essere la prima cosa visibile.
 *  Con Supabase configurato la domanda di primo avvio gli sta sopra:
 *  la si chiude prima, così la modale sotto è interagibile. */
export async function expectBootGate(page: Page) {
  await page.goto('/');
  await dismissFirstRunPrompt(page);
  await expect(page.getByText('Carica Playlist IPTV')).toBeVisible({ timeout: 40_000 });
}

/** Login Xtream con il provider di prova (proxy OFF: provider locale). */
export async function loginXtream(page: Page) {
  await dismissFirstRunPrompt(page);
  await page.getByText('Xtream Codes', { exact: true }).click();
  await setProxyToggle(page, false);
  await page.getByPlaceholder('es. http://iptv-server.net:8080').fill(XTREAM_HOST);
  await page.getByPlaceholder('Nome utente').fill(XTREAM_USER);
  await page.getByPlaceholder('Password').fill(XTREAM_PASS);
  await page.getByText('Connetti Xtream', { exact: true }).click();
  await expect(page.getByText('Carica Playlist IPTV')).toBeHidden({ timeout: 20_000 });
  await expect(page.getByText('Serie Test').first()).toBeVisible({ timeout: 20_000 });
}

/** Login via playlist M3U di prova (default: episodi come serie). */
export async function loginM3u(page: Page, url: string = M3U_URL) {
  await dismissFirstRunPrompt(page);
  await page.getByText('Link M3U Diretto', { exact: true }).click();
  await setProxyToggle(page, false);
  await page.getByPlaceholder('https://example.com/playlist.m3u').fill(url);
  await page.getByText('Scarica e Carica M3U', { exact: true }).click();
  await expect(page.getByText('Carica Playlist IPTV')).toBeHidden({ timeout: 20_000 });
  // Login riuscito: l'header mostra "Ciao <nome playlist>". I canali non
  // sono visibili in Home (la Home non elenca i live): la loro presenza
  // si verifica nel tab Live, non qui.
  await expect(page.getByText(/^Ciao /).first()).toBeVisible({ timeout: 20_000 });
}

/** Naviga a un tab via hash routing e attende il marcatore. */
export async function gotoTab(page: Page, hash: string, marker: string, timeout = 15_000) {
  await page.goto(`/#/${hash}`);
  await expect(page.getByText(marker).first()).toBeVisible({ timeout });
}

/** Posizione corrente del primo <video> in pagina, -1 se assente. */
export async function videoTime(page: Page): Promise<number> {
  return page.evaluate(() => {
    const v = document.querySelector('video');
    return v ? v.currentTime : -1;
  });
}

/** Attende che il video superi `targetSec`, restituisce la posizione o -1. */
export async function waitVideoTime(page: Page, targetSec: number, timeoutMs = 70_000): Promise<number> {
  try {
    await page.waitForFunction(
      (t) => {
        const v = document.querySelector('video');
        return !!v && v.currentTime >= t;
      },
      targetSec,
      { timeout: timeoutMs },
    );
    return videoTime(page);
  } catch {
    return videoTime(page);
  }
}

/** Chiude il player: prima Esc, poi (se serve) il pulsante Chiudi player. */
export async function closePlayer(page: Page) {
  await page.keyboard.press('Escape');
  try {
    await page.waitForFunction(() => !document.querySelector('video'), undefined, { timeout: 5000 });
    return;
  } catch {
    // Fallback: mostra i controlli e premi la X.
  }
  await page.mouse.move(640, 400);
  await page.waitForTimeout(1200);
  const closeBtn = page.getByLabel('Chiudi player');
  if (await closeBtn.isVisible().catch(() => false)) await closeBtn.click();
  await page.waitForFunction(() => !document.querySelector('video'), undefined, { timeout: 10_000 });
}

/** Avvia un canale live: su desktop la card ha aria-label "Riproduci …",
 *  su mobile la card è un TouchableOpacity senza label — si tocca il nome. */
export async function playLiveChannel(page: Page, name: string) {
  const labeled = page.getByLabel(`Riproduci ${name}`).first();
  if (await labeled.isVisible().catch(() => false)) {
    await labeled.click();
    return;
  }
  await page.getByText(name, { exact: true }).first().click();
}

/** Riproduce l'episodio 1 di "Serie Test" e attende che avanzi oltre i 5 s. */
export async function playEpisodeTo(page: Page, targetSec = 5): Promise<number> {
  await gotoTab(page, 'series', 'Serie Test');
  await page.getByLabel('Apri Serie Test').first().click();
  await page.getByText('1. Pilota', { exact: true }).click();
  await page.waitForTimeout(2500);
  const resume = page.getByText('Riprendi', { exact: true });
  if (await resume.isVisible().catch(() => false)) {
    await resume.click();
    await page.waitForTimeout(1000);
  }
  const paused = await page
    .evaluate(() => {
      const v = document.querySelector('video');
      return v ? v.paused : null;
    })
    .catch(() => null);
  if (paused === true) {
    const playBtn = page.getByLabel('Riproduci');
    if (await playBtn.isVisible().catch(() => false)) await playBtn.click();
  }
  const reached = await waitVideoTime(page, targetSec);
  await closePlayer(page);
  return reached;
}

/** Preferiti salvati in locale (chiavi iptv_v2_fav_*). */
export async function getLocalFavorites(page: Page) {
  return page.evaluate(() => {
    const out: Array<{ title: string; type: string; streamId: string }> = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('iptv_v2_fav_')) {
        try {
          out.push(...JSON.parse(localStorage.getItem(k) || '[]'));
        } catch {
          /* chiave non JSON: ignorata */
        }
      }
    }
    return out.map((f) => ({ title: f.title, type: f.type, streamId: String(f.streamId) }));
  });
}
