// 01 — Boot gate e stato guest.
// La modale login IPTV è la prima cosa visibile; da guest non parte
// nessuna chiamata a Supabase e non compare nessuno stato di sync.
import { test, expect } from './fixtures';
import { expectCleanNetwork } from './fixtures';
import { expectBootGate, gotoTab, loginXtream } from './helpers';

test('boot gate: modale login IPTV mostrata per prima', async ({ page, net }) => {
  await expectBootGate(page);
  await expect(page.getByText('Carica Playlist IPTV')).toBeVisible();
  expectCleanNetwork(net);
});

test('guest: sezione Account con modulo login, nessuna chiamata Supabase', async ({ page, net }) => {
  await expectBootGate(page);
  // Le Impostazioni sono raggiungibili solo dopo il login IPTV (la modale
  // di boot blocca la navigazione): "guest" qui = senza account Streamix.
  await loginXtream(page);
  await gotoTab(page, 'settings', 'PERSONALIZZAZIONE');
  await expect(page.getByText('Account Streamix', { exact: true })).toBeVisible();
  await expect(page.getByText('Non hai un account? Crea account')).toBeVisible();
  await expect(page.getByText('Sincronizzazione', { exact: true })).toBeHidden();
  expect(net.supabaseRequests, `chiamate Supabase da guest: ${net.supabaseRequests.join(' | ')}`).toEqual([]);
  expectCleanNetwork(net);
});
