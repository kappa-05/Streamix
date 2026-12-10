// 03 — Riproduzione VOD (episodio di serie): il video avanza oltre 5 s
// e il player si chiude.
import { test, expect } from './fixtures';
import { expectCleanNetwork } from './fixtures';
import { expectBootGate, loginXtream, playEpisodeTo, videoTime } from './helpers';

test('riproduzione episodio: video avanza oltre 5 s e player si chiude', async ({ page, net }) => {
  await expectBootGate(page);
  await loginXtream(page);
  const reached = await playEpisodeTo(page, 5);
  expect(reached, `video fermo a ${reached} s`).toBeGreaterThanOrEqual(5);
  expect(await videoTime(page), 'player ancora aperto dopo la chiusura').toBe(-1);
  expectCleanNetwork(net);
});
