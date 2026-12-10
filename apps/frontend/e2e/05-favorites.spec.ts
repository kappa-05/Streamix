// 05 — Preferiti da guest: aggiunta dalla lista, visibilità in
// Preferiti, persistenza locale dopo ricarica + nuovo login.
import { test, expect } from './fixtures';
import { expectCleanNetwork } from './fixtures';
import { expectBootGate, loginXtream, gotoTab, getLocalFavorites, ensureLoggedInXtream } from './helpers';

test('preferiti: aggiunta, visibilità in Preferiti, persistenza dopo ricarica', async ({ page, net }) => {
  await expectBootGate(page);
  await loginXtream(page);

  await gotoTab(page, 'series', 'Serie Test');
  await page.getByLabel('Aggiungi ai preferiti').first().click();
  await page.waitForTimeout(1500);

  await gotoTab(page, 'favorites', 'Preferiti');
  await expect(page.getByText('Serie Test').first()).toBeVisible();
  const favs = await getLocalFavorites(page);
  expect(favs.some((f) => f.title === 'Serie Test'), `preferiti locali: ${JSON.stringify(favs)}`).toBe(true);

  // Persistenza: ricarica (l'account salvato si ripristina da solo),
  // il preferito è ancora lì.
  await page.reload();
  await ensureLoggedInXtream(page);
  await gotoTab(page, 'favorites', 'Preferiti');
  await expect(page.getByText('Serie Test').first()).toBeVisible();
  expectCleanNetwork(net);
});
