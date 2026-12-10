// 06 — Account Streamix da guest: solo validazione UI dei form.
// NON invia nulla a Supabase (nessun signup/login/reset: regola bounce).
// I flussi con utente confermato (login/logout/sync) sono PENDING e
// restano fuori da questa suite finché il parent non crea l'utente da
// dashboard — vedi e2e/README.md.
import { test, expect } from './fixtures';
import { expectCleanNetwork } from './fixtures';
import { expectBootGate, gotoTab, loginXtream } from './helpers';

test('validazione login: email non valida e password vuota mostrate, zero chiamate', async ({ page, net }) => {
  await expectBootGate(page);
  await loginXtream(page);
  await gotoTab(page, 'settings', 'PERSONALIZZAZIONE');
  await expect(page.getByText('Non hai un account? Crea account')).toBeVisible();

  await page.getByPlaceholder('es. nome@example.com').fill('non-una-email');
  await page.getByText('Accedi', { exact: true }).click();
  await expect(page.getByText("L'indirizzo email non è valido.")).toBeVisible();
  await expect(page.getByText('Inserisci la password.')).toBeVisible();
  expect(net.supabaseRequests, `chiamate Supabase durante validazione: ${net.supabaseRequests.join(' | ')}`).toEqual([]);
  expectCleanNetwork(net);
});

test('modale registrazione si apre (senza inviare nulla) e si chiude', async ({ page, net }) => {
  await expectBootGate(page);
  await loginXtream(page);
  await gotoTab(page, 'settings', 'PERSONALIZZAZIONE');
  await page.getByText('Non hai un account? Crea account').click();
  await expect(page.getByText('Crea account Streamix')).toBeVisible();
  await expect(page.getByPlaceholder('es. Giuseppe')).toBeVisible();
  await page.getByLabel('Chiudi').first().click();
  await expect(page.getByText('Crea account Streamix')).toBeHidden();
  expect(net.supabaseRequests, `chiamate Supabase aprendo la modale: ${net.supabaseRequests.join(' | ')}`).toEqual([]);
  expectCleanNetwork(net);
});
