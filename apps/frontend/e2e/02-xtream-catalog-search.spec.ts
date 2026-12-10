// 02 — Login Xtream, cataloghi e ricerca.
// Provider di prova: solo la serie "Serie Test" (live e VOD sono vuoti
// per design del provider: i tab devono caricarsi senza errori, non
// mostrare contenuti inventati).
import { test, expect } from './fixtures';
import { expectCleanNetwork } from './fixtures';
import { expectBootGate, loginXtream, gotoTab } from './helpers';

test('login Xtream riuscito, catalogo serie visibile', async ({ page, net }) => {
  await expectBootGate(page);
  await loginXtream(page);
  await gotoTab(page, 'series', 'Serie Test');
  await expect(page.getByLabel('Apri Serie Test').first()).toBeVisible();
  expectCleanNetwork(net);
});

test('cataloghi live e VOD vuoti si caricano senza errori', async ({ page, net }) => {
  await expectBootGate(page);
  await loginXtream(page);
  // Tab Live: il provider non dà canali — la pagina si carica, nessun
  // canale inventato, nessun errore.
  await gotoTab(page, 'live', 'Live');
  // Tab Film/VOD: stessa cosa per i film.
  await gotoTab(page, 'vod', 'Film');
  expectCleanNetwork(net);
});

test('ricerca trova la serie e segnala i risultati assenti', async ({ page, net }) => {
  await expectBootGate(page);
  await loginXtream(page);
  await gotoTab(page, 'search', 'Cerca');
  const box = page.getByPlaceholder('Cerca un contenuto...');
  await box.fill('Serie Test');
  await expect(page.getByText('Serie Test').first()).toBeVisible({ timeout: 15_000 });
  await box.fill('zzzznonesiste');
  await expect(page.getByText('Nessun risultato')).toBeVisible({ timeout: 15_000 });
  expectCleanNetwork(net);
});
