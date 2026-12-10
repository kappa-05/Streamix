// 04 — Riproduzione live via playlist M3U di prova.
// La playlist /playlist-live.m3u del provider espone 2 canali live
// ("Canale Test 1/2", gruppo "Canali Test"): il player live deve
// avanzare oltre 5 s e chiudersi. La vecchia /playlist-serie.m3u NON
// va bene per il live: il parser M3U la classifica come serie.
import { test, expect } from './fixtures';
import { expectCleanNetwork } from './fixtures';
import { expectBootGate, loginM3u, gotoTab, waitVideoTime, closePlayer, videoTime, playLiveChannel } from './helpers';
import { M3U_LIVE_URL } from './helpers';

test('riproduzione live M3U: canale visibile, video avanza oltre 5 s, player si chiude', async ({ page, net }) => {
  await expectBootGate(page);
  await loginM3u(page, M3U_LIVE_URL);
  await gotoTab(page, 'live', 'Canale Test 1');
  await playLiveChannel(page, 'Canale Test 1');
  const reached = await waitVideoTime(page, 5);
  expect(reached, `video live fermo a ${reached} s`).toBeGreaterThanOrEqual(5);
  await closePlayer(page);
  expect(await videoTime(page), 'player ancora aperto dopo la chiusura').toBe(-1);
  // NOTA (bug reale minore, NON corretto di proposito — vedi
  // docs/WORK_LOG_FASE6.md, blocco pulizia): il player live prova
  // mpegts.js anche su sorgente mp4 e logga "Non MPEG-TS/FLV,
  // Unsupported media type!" in console, poi ripiega e la riproduzione
  // funziona. Evitare il tentativo richiederebbe un rilevamento del
  // contenitore (URL senza estensione non distinguono TS da mp4, e un
  // tentativo HTML5 prima di mpegts rallenterebbe lo zapping dei live
  // TS veri senza estensione): costo superiore al beneficio per un
  // log in console. Tollerato qui solo per questo messaggio, non per
  // altri errori console.
  expectCleanNetwork(net, { allowConsolePatterns: [/Non MPEG-TS\/FLV, Unsupported media type/] });
});
