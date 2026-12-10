# WORK LOG — Fase 6: collaudo multipiattaforma (web app)

## Decisione di fondo (2026-12-10)

Giuseppe: "Ma tanto la web app si userà anche su mobile, perchè devo
costruire un'altra app??" — Decisione: la web app sul mobile È l'app.
Niente player nativo, niente EAS/prebuild, niente build native. La
Fase 6 è collaudo della web app su dispositivi reali, non costruzione.
Giuseppe ha iPhone + iPad (confermato 2026-12-10 ~23:08 CET); nessun
dispositivo Android fisico noto.

Analisi gap completata 2026-12-10 ~23:05 CET (solo lettura, appunti
in `~/workspace/fase6/`): il Web è collaudato, il player nativo non
esiste (player DOM `<video>` senza guardia di piattaforma; flussi
account Web-only in `App.tsx`). Blocchi 1–10 proposti in
`~/workspace/fase6/04-blocchi-proposti.md`; dopo la decisione i
blocchi nativi (fondamenta native, player nativo, emulatore Android)
sono usciti dall'ambito e la fase è diventata: E2E Web, WebKit,
layout tablet, prove fisiche iPhone/iPad, chiusura.

## Blocco 3 — Test E2E Web con Playwright (2026-12-10, verificato)

- Playwright `@playwright/test@1.65.2` (corrisponde a chromium-1255
  già in cache; zero download di browser), config
  `apps/frontend/playwright.config.ts`, suite in `apps/frontend/e2e/`
  (6 spec, helper, fixture, global-setup, README).
- Progetti: desktop-chromium 1280×800, phone-chromium 390×844 (UA
  mobile, Chromium esplicito — il device 'iPhone 14' usa WebKit),
  tablet-chromium 1024×768. Script `test:e2e` e `test:e2e:ui`.
- Server di prova in `~/workspace/fase6-b3/` (`start-servers.sh` /
  `stop-servers.sh`): backend copia test fase3-b9
  (`STREAMIX_TEST_ALLOW_PRIVATE=1`), provider Xtream di prova
  :18899, fwd-proxy :3129, export :8899. Al provider è stata
  aggiunta (fuori dal repo, additiva) `/playlist-live.m3u` + rotta
  `/live/...` (2 canali "Canale Test 1/2"): la vecchia
  `/playlist-serie.m3u` viene classificata come serie dal parser.
- **Risultati: 30/30** (10 scenari × 3 progetti): boot gate, login
  Xtream, cataloghi (Live/VOD vuoti: niente inventato), ricerca,
  riproduzione episodio e live M3U oltre 5 s, preferiti con
  persistenza, validazione form account, guest con zero chiamate
  Supabase e zero errori console/richieste fallite.
- Bug reale minore trovato (segnalato, non corretto): il player live
  prova mpegts.js su sorgente mp4 e logga un `console.error`
  (`[TransmuxingController] > Non MPEG-TS/FLV...`), poi ripiega e
  riproduce. Con un live TS reale non succede. La suite lo tollera
  solo nello spec 04 (allowlist documentata).
- Flussi con account Streamix reale (login/logout/sync) — COMPLETATI
  2026-12-11 ~00:10 CET con `e2e/07-account-confirmed.spec.ts` (utente
  confermato `fase6-e2e-test-1@gmail.com` creato da dashboard, eliminato
  dopo — count 0; nessuna email inviata, regola bounce): login reale,
  sezione Account completa, preferito guest in cloud via PostgREST,
  logout pulito. **4/4 progetti** (desktop/phone/tablet Chromium +
  desktop WebKit); suite E2E completa **44/44**. Note: prima esecuzione
  desktop 1 fallimento per strict-mode su `getByText('Sincronizzazione')`
  (2 elementi — corretto con `.first()`); WebKit non partiva dopo un
  riavvio VM per `libgstreamer-1.0.so.0` mancante (reinstallate le dip
  con `npx playwright install-deps webkit` — le dip di sistema non
  sopravvivono al riavvio della VM, da reinstallare se serve).

## Blocco 4 — WebKit live (2026-12-10, verificato)

- Progetto `desktop-webkit` aggiunto alla config Playwright
  (motore WebKit, NON Safari vero).
- Prima esecuzione: 10/10 falliti per librerie di sistema mancanti
  (libavif, libmanette, libenchant, libsecret, libgles2). Risolto
  con `npx playwright install-deps webkit` (VM root, apt).
- **Risultati: 10/10** (stessi 10 scenari, 1.1 min): boot, login,
  cataloghi, ricerca, riproduzione episodio e live oltre 5 s,
  preferiti, validazione account. Il ramo HLS nativo è esercitato
  dal vivo su motore WebKit senza errori.
- Resta aperto il test su Safari reale (solo iPhone/iPad di Giuseppe).

## Blocco 6 — Layout tablet e breakpoint (2026-12-10, verificato)

- Nuovo `src/theme/breakpoints.ts`: regola unica documentata —
  telefono < 600, tablet 600–899, desktop ≥ 900 — con helper
  `getLayoutMode`, `isDesktopLayoutWidth`, `isMobileLayoutWidth`,
  `isCompactWidth`, e test `breakpoints.test.ts` (4 test ai bordi
  599/600/768/834/899/900).
- Applicata a 15 file: la soglia 768 dei componenti interni (Header,
  EpgModal, EpgGuideView, ContentDetailsScreen, SeriesDetailsModal)
  ora è la soglia desktop 900, coerente con `App.tsx`; la soglia 600
  (modali login/account, poster Home, player compatto) ora usa
  `isCompactWidth`; `MobileApp.isTablet` usa `TABLET_MIN_WIDTH`;
  `App.tsx`/`CategorySelector`/`DesktopApp` usano
  `DESKTOP_MIN_WIDTH`. La scala di densità griglie in `SearchScreen`
  (650/1000/1400) resta separata e documentata come tale.
- Fix sovrapposizione X/"Guarda Ora" nella modale EPG
  (`paddingRight: 56` sull'header; nota cosmetica aperta dalla
  Fase 2) e stessa guardia nel titolo dei dettagli serie.
- `accessibilityLabel` mancanti sui pulsanti EPG/preferiti di
  `MobileLiveItem` (parità con `StreamCard` su desktop): senza
  etichetta il pulsante non era raggiungibile dai test né dagli
  screen reader. Invisibile, zero rischio.
- Verifica live (driver CDP `~/workspace/fase6-b6/cdp-b6.mjs`,
  risultati in `risultati-tablet.json`): **72/72 PASS** alle
  viewport 390×844, 768×1024, 834×1194, 1024×768, 1280×800 —
  niente overflow, nessun elemento sporgente, tab Live/VOD/
  Preferiti, modale EPG che si apre e "Guarda Ora" libero dalla X
  (gap 24 px, sovrapposizione 0, misurato geometricamente e
  confermato da screenshot), dettagli serie con freccia indietro
  visibile, player a 768 oltre 3 s, zero errori console, zero
  richieste fallite.
- Diagnosi delle run intermedie (24/41, 36/46, 64/68, 59/68),
  tutte artefatti del driver o marker sbagliati, nessuna un bug
  dell'app: tab VOD vuota (provider senza film), tab Live vuota via
  Xtream (i canali live esistono solo via M3U `playlist-live.m3u`),
  marker 'Stagioni' (la modale mostra "Stagione 1"/"Episodi"),
  click senza scroll, selettore "Guida TV" che prendeva la tab in
  basso (il pulsante mobile non aveva etichetta), `el.click()` che
  non attiva onPress in React Native Web (servono click per
  coordinate), misura di sovrapposizione sul bordo finestra invece
  che sulla scheda modale (centrata, maxWidth 680).
- Teoria scartata con evidenza: la barra delle tab che coprirebbe i
  pulsanti delle schede live a 390 px — il rettangolo misurato era
  quello della tab "Guida TV" in basso, non del pulsante. Nessun
  fix di padding applicato.
- Dead code trovato: `SeriesDetailsModal` non è usato da nessuna
  parte (i dettagli serie si aprono come `ContentDetailsScreen`).
  Rimosso nel blocco di pulizia 2026-12-11 (decisione di Giuseppe):
  file cancellato, nessun riferimento residuo nel codice.

## Blocco pulizia (2026-12-11, verificato)

- **`SeriesDetailsModal` rimossa** (decisione di Giuseppe): grep su
  tutto il repo conferma che era usata solo nel suo file (i dettagli
  serie si aprono come `ContentDetailsScreen`); file cancellato
  (432 righe), nessun riferimento residuo nel codice (restano solo le
  citazioni storiche in questi documenti).
- **`console.error` mpegts su live mp4 NON corretto, di proposito**
  (analisi con evidenza, niente forzature): causa radice è
  `App.tsx:970` — per i live l'estensione è un default (`'ts'` fuori
  Apple), non un rilevamento; `playerEngine.isTsUrl` la tratta come
  prova di TS, quindi mpegts.js parte anche su mp4 e logga
  `[TransmuxingController] > Non MPEG-TS/FLV...` (log interno della
  libreria, non nostro), poi ripiega in transcodifica e riproduce.
  I fix possibili sono peggio del bug: (a) derivare l'estensione
  dall'URL M3U romperebbe i live TS veri senza estensione
  (`classifyHtml5Error` dà errore terminale senza `.ts` da convertire
  in `.m3u8`, senza ripiego in transcodifica); (b) provare HTML5
  prima di mpegts aggiungerebbe un tentativo fallito e ritardo a
  ogni zapping dei live TS senza estensione (forma comune in M3U);
  (c) sniffing del contenuto (probe Range/ffprobe) aggiunge latenza
  e rischi CORS sul percorso caldo. Il bug è solo un log in console:
  la riproduzione funziona. L'allowlist in `04-live-m3u.spec.ts`
  resta, con il motivo documentato nel commento.
- Verifiche: test frontend **527/527**, backend **58/58**, tsc pulito,
  `git diff --check` pulito, export web OK (con config di test
  incorporata, poi `.env` temporaneo rimosso di nuovo), E2E completa
  **40 passed + 4 skipped** (gli skipped sono lo spec 07, senza
  utente confermato in questo blocco — nessun utente, nessuna email).
  WebKit partito senza reinstallare le dip. Server di prova spenti.

- Test frontend: **527/527** (28 file, +4 test breakpoint).
- Test backend: **58/58** (`[Worker Error] start failed` è rumore
  atteso di `test_hls_concurrency.py:172`).
- TypeScript pulito, `git diff --check` pulito, Expo Web export OK.
- E2E Chromium: **30/30**; E2E WebKit: **10/10**; driver tablet: **72/72**;
  flussi account confermato (07): **4/4**; suite E2E completa: **44/44**.
- File temporaneo `apps/frontend/.env` rimosso dopo le verifiche;
  server di prova spenti.

## PENDING — prove fisiche (Giuseppe)

Checklist iPhone e iPad in `docs/TESTING_FASE6.md`. Restano fuori
dalla VM: Safari reale, rotazione/touch/safe-area su fisico,
"Aggiungi a Home" iOS, sessioni lunghe e cambi di rete su fisico,
account Streamix reale in E2E (serve utente confermato da
dashboard). Android fisico ed emulatore non coperti (nessun
dispositivo; emulatore impraticabile in VM: niente KVM, RAM
satura). I difetti trovati sul fisico vanno triageati: i fix sono
blocchi di Fase 6 solo se piccoli.

## Chiusura Fase 6 (da completare dopo le prove fisiche)

- Checklist iPhone/iPad eseguite e firmate voce per voce.
- Matrice di copertura finale aggiornata con gli esiti fisici.
- Criterio di completamento (da `04-blocchi-proposti.md`) verificato
  voce per voce; questa sezione va compilata allora, non ora.
