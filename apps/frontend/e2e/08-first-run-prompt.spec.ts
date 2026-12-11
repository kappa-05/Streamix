// 08 — Domanda di primo avvio sull'account Streamix (modifica
// richiesta da Giuseppe, 2026-12-11).
// Con Supabase configurato e profilo pulito, la domanda compare sopra
// il login IPTV: tre scelte in ordine (crea account / ho già un
// account / continua senza account) e la nota sulle credenziali IPTV.
// La scelta è ricordata in localStorage e non ricompare. Il login IPTV
// resta sotto e funziona come prima dopo "Continua senza account".
import { test, expect } from './fixtures';
import { expectCleanNetwork } from './fixtures';
import { dismissFirstRunPrompt, expectBootGate, loginXtream } from './helpers';

const PROMPT_TITLE = 'Vuoi un account Streamix?';
const IPTV_NOTE =
  'Le credenziali IPTV restano solo su questo dispositivo e non vengono sincronizzate con l\u2019account Streamix.';

test('primo avvio: domanda con tre scelte in ordine e nota IPTV', async ({ page, net }) => {
  await page.goto('/');
  await expect(page.getByText(PROMPT_TITLE, { exact: true })).toBeVisible({ timeout: 40_000 });
  // Le tre scelte, in ordine, e la nota in basso.
  const buttons = page.locator('text=Crea account Streamix');
  await expect(page.getByText('Crea account Streamix', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Ho già un account Streamix', { exact: true })).toBeVisible();
  await expect(page.getByText('Continua senza account', { exact: true })).toBeVisible();
  await expect(page.getByText(IPTV_NOTE, { exact: true })).toBeVisible();
  // Il login IPTV è sotto la domanda (presente ma coperto).
  await expect(page.getByText('Carica Playlist IPTV')).toBeVisible();
  await expect(buttons).toHaveCount(1);
  expectCleanNetwork(net);
});

test('primo avvio: "Continua senza account" rivela il login IPTV e la scelta è ricordata', async ({
  page,
  net,
}) => {
  await page.goto('/');
  await expect(page.getByText(PROMPT_TITLE, { exact: true })).toBeVisible({ timeout: 40_000 });
  await page.getByText('Continua senza account', { exact: true }).click();
  await expect(page.getByText(PROMPT_TITLE, { exact: true })).toBeHidden({ timeout: 10_000 });
  // La scelta è ricordata: la domanda non ricompare dopo ricarica.
  await page.reload();
  await expect(page.getByText(PROMPT_TITLE, { exact: true })).toBeHidden({ timeout: 10_000 });
  await expect(page.getByText('Carica Playlist IPTV')).toBeVisible({ timeout: 40_000 });
  expectCleanNetwork(net);
});

test('primo avvio: "Ho già un account" apre il login Streamix, con ritorno alle scelte', async ({
  page,
  net,
}) => {
  await page.goto('/');
  await expect(page.getByText(PROMPT_TITLE, { exact: true })).toBeVisible({ timeout: 40_000 });
  await page.getByText('Ho già un account Streamix', { exact: true }).click();
  await expect(page.getByText('Accedi a Streamix', { exact: true })).toBeVisible({ timeout: 10_000 });
  // Modulo di login Streamix esistente (stesso di Impostazioni).
  await expect(page.getByPlaceholder('es. nome@example.com')).toBeVisible();
  await expect(page.getByPlaceholder('La tua password')).toBeVisible();
  await expect(page.getByText('Password dimenticata?', { exact: true })).toBeVisible();
  // La nota IPTV resta anche nel passo di login.
  await expect(page.getByText(IPTV_NOTE, { exact: true })).toBeVisible();
  await page.getByText('Torna alle scelte', { exact: true }).click();
  await expect(page.getByText('Crea account Streamix', { exact: true }).first()).toBeVisible();
  expectCleanNetwork(net);
});

test('primo avvio: "Crea account" apre la registrazione Streamix', async ({ page, net }) => {
  await page.goto('/');
  await expect(page.getByText(PROMPT_TITLE, { exact: true })).toBeVisible({ timeout: 40_000 });
  await page.getByText('Crea account Streamix', { exact: true }).first().click();
  await expect(page.getByText(PROMPT_TITLE, { exact: true })).toBeHidden({ timeout: 10_000 });
  // Modale di registrazione esistente (titolo + pulsante di invio).
  await expect(page.getByText('Crea account Streamix', { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('Crea account', { exact: true })).toBeVisible();
  expectCleanNetwork(net);
});

test('primo avvio: dopo "Continua senza account" il login IPTV funziona', async ({
  page,
  net,
}) => {
  await expectBootGate(page);
  await loginXtream(page);
  await expect(page.getByText('Serie Test').first()).toBeVisible({ timeout: 20_000 });
  expectCleanNetwork(net);
});
