# Registro di lavoro — Fase 3 (Player)

Ambito di questo registro: **solo player Web**. Il nativo (Android/iOS) è
fuori ambito. Il backend è toccato solo quando serve al player Web.

Regola di lavoro: implementazione diretta su `main`, verifica locale, mostrare
le modifiche prima del push; push solo con il via libera di Giuseppe.

## Stato della Fase 3 (analisi gap, 2026-12-09, main 9606a75)

Tabella dall'analisi gap:

| Attività | Stato |
|---|---|
| Live TV | ✅ |
| VOD | ✅ / parziale (sempre ritrascodificato: vedi gap 1) |
| Serie | ⚠️ parziale (episodio end-to-end mai verificato) |
| Riproduzione HLS | ✅ |
| Buffering | ⚠️ parziale (nessun watchdog stallo) |
| Cambio canale | ⚠️ parziale (race: il vecchio canale può tornare da solo) |
| Gestione errori | ✅ / parziale |
| Audio | ✅ |
| Tracce audio multiple | ⚠️ parziale (assenti per live TS e Safari nativo) |
| Sottotitoli | ⚠️ parziale (HLS sovrascritti da media_info) |
| Controlli player | ✅ |
| Cleanup | ⚠️ parziale |
| Concorrenza | ✅ / parziale |
| Stabilità sessioni lunghe | ⚠️ parziale |
| Prestazioni | ⚠️ parziale (dropped frames mai misurati) |

## Gap confermati e blocchi proposti (in sequenza)

1. **Race cambio canale rapido** — il vecchio canale può tornare da solo
   (timeout fallback 200-300 ms senza controllo di identità) → Blocco 1.
2. **VOD/serie SEMPRE ritrascodificati** — `canPlayHevc()` restituisce sempre
   false, `h264=1` forzato bypassa il Blocco 5 Fase 1 → Blocco 2.
3. **Sottotitoli HLS sovrascritti** dalla fetch media_info, selezione può
   fallire in silenzio → Blocco 3.
4. **Nessun watchdog stallo / retry automatico** → Blocco 4.
5. **Tracce audio assenti** per live TS e Safari nativo → Blocco 5.
6. **Niente "Torna alla diretta" né zapping** → Blocco 6.
7. **Zero test automatici del player** → Blocco 7.
8. **Stabilità sessioni lunghe + dropped frames** → Blocco 8.
9. **Verifica live serie end-to-end** → Blocco 9.
10. **Chiusura Fase 3** → Blocco 10.

## Blocco 1 — Fix race cambio canale

**Data:** 2026-12-09. **Stato:** implementato e verificato, non committato.

**Problema:** i fallback del player usavano `setTimeout` (200-300 ms) senza
alcun controllo di identità dello stream: HLS ERROR default
(`usePlayerCore.ts`, ramo live `.ts` e ramo VOD `h264=1`), mpegts ERROR
(transcode e cambio formato), catch mpegts, MEDIA_INFO AAC (transcode) e
HTML5 `onError` (live `.ts`→`.m3u8`, VOD HLS, VOD `h264=1`). Se l'utente
cambiava canale dentro quella finestra, l'effect di lifecycle azzerava
`isSwitchingRef` e caricava il nuovo canale, poi il timeout del vecchio
scattava e `loadStreamRef.current?.(altUrl)` distruggeva il nuovo engine e
ricaricava l'URL del vecchio canale. Stesso difetto in
`handleSelectAudioTrack`: dopo `await fetch(master)` chiamava
`loadStreamRef.current?.(nextUrl)` senza verificare che il canale fosse
ancora lo stesso (né che il player fosse ancora aperto).

**Modifiche:**
- Nuovo `apps/frontend/src/services/streamSession.ts`: guardia di sessione
  pura (`createStreamSessionGuard`): ogni caricamento apre una nuova
  sessione; `bump()` invalida la sessione corrente e cancella i timeout in
  sospeso; `schedule(fn, ms)` esegue il callback solo se la sessione è
  ancora quella in cui è stato programmato; `token` + `isCurrent(token)` per
  le continuazioni dopo un `await`. Stesso schema del guard a request-id già
  usato in `App.tsx` (`seriesEpisodeRequestId`).
- `apps/frontend/src/components/player/usePlayerCore.ts`: tutti i 9 timeout
  di fallback passano a `streamSession.schedule()`; `bump()` a ogni cambio
  canale (effect di lifecycle), in cleanup (unmount/chiusura), in `retry()`
  e in `handleClose()`; `handleSelectAudioTrack` cattura il token prima
  della fetch del master e lo verifica dopo (salta il ricaricamento e non
  mostra errori terminali se la sessione è cambiata). Restano solo i due
  timeout di feedback UI (volume/fit), non legati al caricamento.
- Nuovo `apps/frontend/src/services/streamSession.test.ts`: 9 test Vitest
  per la guardia (callback eseguito/ignorato, `clear()`, token, timeout a
  0 ms, scenario selezione traccia).

**File modificati:**
- `apps/frontend/src/services/streamSession.ts` (nuovo)
- `apps/frontend/src/services/streamSession.test.ts` (nuovo)
- `apps/frontend/src/components/player/usePlayerCore.ts`

**Verifiche:**
- `npm test`: 104/104 verdi (95 preesistenti + 9 nuovi).
- `npx tsc --noEmit`: pulito.
- Expo Web export: OK.
- Headless Chromium: zapping rapido e race da canale rotto (dettagli sotto).

**Verifica headless (2026-12-09, Chromium headless-shell 159, driver CDP in
`/tmp/fase3-b1/cdp-test.mjs`):**

Ambiente di test: media generati in locale (4 canali HLS 30 s + 1 canale
rotto `.ts` che risponde 404 + 1 VOD MP4 con 2 tracce audio), media server
con Range+CORS su :18891, backend di test = copia di `server.py` in /tmp
con sola patch locale (`STREAMIX_TEST_ALLOW_PRIVATE=1` per loopback +
`ALLOWED_ORIGINS` con l'origin del frontend), export Expo con
`EXPO_PUBLIC_API_URL=http://127.0.0.1:8080` servito su :8891. Login M3U
reale via UI (tab "Link M3U Diretto", proxy OFF).

- **Race (codice corretto): 21/21 asserzioni verdi.** Canale Rotto →
  errore mpegts rilevato dopo ~80 ms; cambio a Canale Due dopo ~103 ms
  (dentro la finestra di 250 ms del fallback); zero richieste
  `/api/live_transcode` del vecchio canale dopo il cambio; titolo player =
  Canale Due; `currentTime` avanza (2.02 → 2.72); nessun errore terminale.
- **Zapping: 10 cambi canale in 458-611 ms** (3 run); ultimo canale =
  Canale Tre, in riproduzione (`currentTime` avanza); zero fallback
  transcode scattati; nessun errore terminale.
- **Selezione traccia audio (VOD via backend HLS):** modale "Audio &
  Sottotitoli" aperta; dopo la selezione di "English", richiesta master
  `.../api/hls/<id>/index.m3u8?audio_track=1` osservata; riproduzione
  continua (riparte da 0.00 dopo il ricaricamento); nessun errore terminale.
- **Validazione A/B (stesso test, `usePlayerCore.ts` ripristinato a HEAD
  con `git stash`): 8/11, la race riappare.** Dopo il cambio a Canale Due
  (113 ms dall'errore), il fallback del vecchio canale scatta: il backend
  registra `/api/live_transcode` → 502 e il player mostra "Errore di
  Riproduzione / Il canale usa un formato che il browser non riesce a
  riprodurre nemmeno con la transcodifica", `currentTime` fermo a 0.00.
  Lo zapping successivo resta bloccato dallo stato di errore. Dopo
  `git stash pop` e ricostruzione dell'export, il test sul codice corretto
  torna 21/21.
- **Nota di misura:** l'asserzione "zero richieste live_transcode dopo il
  cambio" è debole come controllo temporale — `switchedAt` viene registrato
  solo a click completati, quindi la richiesta del fallback (già partita)
  può cadere prima del timestamp; la prova decisiva della race sono
  l'errore terminale e il `currentTime` fermo nel run non corretto,
  contro riproduzione pulita nel run corretto.
- Screenshot: `/tmp/fase3-b1/race-dopo-cambio.png`,
  `/tmp/fase3-b1/zapping-finale.png`, `/tmp/fase3-b1/audio-dopo-cambio.png`;
  risultati JSON: `/tmp/fase3-b1/risultati-fixed.json`,
  `/tmp/fase3-b1/risultati-unfixed.json`.
- **Race residue:** nessuna osservata nei percorsi coperti. Resta il
  dettaglio pre-esistente (fuori ambito): la modale tracce dopo un cambio
  canale in corsa resta aperta con lista svuotata.

**Limiti noti:**
- La guardia copre i fallback programmati e le continuazioni dopo `await`
  in `handleSelectAudioTrack`. Errori fuori dal render React (handler,
  promise) restano fuori ambito di questo blocco.
- Il percorso HTML5 `onError` è protetto dalla stessa guardia ma non è
  esercitabile in headless Chromium (HLS/MPEG-TS gestiscono gli stream
  prima di arrivare al percorso HTML5): è coperto dai test unit della
  guardia, non da una prova live.

---


## Blocco 2 — VOD/serie senza ritrascodifica inutile

**Obiettivo:** togliere il `h264=1` forzato su ogni URL VOD/serie: il probe
backend (Fase 1 Blocco 5) decide da solo — H.264 8-bit yuv420p in copy,
HEVC/10-bit/probe fallito in transcodifica.

**File modificati:**
- `apps/frontend/src/services/api.ts`:
  - `canPlayHevc()` (restituiva sempre `false`) rimossa.
  - `getHlsUrl`: `h264=1` solo se `forceH264` esplicito; niente piu
    forzatura di default. Il fallback con `h264=1` dopo errore di
    riproduzione in `usePlayerCore` (HLS ERROR default, HTML5 `onError`)
    resta intatto e funzionante: gli URL nuovi non contengono `h264=1`,
    quindi quei rami scattano come prima.
  - `buildStreamUrl` (ramo `direct_source` e ramo Xtream): VOD/serie senza
    `forceH264`. Percorso live invariato.
  - Nuovo `unwrapProxyUrl()`: toglie gli avvolgimenti
    `/api/proxy?url=...` (anche annidati) da un URL; `getProxyUrl`
    lo riusa (stessa logica di prima, solo estratta).
  - Bug trovato in verifica e corretto qui: `buildStreamUrl` passava a
    `getHlsUrl` il `direct_source` cosi com'era, ma il proxy riscrive
    gli URL dentro le playlist M3U scaricate (`rewrite_m3u8` nel backend),
    quindi un VOD M3U con proxy attivo arrivava all'endpoint HLS come
    `/api/proxy?url=<media>` e il backend rispondeva 403. Ora il ramo
    VOD/serie scarta l'avvolgimento e passa l'URL originale del media
    (FFmpeg lo scarica lato server). Vale anche per gli episodi serie
    (stesso ramo `direct_source`).
- `apps/frontend/src/services/api.test.ts`: 9 nuovi test (6 sugli URL
  VOD/serie senza `h264=1` + fallback forzato + live invariato; 3 su
  `unwrapProxyUrl` e VOD con `direct_source` avvolto nel proxy).

**Verifiche:**
- `npm test`: 113/113 verdi (104 preesistenti + 9 nuovi).
- `npx tsc --noEmit`: pulito. Expo Web export: OK.
- Verifica live headless (Chromium, driver CDP `/tmp/fase3-b2/cdp-test.mjs`,
  media generati in locale, backend reale `server.py` in `/tmp` con patch
  solo-loopback alla guardia SSRF — il DNS della VM risolve tutto in
  198.18.0.0/15, come nei blocchi precedenti; il repo backend non e
  toccato): 7/7 passi, 0 errori console.
  - VOD H.264 8-bit yuv420p (1280x720, 30 s): in riproduzione, avvio
    ~1,6 s, riprodotto fino alla fine (29.87/30.1).
  - VOD HEVC (1280x720, 30 s): in riproduzione, avvio ~4,2 s, riprodotto
    fino alla fine (30.02/30.0, `ended=true`); uscita a 1920x1080 come
    da transcodifica backend.
  - Serie S01E01: in riproduzione, avvio ~5,4 s (include 2 click di
    navigazione nella scheda).
  - Evidenza copy/transcode dal backend (hash della cartella variant):
    H.264 senza flag -> `video=copy`; H.264 con `h264=1` ->
    `video=h264`; HEVC senza flag -> `video=h264`.

**Misure prima/dopo (stesso film H.264, stessa macchina):**
- Backend, tempo master -> primo segmento sostanzioso: copy 852 ms
  (segmento 2,0 MB) contro transcode forzato 2807 ms (segmento 8,4 MB,
  upscale a 1920x1080): ~3,3x piu lento e ~4x piu byte per segmento.
- App, confronto A/B con `git stash` (codice vecchio): il vecchio codice
  non riusciva nemmeno ad avviare il VOD M3U con proxy attivo —
  `master.m3u8?url=/api/proxy?url=<media>&h264=1` -> 403 (bug
  dell'unwrap, vedi sopra). Con il fix, avvio H.264 1,6 s contro HEVC
  4,2 s nella stessa build (la transcode costa ~2,6 s anche quando non
  serve piu).
- Screenshot: `/tmp/fase3-b2/serie-playing.png`; risultati JSON:
  `/tmp/fase3-b2/risultati-fixed.json` (7/7),
  `/tmp/fase3-b2/risultati-before.json` (403 con il vecchio codice).

**Limiti noti:**
- In modalita copy i segmenti possono cadere solo sui keyframe della
  sorgente: con GOP molto lunghi (es. 10 s nel primo file di prova) la
  durata reale dei segmenti non corrisponde ai 6 s dichiarati
  nell'indice e la riproduzione si ferma prima della fine (limite gia
  noto del Blocco 5 Fase 1; rimedio: `force_h264=1`). I file di prova
  finali usano GOP di 2 s, realistico per VOD da provider.
- La transcodifica resta necessaria per: HEVC/VP9/AV1/MPEG-2/VC1,
  H.264 10-bit o non-yuv420p, probe fallito, e come fallback dopo errore
  (`h264=1`); l'audio viene sempre convertito in AAC.
- `net::ERR_ABORTED` (1) nel run finale: fetch di un segmento annullata
  alla chiusura del player tra un test e l'altro, benigna.
- La playlist di prova M3U e servita da `python http.server`, che
  dichiara `.m3u` come `audio/x-mpegurl`: e questo content-type a far
  scattare la riscrittura proxy del backend. Con playlist servite come
  `text/plain` la riscrittura non scatta e l'unwrap non serve, ma e
  comunque innocuo.

## Blocco 3 — Sottotitoli backend HLS

**Problema:** in `MANIFEST_PARSED` la lista corretta da
`hls.subtitleTracks` veniva impostata in modo sincrono, ma la fetch
`/api/media_info` (ramo audio, scatta sempre per i VOD backend HLS
perche il master non dichiara rendition audio) risolveva dopo e
sovrascriveva `subtitleTracks` con gli indici di stream della sorgente.
`handleSelectSubtitleTrack` cercava poi quell'id tra le rendition HLS:
senza corrispondenza `hls.subtitleTrack` restava invariato, ma l'UI
segnava comunque la traccia come attiva (selezione fantasma: l'utente
sceglie un sottotitolo e non appare niente, senza errore). Il caso si
riproduce in pratica dopo un cambio di traccia audio: il player
ricarica la media playlist (`index.m3u8`, senza rendition) e la lista
da media_info veniva offerta senza che ci fosse niente di
riproducibile.

**Correzioni:**
- `apps/frontend/src/components/player/usePlayerCore.ts` (+47/−33):
  la fetch `media_info` non tocca piu i sottotitoli (solo la parte
  audio resta); la lista in UI viene sempre dalle rendition HLS
  (`resolveSubtitleTrackList`); nuovo listener
  `SUBTITLE_TRACKS_UPDATED` che risincronizza la lista se le rendition
  arrivano o cambiano dopo `MANIFEST_PARSED`; `handleSelectSubtitleTrack`
  risolve la selezione con `resolveSubtitleSelection` e, se nessuna
  rendition corrisponde, non cambia niente in UI e non chiude la modale
  (niente selezione fantasma). "Disattivati" imposta sempre
  `hls.subtitleTrack = -1` e disattiva tutte le tracce in UI. Stessa
  guardia nel percorso nativo `video.textTracks`.
- `apps/frontend/src/services/subtitleTracks.ts` (nuovo): logica pura
  `mapHlsSubtitleTracks` (id = indice rendition, 1:1),
  `resolveSubtitleTrackList` (solo rendition HLS; le tracce sorgente
  non vengono mai offerte), `resolveSubtitleSelection` (-1 disattiva
  sempre; indice valido -> rendition; id senza corrispondenza -> null).
- `apps/frontend/src/services/subtitleTracks.test.ts` (nuovo): 10 test.

**Verifiche:**
- `npm test`: 123/123 verdi (113 preesistenti + 10 nuovi).
- `npx tsc --noEmit`: pulito. Expo Web export: OK.
- Verifica live headless (Chromium, driver CDP `/tmp/fase3-b3/cdp-test.mjs`,
  VOD di prova generato in locale con 2 audio + 2 sottotitoli reali
  IT/EN, backend reale `server.py` in `/tmp` con patch solo-loopback
  alla guardia SSRF e `ALLOWED_ORIGINS` di test; repo backend
  intatto): **11/11 passi, 0 errori console, 0 richieste fallite**.
  - Modale tracce: tab "Sottotitoli (2)" anche dopo che media_info
    risolve; righe ITA + ENG.
  - IT selezionato -> cue visibile a schermo
    ("Ciao, questi sono i sottotitoli italiani.", `mode=showing`,
    `activeCues=1`); "Disattivati" -> entrambe le tracce `disabled`,
    0 cue; EN selezionato -> cue "Hello, these are the English
    subtitles.".
  - Dopo cambio traccia audio (reload media playlist): modale
    "Sottotitoli (0)", `textTracks=[]` — nessuna traccia fantasma.
  - Screenshot: `/tmp/fase3-b3/subs-it.png`, `/tmp/fase3-b3/subs-en.png`;
    risultati JSON: `/tmp/fase3-b3/risultati-fixed.json` (11/11).
- Confronto A/B con `git stash` (codice vecchio, stesso driver in
  modalita `old`): 10/11 passi, ma dopo il cambio audio la modale
  offre "Sottotitoli (2)" da media_info e la selezione viene accettata
  in UI mentre `textTracks=[]` — **fantasma confermato**
  (`/tmp/fase3-b3/risultati-old.json`). Al primo caricamento il vecchio
  codice funzionava (gli id sorgente coincidono con gli indici
  rendition quando il master e usato): il fantasma si manifesta dopo
  il cambio traccia audio. Dopo `git stash pop` albero integro e test
  di nuovo 11/11.

**Percorsi non supportati (onesti, nessuna traccia finta in UI):**
- Live TS / mpegts: `mpegts.js` non espone tracce sottotitoli; il
  pulsante tracce non compare per i sottotitoli (solo audio se >1).
- HLS nativo Safari: `subtitleTracks` non viene popolato da
  `video.textTracks`, quindi la modale non offre sottotitoli; il ramo
  `textTracks` in `handleSelectSubtitleTrack` resta come fallback.
- Dopo un cambio traccia audio i sottotitoli non sono piu offerti
  finche non si riapre il contenuto (il reload usa la media playlist,
  senza rendition): limite noto, non una selezione fantasma.

**Limiti noti e osservazioni:**
- Il probe backend legge il titolo traccia da `title` o
  `handler_name`: nei file MP4 il titolo finisce nel tag `name`, quindi
  le etichette in modale sono "SubtitleHandler"/"SoundHandler" per
  tutte le tracce, distinte solo dal badge lingua (ITA/ENG). Cosmetico
  pre-esistente lato backend, fuori ambito di questo blocco (solo
  frontend).
- Il file di prova iniziale aveva il `moov` atom alla fine: ffmpeg via
  HTTP non poteva fare seek (il media server di prova non dichiara
  `Accept-Ranges`) e il worker HLS falliva. Rigenerato con
  `-movflags +faststart` (moov davanti): problema solo del media di
  prova, non del prodotto.
- I pulsanti del player non hanno `role="button"` nel DOM e i controlli
  si nascondono dopo 2,8 s: il driver usa click reali via CDP
  (`Input.dispatchMouseEvent`) e individua il pulsante tracce
  dall'icona Ionicons nel gruppo destro dei controlli.

## Blocco 4 — Watchdog stallo + retry automatico

**Data:** 2026-12-09. Base: main `7d2e587`. Stato: implementato e
verificato headless, **non committato, non pushato** (in attesa di
via libera di Giuseppe).

**Problema (verificato nel codice dall'analisi gap):** zero listener
`stalled`/`suspend`/`abort`/`emptied` in `usePlayerCore.ts`; un
buffering che non si risolveva restava fermo sullo spinner finche
l'utente non premeva "Riprova". Dopo un errore terminale non c'era
retry automatico (solo il pulsante manuale `retry()`).

**Obiettivo:** (1) watchdog che rileva uno stallo (buffering senza
avanzamento di `currentTime`) e tenta il recupero in ordine: prima
recupero leggero (`hls.startLoad()` / recovery media error per
HLS.js, ricarica leggera del motore per mpegts/HTML5), poi il
fallback esistente (transcode / `h264=1`) se il primo non basta;
(2) dopo un errore terminale, 1 retry automatico con backoff prima
di mostrare l'errore; (3) contatori in diagnostica.

**Soglie scelte (con motivo):**
- `STALL_THRESHOLD_MS = 15000`: il timeout frammenti HLS.js è 30 s
  con 6 retry; 15 s evita falsi positivi su reti lente e sull'avvio
  (H.264 in copy ~1,6 s, HEVC in transcodifica ~4,2 s misurati nel
  Blocco 2) ma reagisce prima che l'utente si arrenda.
- `STALL_CHECK_INTERVAL_MS = 5000`: controllo ogni 5 s, costo
  trascurabile (solo lettura di `currentTime` e flags).
- `AUTO_RETRY_DELAY_MS = 2000`: backoff breve, l'utente non vede
  l'errore lampeggiare e il backend ha il tempo di chiudere il
  worker fallito.
- `MAX_AUTO_RETRIES = 1`: niente loop infiniti; se anche il retry
  fallisce, errore mostrato come prima con pulsante "Riprova".

**File modificati (diff stat: 3 file tracciati + 2 nuovi):**
- `apps/frontend/src/services/stallWatchdog.ts` (nuovo) — logica di
  decisione pura e testabile: `createWatchdogState`,
  `watchdogOnWaiting`, `watchdogOnPlaying`, `watchdogOnProgress`,
  `evaluateWatchdog` (ritorna `'none' | 'soft-recovery' |
  'fallback-recovery'`), `watchdogOnRecovery`,
  `shouldAutoRetryTerminalError`. Semantica: stallo = `currentTime`
  fermo per >15 s mentre non in pausa/seek/fine/cambio; prima
  soft recovery, poi fallback dopo un'altra soglia intera; dopo il
  fallback nessuna altra azione automatica sullo stesso stallo;
  pausa/seek/fine chiudono il periodo di stallo e azzerano i
  recuperi; il ramo `switching` NON azzera i recuperi (altrimenti
  uno stallo dopo un fallback ricomincerebbe da soft e ricaricherebbe
  in loop senza azione utente); la ripresa azzera i recuperi, così
  uno stallo successivo riparte da soft. `stallsDetected` conta ogni
  periodo di stallo una sola volta.
- `apps/frontend/src/services/stallWatchdog.test.ts` (nuovo) — 11
  test: nessuno stallo con avanzamento; stallo oltre soglia ->
  soft-recovery (periodo contato una volta); stallo persistente ->
  fallback dopo un'altra soglia; dopo il fallback nessuna azione;
  pausa volontaria azzera l'orologio; seek/fine/cambio -> nessuna
  azione; playing/progress azzera stallo e recuperi; stallo rilevato
  dal solo `currentTime` fermo; auto-retry al massimo 1.
- `apps/frontend/src/services/PlayerDiagnosticsService.ts` —
  aggiunti `stallsDetected` e `autoRetries` a `PlayerDiagnostics`
  (valore iniziale 0) e righe nel report testuale.
- `apps/frontend/src/components/player/PlayerDiagnosticsModal.tsx` —
  due righe Metric: "Stalli" (`N rilevati`) e "Retry automatici" (`N`).
- `apps/frontend/src/components/player/usePlayerCore.ts` — cablaggio:
  `handleTerminalError`: primo errore terminale di una sessione di
  caricamento programma 1 auto-retry dopo 2 s (plain `setTimeout` +
  controllo token di sessione + controllo generazione di caricamento,
  così non scatta dopo cambio canale, chiusura, reload di fallback
  o retry manuale); se anche il retry fallisce terminalmente, o
  arriva un secondo errore terminale consecutivo, l'errore viene
  mostrato e l'auto-retry in sospeso annullato (niente sfarfallio,
  niente loop). Durante l'attesa resta lo spinner (nessun flash
  di errore). Usato per i percorsi terminali HLS (network/media/
  default), mpegts e HTML5; il fallimento del cambio traccia audio
  mantiene `setTerminalError` diretto (ritentare l'intero flusso
  sarebbe sbagliato). `attemptSoftRecovery()`: HLS.js `stopLoad()` +
  `startLoad()`; mpegts `unload()` + `load()` + `play()`; HTML5
  `video.load()` + play. Non tocca `currentTime`.
  `attemptFallbackRecovery()`: riusa la catena di fallback esistente
  (transcode per i live, `h264=1` per VOD/serie via HLS, pipeline
  HLS per i VOD diretti, ricarica stesso URL come ultima spiaggia),
  con i flag già tentati e la guardia `streamSession`; per VOD/serie
  preserva la posizione (`pendingSeek` = `currentTime` se > 2 s,
  così il reload non riparte da 0 a metà film; per i live non serve:
  si riparte dal live edge). `retry()` rifattorizzato in
  `performRetry(isAutoRetry)` + wrapper: l'auto-retry NON azzera
  `autoRetryAttemptedRef` (altrimenti il tentativo ritentato ne
  otterrebbe un altro all'infinito); il retry manuale sì. Entrambi
  azzerano lo stato watchdog. `loadGenerationRef` incrementato a ogni
  `loadStream()`. Eventi cablati: `onWaiting` ->
  `watchdogOnWaiting`; `onPlaying` -> `watchdogOnPlaying`;
  `onTimeUpdate` -> `watchdogOnProgress`; intervallo di 5 s
  nell'effect degli eventi video che chiama `evaluateWatchdog` ed
  esegue l'azione, sincronizzando `stallsDetected` in diagnostica
  solo quando cambia; intervallo pulito nel cleanup. Stato watchdog
  e flag auto-retry azzerati nell'effect di lifecycle (cambio stream)
  e in `performRetry`; auto-retry in sospeso annullato nel cleanup
  del lifecycle e in `handleClose`.

**Bug pre-esistente trovato e corretto in verifica (manifest HLS):**
in hls.js 1.7.3 un errore di caricamento del manifest è `fatal: true`
subito (`playlist-loader.ts`: `case MANIFEST: fatal = true`), e il
vecchio ramo `NETWORK_ERROR` chiamava `hls.startLoad()` che da solo
NON ricarica il manifest (il loader non è in STOPPED): il player
restava fermo sullo spinner per sempre, senza errore e senza retry
(confermato A/B: col vecchio codice il film con master 403 non mostra
mai l'errore entro 210 s). Ora il ramo manifest usa
`hls.loadSource(targetUrl)` (con flag dedicato
`manifestReloadAttemptedRef`, separato da `hlsFallbackAttemptedRef`
così il recupero `startLoad()` dei frammenti resta disponibile); se
anche il reload del manifest fallisce, errore terminale con retry
automatico. Trovato anche che il watchdog non scattava a manifest
fallito: il video è `paused` dall'inizio e la guardia pausa lo
bloccava. Ora `paused` vale come pausa volontaria solo se la
riproduzione è già partita almeno una volta
(`firstPlaybackAtRef !== null`): prima del primo `playing` un avvio
che non parte mai è uno stallo, non una pausa.

**Test:** `npx tsc --noEmit` pulito; `npm test` **134/134** (123
pre-esistenti + 11 nuovi), 11 file. Expo Web export OK.

**Verifica headless (Chromium headless-shell via CDP, tutto in
`/tmp/fase3-b4/`, backend di prova con patch SSRF solo-loopback,
media server che rallenta gli mp4 a ~512 KB/s e blocca il trasferimento
mentre esiste il flag `HANG`):** driver `cdp-test.mjs`, 3 scenari,
risultati in `risultati-fixed.json` — **16/16 asserzioni PASS**:
- S1 VOD normale (Film Breve Test, 30 s): riproduzione fino alla
  fine, nessun errore, contatori diagnostica 0/0, 1 sola master
  request (nessun retry spurio).
- S2 errore terminale (Film Vietato Test, master 403 per host
  `localhost` rifiutato dalla guardia): log "retry automatico" 1
  volta, errore NON mostrato prima del retry, diagnostica
  `autoRetries=1`, errore mostrato dopo il fallimento del retry,
  nessun terzo tentativo (master e log retry stabili per 10 s dopo
  l'errore).
- S3 stallo (Film Stallo Test, HANG dopo `currentTime > 3`):
  `currentTime` fermo a 5,93; watchdog: log recupero leggero, poi
  log fallback + richiesta `h264=1`; dopo rimozione HANG ripresa
  automatica da 5,93 a 6,25 (posizione preservata, non da 0);
  nessun errore terminale; diagnostica `stalls=1`, `fallback=1`,
  `autoRetries=0`.
- Nota: il film 404 "Film Morto Test" NON va bene per S2: il master
  risponde 200 e i segmenti 503, quindi il player va in stallo (caso
  watchdog, coperto da S3) e l'errore fatale arriverebbe solo dopo
  minuti di retry HLS. Per S2 serve il 403 a livello di manifest.

**Confronto A/B (`git stash -u`, export vecchio, driver modo `old`,
`git stash pop`, albero integro):** col vecchio codice S1 resta verde
ma i contatori `stalls`/`autoRetries` sono `null` (campi inesistenti);
S2: nessun log di retry, errore mai mostrato entro 210 s (player fermo
sullo spinner per sempre). Il confronto prova che retry automatico,
errore mostrato e recupero da stallo vengono dal nuovo codice e non
da HLS.js interno.

**Limiti noti e osservazioni:**
- Dopo il fallback recovery non c'è altra azione automatica sullo
  stesso stallo: se anche il fallback non sblocca, resta lo spinner
  finché l'utente non preme "Riprova" (scelta deliberata, niente loop).
- Il recupero leggero mpegts (`unload()` + `load()` + `play()`) è
  best-effort: non è stato verificato headless con un live TS reale
  (i test usano VOD HLS); il percorso mpegts condivide però lo stesso
  `handleTerminalError` e lo stesso watchdog.
- La preservazione della posizione nel fallback vale per VOD/serie;
  per i live il reload riparte dal live edge.
- Un avvio più lento di 15 s con zero avanzamento viene trattato come
  stallo (soft recovery innocua, poi fallback dopo altri 15 s): con
  gli avvii misurati finora (max ~4,2 s) non è un falso positivo
  realistico, ma su reti molto lente il fallback potrebbe forzare una
  transcodifica `h264=1` su un VOD che stava solo partendo piano.
- Dopo che l'errore terminale è mostrato, la modale diagnostica non è
  più raggiungibile dai controlli (l'overlay errore la copre): i
  contatori vanno letti prima che l'errore compaia, o dal report
  testuale.

## Blocco 5 — Tracce audio live TS + Safari

**Data:** 2026-12-09. Base: main `7cf93f3`. Stato: implementato e
verificato headless, **non committato, non pushato** (in attesa di
via libera di Giuseppe).

**Problema (verificato nel codice dall'analisi gap):** tracce audio
multiple assenti per live TS e Safari nativo. Per HLS.js diretto
funzionava (`hls.audioTrack`) e per backend HLS funzionava via
reload della media playlist con `audio_track` e seek preservato. Ma
nel ramo mpegts (live TS) non veniva mai popolato `audioTracks`
(niente `setAudioTracks` in `usePlayerCore.ts:427-541`), e su Safari
(HLS nativo) `video.audioTracks` non veniva mai letto: il pulsante
tracce non compariva e l'utente non poteva cambiare lingua.

**Obiettivo:** (1) live TS: elencare le tracce audio da
`/api/media_info` e consentire il cambio traccia via reload con
`audio_track`, riutilizzando la logica esistente di
`handleSelectAudioTrack` (con la guardia `streamSession` del
Blocco 1); (2) Safari HLS nativo: leggere `video.audioTracks`,
mostrarle nella modale e impostare `enabled = true` alla selezione;
(3) non cambiare il comportamento dei percorsi che già funzionano
(HLS.js diretto, backend HLS).

**Perché il cambio live TS passa dalla pipeline HLS (decisione
chiave):** dentro il motore mpegts non c'è modo di cambiare traccia:
mpegts.js non espone tracce audio e `/api/live_transcode` mappa
sempre solo `0:a:0` (il parametro `audio_track` verrebbe ignorato:
offrirlo sarebbe una selezione fantasma). L'unica via frontend-only
è la pipeline HLS del backend, che serve varianti per `audio_track`
(verificato: segmento con `audio_track=0` = 440 Hz, con
`audio_track=1` = 880 Hz — il cambio è reale, non solo un URL).
Il backend non è stato toccato.

**File modificati (diff stat: 2 file tracciati + 2 nuovi, +157/−4
nel tracciato):**
- `apps/frontend/src/services/audioTracks.ts` (nuovo) — logica pura:
  `mapMediaInfoAudioTracks` (id = `stream_index`, etichetta da titolo
  o lingua), `mapNativeAudioTracks` (id = indice, attiva = `enabled`;
  lista assente/vuota → lista vuota, niente tracce finte),
  `extractRawLiveSourceUrl` (scarta gli avvolgimenti `/api/proxy` e
  `/api/live_transcode` per ottenere la sorgente grezza da probare e
  da passare alla pipeline HLS).
- `apps/frontend/src/services/audioTracks.test.ts` (nuovo) — 12 test.
- `apps/frontend/src/components/player/usePlayerCore.ts` (+158/−4
  circa) — ramo mpegts: fetch `/api/media_info` sulla sorgente
  grezza (parallela alla riproduzione, con guardia di sessione) e
  popolazione di `audioTracks`; `refreshNativeAudioTracks` +
  `openTrackModal` (rilegge le tracce native prima di aprire la
  modale); `handleSelectAudioTrack`: nuovo ramo Safari nativo
  (`enabled = true` sulla traccia scelta, indice fuori intervallo
  ignorato) e nuovo ramo live TS (traccia 0 = già in riproduzione su
  mpegts, nessun reload; altrimenti master HLS dalla sorgente grezza
  → media playlist + `audio_track=idx` → `loadStream`, con guardia
  di sessione dopo l'await; per i live nessuna preservazione della
  posizione — la sessione HLS nasce al cambio, il segmento 0 è il
  live edge; per i VOD .ts diretti si preserva come nel ramo
  backend HLS). Percorsi HLS.js diretto e backend HLS invariati.
- `apps/frontend/src/components/UniversalVideoPlayer.tsx` (+3/−2) —
  il pulsante tracce usa `openTrackModal` invece di
  `setTrackModalVisible(true)` (la chiusura resta invariata).

**Test (Vitest):** 12 nuovi test in `audioTracks.test.ts`:
mapping da media_info (id, etichette, attiva, casi senza titolo /
lingua / stream_index, lista vuota/assente → vuota), mapping
native (attiva = enabled, lista assente/vuota → vuota),
`extractRawLiveSourceUrl` (URL grezzo, proxy singolo e annidato,
live_transcode, stringa vuota). Totale: **146/146** (134 + 12),
`npx tsc --noEmit` pulito, Expo Web export OK.

**Verifica headless (Chromium via CDP, driver `cdp-test.mjs`,
media generati in locale, backend reale in `/tmp` con patch
solo-loopback alla guardia SSRF + `ALLOWED_ORIGINS` esteso alla
porta del frontend di prova — backend del repo intatto):
live TS di 120 s con 2 audio reali (ITA 440 Hz, ENG 880 Hz) +
VOD `film_subs.mp4` (2 audio + 2 sottotitoli). Risultati in
`risultati-fixed.json` — **12/12 asserzioni PASS, 0 errori console,
0 richieste fallite:**
- A. Live TS: riproduzione via MPEG-TS (fetch media_info sulla
  sorgente grezza + video MSE blob); pulsante tracce visibile
  (2 tracce da media_info); modale tab "Audio (2)", righe
  "Audio ITA" + "Audio ENG"; click ENG → richiesta `audio_track=1`
  osservata (3 richieste) e 10 segmenti HLS con `audio_track=1`
  scaricati; riproduzione continua senza errore (currentTime
  0,00 → 1,70 dopo il cambio).
- B. VOD backend HLS (regressione): riproduzione, modale
  "Audio (2)", click English → `audio_track=1`, riproduzione
  continua (currentTime 4,68 → 6,49).

**Confronto A/B (`git stash -u`, export vecchio, driver modo `old`,
`git stash pop`, albero integro, export ricostruito, run fixed di
nuovo 12/12):** col vecchio codice il live TS parte ma
`media_info` non viene mai richiesto e il pulsante tracce è
**assente** — l'utente non può cambiare lingua sul live. Il
confronto prova che lista e cambio vengono dal nuovo codice.

**Limiti noti e osservazioni:**
- Dopo il cambio traccia su un live TS, il canale resta sulla
  pipeline HLS finché non viene riaperto: i cambi successivi usano
  il ramo backend HLS (stessa sessione). La pipeline HLS ha
  latenza da segmenti (6 s): dopo il cambio il live non è più a
  ~1-2 s dal bordo ma segue la sessione HLS nata al cambio.
  Riaprendo il canale si torna al percorso MPEG-TS a bassa latenza.
- Anche dopo il fallback live_transcode (AC3/HEVC) la lista è
  quella della sorgente e il cambio funziona: la pipeline HLS
  riparte dalla sorgente grezza, non dall'output transcodificato.
- Safari nativo **non verificabile in VM** (niente Safari): il ramo
  `video.audioTracks` è coperto dai test unit
  (`mapNativeAudioTracks`, lista assente → vuota) e dal refresh su
  `loadedmetadata`/`canplay`/eventi `change`/`addtrack`, ma non da
  prova live. In Chromium `video.audioTracks` non esiste e non si
  offre niente (verificato: nessun percorso HTML5 offre tracce
  finte).
- Lo streaming .ts di mpegts.js non compare negli eventi Network
  della pagina (passa dal service worker): la prova del percorso
  MPEG-TS è la fetch media_info (esiste solo nel ramo mpegts per
  URL .ts) + video MSE con `currentSrc` blob:.
- Il test `live.ts` è H.264 yuv420p + 2 AAC: con yuv444p (default
  di `testsrc`) il browser MSE rifiuterebbe il video; i file di
  prova vanno generati con `-pix_fmt yuv420p`.

## Blocco 6 — Torna alla diretta + zapping

**Obiettivo:** dopo una pausa su un live, tornare al live edge con
un pulsante; cambiare canale dal player senza chiudere (zapping).

**File modificati:**
- `apps/frontend/src/services/liveEdge.ts` (nuovo) + `liveEdge.test.ts`
  (13 test): logica pura del ritardo dalla diretta. Bordo live = prima
  posizione valida tra `hls.liveSyncPosition`, fine `seekable`, fine
  `buffered` (quest'ultima per live TS/MSE, dove il buffer continua a
  riempirsi anche in pausa). Soglia **10 s** (esclusiva): sotto i 10 s
  il ritardo è normale latenza di buffer, sopra è "dietro la diretta"
  e il pulsante va mostrato. Il salto atterra 1 s prima del bordo
  (margine di sicurezza, per non restare incollati all'ultimo
  frammento).
- `apps/frontend/src/services/liveZap.ts` (nuovo) + `liveZap.test.ts`
  (12 test): logica pura dello zapping. Lista = categoria del canale
  in riproduzione nel catalogo live completo, altrimenti tutto il
  catalogo; `null` se il canale non è nel catalogo (niente zapping,
  mai inventare una lista). Scorrimento **circolare con wrap-around**
  (come CH+/CH- di un telecomando): dopo l'ultimo si torna al primo.
  Con meno di 2 canali, prev/next restituiscono null.
- `apps/frontend/src/components/player/usePlayerCore.ts` (+80/−7):
  stato `liveBehindSeconds` (aggiornato solo quando il valore
  arrotondato cambia, per non ri-renderizzare a ogni timeupdate),
  lettura bordo da video/hls, aggiornamento in `timeupdate`,
  `progress` e tick watchdog ogni 5 s (quest'ultimo copre la pausa,
  quando timeupdate non scatta), reset a ogni caricamento, nuova
  `seekToLiveEdge()` (salta al bordo −1 s e riprende la riproduzione;
  non usa `seekTo`, che per i live non fa niente perché `duration`
  è 0/NaN; se il bordo non è misurabile non fa niente). La logica
  di riproduzione (engine, fallback, watchdog, sottotitoli, tracce)
  non è toccata.
- `apps/frontend/src/components/UniversalVideoPlayer.tsx` (+84/−7):
  props `onZapPrev`/`onZapNext`/`canZap`; pulsanti prev/next (icone
  chevron) ai lati di play/pausa, solo per i live con lista nota; il
  badge DIRETTA diventa un pulsante rosso pieno "Torna alla diretta"
  solo quando il ritardo supera i 10 s, altrimenti resta il badge
  statico di prima; scorciatoie `Pag ↑`/`Pag ↓` (canale
  successivo/precedente) e `D` (torna alla diretta, solo se dietro).
- `apps/frontend/src/components/player/KeyboardShortcutsModal.tsx`:
  due righe aggiunte alla guida scorciatoie.
- `apps/frontend/App.tsx`: `zapList` (useMemo su `liveChannels` +
  categoria del canale in riproduzione) e `handleZapChannel`, che
  passa dal percorso normale `handlePressItem(target, 'live')` —
  quindi con la guardia `streamSession` del Blocco 1, niente race.

**Test (Vitest):** 25 nuovi test (`liveEdge.test.ts` 13:
priorità sorgenti bordo, null/NaN/Infinity, ritardo clampato a 0,
soglia 10 s esclusiva, target bordo −1 s; `liveZap.test.ts` 12:
id canale, lista per categoria / tutto il catalogo / null,
prev/next con wrap, lista di 1 elemento → null). Totale: **171/171**
(146 + 25), `npx tsc --noEmit` pulito, Expo Web export OK.

**Verifica headless (Chromium via CDP, driver `cdp-test.mjs`,
4 live TS di 180 s generati in locale — 3 in categoria "Test Sport"
+ 1 solo in "News" — serviti come flussi senza fine con
`ffmpeg -re -stream_loop -1`, playlist M3U di prova, backend reale
in `/tmp` con patch solo-loopback alla guardia SSRF + `ALLOWED_ORIGINS`
esteso — backend del repo intatto): risultati in
`risultati-fixed.json` — **40/40 asserzioni PASS, 0 errori console,
0 richieste fallite:**
- Diretta: pausa a 1,05 s → bordo avanzato a 11,83 s (ritardo 10,8 s)
  → pulsante "Diretta" visibile; click → ripresa a 15,00 s con
  ritardo 1,0 s, in riproduzione; pulsante di nuovo nascosto.
- Zapping: next Uno→Due→Tre, wrap Tre→Uno, prev Uno→Tre, scorciatoia
  Pag ↓ → Due; ogni cambio con cleanup corretto (nuovo blob,
  currentTime che avanza, nessun errore terminale).
- Categoria con 1 solo canale (TG Solo, News): pulsanti zapping
  nascosti; riproduzione OK.
- Canale aperto da ricerca ("Canale Due"): zapping presente, next →
  Canale Tre.
- Confronto A/B (`git stash -u`, export vecchio, driver modo `old`,
  `git stash pop`, albero integro, export ricostruito, run fixed di
  nuovo 40/40): col vecchio codice i pulsanti Diretta e zapping sono
  **assenti** — i controlli vengono dal nuovo codice.

**Limiti noti e osservazioni:**
- Il percorso HLS live (`hls.liveSyncPosition` / fine `seekable`)
  è coperto dai test unit e dalla stessa `seekToLiveEdge`, ma la
  verifica headless è sul percorso live TS (mpegts, fine `buffered`):
  in VM non c'è un live HLS con sorgente infinita facile da
  generare come i .ts in loop.
- Per i live TS il bordo è la fine del buffer MSE: con
  `autoCleanupSourceBuffer` (max 60 s indietro) il ritardo massimo
  misurabile è ~60 s; oltre, il pulsante resta comunque visibile
  (ritardo > 10 s) e il salto atterra al bordo corrente.
- Il click sul centro del titolo di una card risultato di ricerca è
  fragile nel driver (il titolo sta a 7 px dal bordo inferiore della
  card): il driver clicca il centro della card, che apre il player
  anche con click CDP reali. La card funziona con click reali
  (verificato in sonda dedicata); non è un difetto del prodotto.
- Con file finiti (non in loop) il bordo live coincide con la fine
  del file: "Torna alla diretta" atterrerebbe alla fine e il video
  finirebbe. Per questo i media di prova sono serviti in loop senza
  fine, come un live vero.

## Blocco 7 — Suite test player

**Data:** 2026-12-09. **Stato:** implementato e verificato, non committato.

**Obiettivo:** consolidare la suite test del player. Finora la logica del
player era verificata solo via prove headless manuali; i Blocchi 1-6
avevano già estratto e testato logica pura in servizi dedicati
(streamSession 9 test, subtitleTracks 10, stallWatchdog 11,
audioTracks 12, liveEdge 13, liveZap 12). Questo blocco estrae solo la
logica pura rimasta, a basso rischio, senza rifattorizzare il hook per
il gusto di farlo: la logica che dipende da stato React, timer, DOM o
istanze HLS/mpegts resta in `usePlayerCore` e viene coperta dalle
prove headless.

**Logica estratta (nuovi servizi, tutti puri e testati):**

- `apps/frontend/src/services/playerEngine.ts` (+ test 30):
  scelta del motore in base a URL/estensione/supporto librerie
  (`resolvePlayerEngine`: HLS → MPEG-TS → HTML5, con le stesse
  regole del hook: `.m3u8` senza Hls.js cade in HTML5 nativo, `.ts`
  senza mpegts cade in HTML5; `.m3u8` con estensione `ts`: vince
  HLS); rilevazione live (`isLiveStream`, stessa regola del hook);
  mappature HLS → UI (`mapHlsQualityLevels`, `mapHlsAudioTracks`).
- `apps/frontend/src/services/playerFallback.ts` (+ test 53):
  costruzione URL di fallback (`withQueryParam` — spostato dal hook
  invariato — `hasH264Forced`, `addH264Fallback`, `toTsUrl`,
  `toM3u8Url`, `isBackendHlsMasterUrl`,
  `isBackendHlsMediaPlaylistUrl`, `extractHlsMediaPlaylistUrl`);
  decisione transcode audio (`needsAudioTranscode`: AC-3/E-AC-3/
  Dolby); etichette errori HTML5 (`html5ErrorLabel`);
  classificazione errori in azioni (`classifyHlsError` — manifest
  reload / startLoad / media recovery / ripiego `.ts` live / ripiego
  `h264=1` VOD / terminale con o senza destroy; `classifyMpegtsError`
  — transcode / ripiego `.m3u8` / terminale; `classifyHtml5Error` —
  ripiego `.m3u8` live / pipeline HLS / `h264=1` / terminale;
  `decideFallbackRecovery` — stessa catena per il watchdog).
- `apps/frontend/src/services/PlayerDiagnosticsService.test.ts`
  (+ test 8): sanitizzazione messaggi diagnostici (URL rimossi,
  credenziali in query redactate — solo con `?`/`&` davanti alla
  chiave — resto invariato) e formattazione diagnostica. Il servizio
  non aveva test.

**Modifiche a `usePlayerCore.ts` (solo cablaggio, comportamento
invariato):** `isLive` via `isLiveStream`; scelta motore via
`resolvePlayerEngine`; mappature qualità/audio HLS via
`mapHlsQualityLevels`/`mapHlsAudioTracks`; mappatura audio da
media_info via `mapMediaInfoAudioTracks` (già testata nel Blocco 5,
prima era duplicata inline); gestori ERROR HLS/mpegts/HTML5 e
`attemptFallbackRecovery` via le funzioni di classificazione (il hook
esegue solo gli effetti: reload, recovery, destroy, fallback
programmato, errore terminale); estrazione media playlist via
`extractHlsMediaPlaylistUrl` nei due rami di `handleSelectAudioTrack`;
rilevazione AC3 via `needsAudioTranscode`; etichette HTML5 via
`html5ErrorLabel`. `withQueryParam` locale rimosso (ora importato).
Nessun messaggio di errore, soglia o timeout cambiato: le stringhe
sono le stesse, verificate dai test sulle funzioni pure.

**Consolidamento (verifica copertura esistente):** zapping rapido
coperto da `streamSession` (guardia) + `liveZap` (prev/next) + prove
headless Blocco 1/6; cambio traccia coperto da `audioTracks`
(mappature) + prove headless Blocco 5. I percorsi prima verificati
solo headless e ora coperti in unit sono le catene di errore/fallback
(HLS, mpegts, HTML5, watchdog) e la scelta del motore. Nessun test
finto: quello che non è testabile in unit resta headless (vedi sotto).

**Test (Vitest):** 91 nuovi test (playerEngine 28, playerFallback 53,
PlayerDiagnosticsService 10). Totale: **262/262** (171 + 91),
`npx tsc --noEmit` pulito, Expo Web export OK.

**Verifica headless di regressione (Chromium via CDP, driver
`cdp-test.mjs` in `/tmp/fase3-b7/`, live TS + VOD generati in locale,
playlist M3U di prova, backend reale in `/tmp` con patch
solo-loopback alla guardia SSRF + `ALLOWED_ORIGINS` esteso — backend
del repo intatto): risultati in `risultati-fixed.json` — **39/39
asserzioni PASS, 0 errori console, richieste fallite solo sui flussi
rotti attesi:** login M3U; live in riproduzione (currentTime che
avanza); zapping a canale successivo; zapping rapido (5 cambi in
<2 s, ultimo canale in riproduzione, nessun errore terminale); VOD
H.264 in riproduzione via pipeline HLS (copy) e fino alla fine
(`ended`); canale live `.ts` 404 → errore terminale corretto ("Il
canale usa un formato che il browser non riesce a riprodurre nemmeno
con la transcodifica"); VOD 404 → stallo senza crash ("Connessione
allo stream...", nessun errore terminale entro 30 s — comportamento
noto pre-esistente, vedi sotto). Nessuna regressione rispetto al
comportamento pre-estrazione: le estrazioni non hanno cambiato
motore, fallback né messaggi.

**Note di verifica (driver, non prodotto):** la prima stesura del
driver si aspettava un errore terminale rapido per il VOD 404, ma
quello è un comportamento noto del Blocco 4 (master 200 + segmenti
503 → stallo, errore terminale solo dopo minuti di retry HLS):
confronto A/B con il vecchio codice (`git stash`, `probe-morto.mjs`,
75 s) conferma lo stesso comportamento identico prima e dopo il
Blocco 7 — nessuna regressione. Dopo la fine di un VOD resta aperta
la schermata dettagli sopra i tab (comportamento pre-esistente
dell'app, non toccato da questo blocco): il driver la chiude con la
freccia "Torna indietro" prima di cambiare tab.

**Cosa resta coperto solo da headless (con il motivo):**
- Istanziazione dei motori (Hls.js, mpegts.js) e cablaggio eventi:
  dipendono da istanze di librerie e dal DOM, non estraibili come
  funzioni pure senza riscrivere il hook.
- Percorso HLS nativo Safari (`video.audioTracks`, fullscreen
  webkit): niente Safari in VM, coperto da test unit sulle mappature
  e da prove headless solo su Chromium (dove l'API non esiste).
- Interazioni DOM (modali, controlli, scorciatoie): stato React e
  eventi, non logica pura.
- Stabilità sessioni lunghe e dropped frames: oggetto del Blocco 8.

## Blocco 8 — Stabilità sessioni lunghe + dropped frames

**Obiettivo:** rendere quantificabile la fluidità del player e misurare
la stabilità in sessioni lunghe. Finora `video.getVideoPlaybackQuality()`
non era usato in nessun punto del frontend: la diagnostica non riportava
frame persi/totali, quindi un calo di fluidità non era misurabile, e non
esisteva nessun test di sessione lunga.

**Modifiche (solo misurazione e reporting — nessuna modifica al
comportamento di riproduzione):**
- `apps/frontend/src/services/playbackQuality.ts` (nuovo) + `playbackQuality.test.ts` (nuovo, 11 test): logica pura. `computeDroppedRatio` (null se totale 0, mai NaN, clamp 0..1); `accumulatePlaybackQualityStats` (somma i delta tra campioni consecutivi dei contatori cumulativi dell'API; se i contatori ripartono da zero — elemento video sostituito — l'aggregato riparte dal nuovo campione); formattatori per modale e report.
- `apps/frontend/src/services/PlayerDiagnosticsService.ts`: nuovo campo `playbackQuality` in `PlayerDiagnostics` (stato iniziale non supportato); `formatPlayerDiagnostics` riporta "Frame video persi: persi / totali (percentuale)" oppure "non disponibile (API non supportata)".
- `apps/frontend/src/components/player/usePlayerCore.ts`: campionamento ogni 10 s (`PLAYBACK_QUALITY_SAMPLE_INTERVAL_MS`), solo durante la riproduzione (non in pausa, non a fine riproduzione, non prima del primo `playing`). I campioni vivono in un ref (`playbackQualityRef`): niente `setState` e niente ri-render del player a ogni campione. Il ref si azzera a ogni nuovo caricamento. `syncPlaybackQualityDiagnostics()` sincronizza il ref nella diagnostica; l'intervallo vive e muore con quello del watchdog (cambio canale / chiusura / unmount). Se l'API non esiste (browser vecchi, Safari nativo) non succede niente: i campi restano non supportati.
- `apps/frontend/src/components/UniversalVideoPlayer.tsx`: il pulsante diagnostica chiama `syncPlaybackQualityDiagnostics()` prima di aprire la modale, così i valori mostrati sono quelli correnti.
- `apps/frontend/src/components/player/PlayerDiagnosticsModal.tsx`: due nuove metriche — "Frame persi" (persi / totali) e "Rapporto frame persi" (percentuale); "—" quando l'API non è supportata.

**Test:** 12 nuovi (11 in `playbackQuality.test.ts`, 1 in `PlayerDiagnosticsService.test.ts` per il nuovo campo e la riga nel report). Totale atteso 274/274 (da confermare a fine blocco).

**Bug trovato in verifica e corretto qui (importante):** il primo
smoke test mostrava in modale "Frame persi: —" dopo 2 minuti di
riproduzione, mentre la lettura diretta di `getVideoPlaybackQuality()`
dava 0/1504. Causa: l'intervallo di campionamento viveva nell'effect
dei listener video, le cui dipendenze includono `saveProgress`, che
cambia identità a ogni `timeupdate` (dipende da `currentTime`): durante
la riproduzione normale l'effect veniva ricreato ~4 volte al secondo e
l'intervallo da 10 s non scattava mai (stessa sorte per l'intervallo
watchdog da 5 s, che però funziona lo stesso per il suo scopo: in
stallo `currentTime` è fermo, l'effect smette di ricrearsi e il tick
parte). Correzione: il campionamento vive ora in un effect separato
con dipendenze vuote — il callback legge solo ref stabili, parte al
mount e si ferma all'unmount. Prova dopo la correzione (sonda headless,
live 40 s): modale "Frame persi: 0 / 887, Rapporto: 0.00%" contro
lettura diretta 0/1012 (il campione in modale è quello da 10 s prima,
coerente). Il watchdog NON è stato spostato: il suo scopo (stallo a
`currentTime` fermo) è già coperto; resta il limite noto che in
quasi-stallo (avanzamento minimo ma non nullo) il tick potrebbe
ritardare — da valutare in un blocco dedicato se Giuseppe lo chiede.

**Misure sessione lunga (verifica reale, Chromium headless, sorgenti
generate in locale, driver `cdp-long-session.mjs` in
`~/workspace/fase3-b8/`, risultati in
`risultati-sessione-lunga.json`, backend reale in locale con patch
solo-loopback): sessione 14:18–15:13 CET (55 min), 0 errori console,
0 richieste fallite.**

- **Live TS 30 min (30 campioni, 1/min):** `currentTime` 0,25 → 1741 s
  senza mai fermarsi; heap JS 10,8 → 12,7 MB (min 9,9, max 14,2 —
  oscillazione, nessun trend di crescita); frame persi **1 / 43.496
  (0,0023%)**, 0 corrotti; CPU media 16,8% (16,0–17,4, stabile);
  0 stalli, 0 retry, 0 errori terminali, video mai sparito. Modale a
  fine fase: "Frame persi: 1 / 44.863, Rapporto: 0.00%" (il totale in
  modale è più alto perché il campionamento dell'app ogni 10 s ha
  catturato più frame dell'ultimo campione del driver — coerente).
- **VOD lungo 25 min (25 campioni, film H.264 1500 s via pipeline HLS
  in copy):** `currentTime` 0,19 → 1443,37 s di 1499,8 s all'ultimo
  campione; heap JS 11,7 → 13,7 MB (min 11,0, max 17,8 — oscillazione,
  nessun trend); frame persi **5 / 36.038 (0,0139%)**, 0 corrotti; CPU
  media 17,0% (15,9–21,2); 0 stalli, 0 retry, 0 errori terminali.
  Modale a fine fase: "Frame persi: 5 / 37.379, Rapporto: 0.01%".
  L'asserzione driver "VOD arrivato alla fine" risulta FAIL solo per
  la granularità di campionamento: l'ultimo campione è a 1443 s e il
  film è arrivato a 24:59 / 24:59 durante la lettura della modale
  (screenshot `modal-vod.png`: timeline a fine corsa) — il film è
  stato riprodotto per intero, senza errori. "Stato: In pausa" in
  modale è l'evento `pause` che accompagna `ended` (`onEnded` non
  aggiorna lo stato diagnostico): corretto, non un'anomalia.
- **Anomalie: nessuna.** Nessuna crescita anomala di memoria, nessun
  rapporto di frame persi alto, nessuno stallo. I 6 frame persi totali
  su ~80.000 (0,008%) sono rumore di decodifica software in headless.
- **Nota cosmetica:** nella modale diagnostica le due nuove righe
  ("Frame persi", "Rapporto frame persi") stanno in fondo e richiedono
  lo scroll per essere viste (la modale è scrollabile, i valori sono
  raggiungibili e il report copiabile li include).

## Blocco 9 — Verifica live serie end-to-end

**Obiettivo:** verificare la riproduzione di un episodio di serie
end-to-end, mai verificata prima (il catalogo serie sì, ma non:
episodio completo → auto-next → episodio successivo → resume dopo
chiusura). Blocco di VERIFICA, non di feature: nessuna modifica al
codice di prodotto, salvo bug reali trovati (nessuno).

**Serie di prova (generata in locale, `~/workspace/fase3-b9/` — non nel
repo):** 1 stagione, 3 episodi da 90 s ciascuno (H.264 640×360 yuv420p
+ AAC, GOP 2 s, `-movflags +faststart`), colori e toni distinti
(rosso scuro 440 Hz, verde scuro 660 Hz, blu scuro 880 Hz) con titolo
bruciato nel video ("Serie Test S01E01/02/03"), copertina 300×450.
Servita da un provider Xtream fittizio in locale (`xtream-server.cjs`,
127.0.0.1:18899, credenziali di prova test/test): login, categorie,
`get_series` (1 serie, id 100), `get_series_info` (1 stagione, episodi
1001 "Pilota" / 1002 "Il secondo" / 1003 "Il terzo", durata 90 s),
media `/series/test/test/<id>.mp4` con supporto Range, più
`/playlist-serie.m3u` per la verifica secondaria M3U. Frontend: export
web servito in locale (127.0.0.1:8899); backend reale in locale (:8080,
con la patch solo-loopback usata anche nel Blocco 8).

**Verifica:** driver CDP `cdp-test.mjs` (Chromium headless Playwright),
run finale 2026-12-09 ~16:52–17:00 CET: **45/45 asserzioni PASS,
0 errori console, 0 richieste fallite** (`risultati.json`,
`screenshot` in `~/workspace/fase3-b9/`). Checklist:

- Login Xtream (proxy ON) e catalogo Serie: card "Serie Test"
  visibile; dettaglio con sezione "Episodi" e i 3 episodi elencati. ✅
- S01E01 fino alla fine: countdown "Prossimo episodio tra …" visibile
  negli ultimi 10 s; passaggio automatico a S01E02 senza intervento
  (video a 0,34 s, durata 90, in riproduzione). ✅
- S01E02 fino alla fine: countdown visibile; passaggio automatico a
  S01E03 (video a 0,08 s, durata 90, in riproduzione). ✅
- Resume E03: chiuso a ~20 s, cronologia `id 1003, Il terzo, 20 s /
  90 s, 22%`; riaperto dal dettaglio → prompt "Vuoi riprendere la
  visione? / Hai lasciato questo contenuto a 0:20" → "Riprendi"
  riparte da ~23 s (20 s + avanzamento durante la lettura); riaperto
  di nuovo → "Dall'inizio" riparte da ~0 s (3,39 s alla lettura). ✅
- Cronologia / "Continua a guardare": Home mostra "Serie Test • S1:E3,
  Il terzo, 22%" (e S1:E2 95%); click sulla card apre il player e
  riprende dal punto salvato (~22,9 s) senza prompt (percorso da
  cronologia: seek diretto, corretto). ✅
- Cambio episodio manuale: da E03 alla lista episodi → E01 riparte
  dall'inizio, nessun prompt (la voce E01 era stata rimossa dalla
  cronologia perché l'episodio era stato visto al ≥96% — comportamento
  atteso, vedi sotto); E01 guardato fino a ~17 s e chiuso. ✅
- Posizioni distinte per episodio (bug classico): cronologia finale
  `E01 id 1001, 17 s / 90 s, 18%`, `E03 id 1003, 22 s / 90 s, 25%`,
  `E02 id 1002, 81 s / 84 s, 95%` — E01 non ha sovrascritto E03;
  riaprendo E01 il prompt indica "0:17" (non "0:2x" di E03). La
  chiave è l'id episodio (`String(stream.streamId)`), come da design. ✅
- Annulla auto-next: run separato, countdown per E01 → click "Annulla"
  → overlay sparito; E01 finisce (88,2 s, `ended`) e dopo 3 s resta su
  E01, nessun passaggio a E02. ✅
- M3U (limite noto, confermato): login con la playlist di prova
  (proxy OFF) → i 3 episodi appaiono come **3 card serie separate**
  (il parser M3U tratta ogni voce S01E0x come serie a sé; `getSeriesInfo`
  M3U incapsula il singolo elemento come serie da 1 episodio) →
  dettaglio "Episodi" con 1 episodio → riproduzione, chiusura a ~18 s,
  cronologia `id m3u_s_1, 18 s / 90 s, 20%` → prompt resume e
  "Riprendi" da ~19,7 s → episodio fino alla fine: **nessun countdown
  e nessun passaggio automatico**. Auto-next M3U non funziona per
  design, non è una regressione: raggruppare gli episodi M3U per nome
  serie sarebbe una feature nuova con rischi euristici — decisione per
  Giuseppe, non inventata in questo blocco. ✅ (verifica del limite)

**Bug trovati nel codice di prodotto: nessuno.** Nessuna modifica a
`apps/frontend`, nessun test Vitest aggiunto (il blocco è verifica
live, non logica pura nuova). Totale test invariato 274/274 (da
confermare a fine blocco), `tsc` pulito, export web OK.

**Osservazioni (comportamenti verificati, non bug):**
- `saveProgress` (`usePlayerCore.ts`) salva solo se `currentTime > 10`
  e con throttle 5 s; a ≥96% rimuove la voce dalla cronologia. Spiega
  tre misure osservate: dopo "Dall'inizio" e chiusura a ~3,4 s la voce
  E03 resta a 20 s (posizione <10 s non salvata — corretto: non
  sovrascrive un buon punto di ripresa con 3 s); la voce E01 sparisce
  dopo la visione completa; la durata salvata per E02 è 84 s anziché
  90 (la `duration` letta dall'elemento video durante HLS fluttua —
  non influisce su prompt e ripresa).
- Il prompt di ripresa richiede `currentTime > 15` e
  `< duration - 30`: con episodi di 45 s la finestra è vuota (il
  prompt non può mai apparire). Per questo gli episodi di prova sono
  stati allungati da 45 s a 90 s (finestra 15–60 s). Non è un bug: le
  soglie sono pensate per contenuti di durata normale.
- In Home la card "Continua a guardare" mostra anche S1:E2 al 95%:
  l'episodio è rimasto in cronologia perché l'ultimo salvataggio
  (81 s / 84 s) è sotto il 96% — coerente con la rimozione solo a
  episodio quasi completato.

**Problemi solo di ambiente di test (risolti durante il blocco, nessun
impatto sul prodotto):**
- Run 1–2: driver — riga episodio sotto il fold nello ScrollView del
  dettaglio (serve scroll prima del click) e click ambiguo tra
  categoria sidebar e card griglia (ora click sul match di area
  maggiore). Run 3: episodi 45 s troppo corti per la finestra del
  prompt (vedi sopra) + cache HLS del backend con sessione vecchia
  (durata 45). Run 4: il provider Xtream fittizio era morto senza
  lasciare errori nel log (probabile cleanup del gruppo di processi
  della shell); riavviato detached con `setsid nohup`. La prima probe
  del backend dopo il riavvio era avvenuta a provider giù e il
  fallimento (durata fallback 7200 s) era rimasto in cache per URL per
  tutta la vita del processo backend — backend riavviato a provider su
  e probe verificata: 90,0 s, h264, 1 traccia audio.
- Nota a margine (backend, fuori ambito di questo blocco): un probe
  fallito resta in `stream_info_cache` per URL fino al riavvio del
  backend; in produzione un'interruzione transitoria del provider
  lascerebbe durate di fallback (7200 s) finché il backend non
  riparte. Da valutare come intervento Fase 1 se Giuseppe lo chiede.

**Limiti:** serie generata in locale (contenuto sintetico, 90 s a
episodio, 1 stagione); test con una serie reale del provider
(multi-stagione, episodi lunghi, sottotitoli/tracce multiple) resta da
fare con la playlist di Giuseppe quando vuole. Auto-next M3U assente
per design (vedi sopra). Safari nativo non verificabile in VM.

## Chiusura della Fase 3

**Blocco 10 — verifica finale e chiusura documentale (2026-12-09,
main 68a43ea).** Nessuna modifica al codice di prodotto: solo questo
registro. Le verifiche sotto sono state **rifatte in questo blocco**,
non copiate dai risultati dei blocchi precedenti.

### Verifica finale (rifatta il 2026-12-09)

| Verifica | Esito |
|---|---|
| Test frontend (`npm test`) | **274/274 verdi, 18 file** |
| Test backend (`python3 -m unittest discover -s services/backend/tests`) | **58/58 verdi** (backend non toccato in Fase 3) |
| TypeScript (`npx tsc --noEmit`) | Pulito (exit 0) |
| Expo Web export (`npx expo export --platform web`) | OK (`dist/` esportata) |
| `git log` su main | 9 commit Fase 3 (34fbb94 Blocco 1 → 68a43ea Blocco 9), albero pulito, allineato al remoto |
| Fumo headless finale | **20/20 asserzioni PASS** (vedi sotto) |

**Fumo headless finale** — driver CDP `cdp-smoke.mjs` (Chromium
headless), infrastruttura in `~/workspace/fase3-b10/` (non nel repo):
playlist M3U di prova con 1 live + 2 VOD (media del Blocco 8,
`~/workspace/fase3-b8/media/`), backend reale di test (:8080, copia di
`server.py` con patch solo-loopback), export web servito in locale
(:8898). Run 2026-12-09 ~17:25 CET, **20/20 asserzioni PASS, 0 errori
console, 0 richieste fallite** (`risultati-fumo.json`, screenshot in
`~/workspace/fase3-b10/`):

- Login M3U con la playlist di prova; tab Live con "Canale Uno"
  visibile; live in riproduzione (`currentTime` 0,24 → 3,24). ✅
- Torna alla diretta: pausa, attesa 12 s → pulsante "Torna alla
  diretta" visibile; click → ripresa al live edge (`currentTime`
  15,18 → 17,14, in avanzamento). ✅
- Zapping nascosto con 1 solo canale live (lista <2, corretto). ✅
- Diagnostica: modale aperta, metrica "Frame persi" presente
  (motore MPEG-TS, "In riproduzione", avvio 0,78 s, stalli 0, retry 0). ✅
- VOD: dettaglio "Film Test" → "Riproduci" → in riproduzione
  (`currentTime` 0,34 → 3,34, durata 30 s); nessun errore di
  riproduzione mostrato. ✅

Nota sul driver (non difetto del prodotto): nel primo run il click
sulla card VOD apriva il dettaglio invece del player — per i VOD la
card apre il dettaglio con il pulsante "Riproduci" (comportamento
atteso), il driver è stato corretto con il click aggiuntivo e il
secondo run è 20/20.

### Tabella finale attività → stato

| Attività | Stato finale | Evidenza |
|---|---|---|
| Live TV | ✅ Completa | Riproduzione live verificata (Blocchi 1, 5, 6, 8, 9, fumo finale); zapping e diretta (Blocco 6) |
| VOD | ✅ Completa | Copy H.264 senza ritrascodifica (Blocco 2); riproduzione fino alla fine (Blocchi 2, 7, 9, fumo finale) |
| Serie | ✅ Completa | Episodio end-to-end, auto-next, resume, posizioni distinte (Blocco 9, 45/45) |
| Riproduzione HLS | ✅ Completa | HLS.js + backend HLS copy/transcode (Fase 1 Blocco 5, Fase 3 Blocco 2) |
| Buffering | ✅ Completa | Indicatore + watchdog stallo (Blocco 4) + dropped frames in diagnostica (Blocco 8) |
| Cambio canale | ✅ Completa | Race risolta con guardia streamSession (Blocco 1, A/B 8/11 → 21/21) |
| Gestione errori | ✅ Completa | Catene di fallback in unit (Blocco 7) + retry automatico (Blocco 4) + messaggi in italiano |
| Audio | ✅ Completa | Volume, mute, slider, banner autoplay mutato (pre-esistente, invariato) |
| Tracce audio multiple | ✅ Completa (Web) | HLS, backend HLS, live TS e Safari nativo (Blocco 5; Safari solo unit, non verificabile in VM) |
| Sottotitoli | ✅ Completa (Web) | Rendition HLS, niente selezioni fantasma (Blocco 3; live TS e Safari nativo senza sottotitoli, non finti) |
| Controlli player | ✅ Completa | Play/pausa, seek, ±10 s, volume, velocità, fullscreen, PiP, fit, qualità, tracce, scorciatoie, diagnostica, mini-player, auto-next, diretta, zapping |
| Cleanup | ✅ Completa | destroyEngines + timeout cancellabili + guardia streamSession (Blocchi 1, 4); sessioni HLS backend con scadenza 600 s |
| Concorrenza | ✅ Completa | Una sola istanza player; race cambio canale risolta (Blocco 1) |
| Stabilità sessioni lunghe | ✅ Completa | Sessione reale 55 min: memoria senza trend, 0 stalli/retry/errori (Blocco 8) |
| Prestazioni | ✅ Completa | Copy H.264 (Blocco 2: avvio ~3× più veloce); dropped frames misurati (Blocco 8: 6 persi su ~80.000, 0,008%) |

### Criterio di completamento della roadmap

Criterio Fase 3: *riproduzione verificata, gestione degli errori
testata, stabilità documentata.*

- **Riproduzione verificata** con sorgenti lecite e controllabili
  (generate in locale, nessuna credenziale reale): live TS e HLS,
  VOD H.264 (copy) e HEVC (transcode), serie S01E01–E03, sottotitoli
  IT/EN reali, tracce audio ITA/ENG reali (440 Hz → 880 Hz).
  Verifiche live: Blocchi 1–6 e 8–9 + fumo finale 20/20. ✅
- **Gestione degli errori testata**: catene di fallback HLS/mpegts/
  HTML5 coperte in unit (Blocco 7, 53 test `playerFallback`);
  watchdog stallo + 1 retry automatico verificati headless (Blocco 4,
  16/16); errore manifest fatale corretto (Blocco 4); errori
  terminali con messaggio in italiano e "Riprova" manuale. ✅
- **Stabilità documentata**: sessione lunga reale 55 min (Blocco 8:
  live 30 min 1 frame perso su 43.496, VOD 25 min 5 su 36.038,
  memoria 10,8 → 12,7 MB live e 11,7 → 13,7 MB VOD senza trend,
  0 stalli/retry/errori); dropped frames in diagnostica. ✅

**Conteggio finale test:** frontend **274/274** (18 file, da 95 a
inizio Fase 3: +179 test, di cui 91 del Blocco 7); backend **58/58**
(invariato, non toccato in Fase 3). TypeScript pulito, export web OK.

**La Fase 3 è COMPLETA.**

### Limiti noti rimasti

- Dopo un cambio traccia audio i sottotitoli non sono più offerti
  finché non si riapre il contenuto (il reload usa la media playlist
  senza rendition) — Blocco 3. Non una selezione fantasma: la modale
  mostra "Sottotitoli (0)".
- Dopo il cambio traccia su un live TS il canale resta sulla pipeline
  HLS finché non viene riaperto (latenza ~6 s invece di ~1-2 s) —
  Blocco 5.
- Safari nativo non verificabile in VM: i rami `video.audioTracks` e
  `video.textTracks` sono coperti solo da test unit — Blocchi 3 e 5.
- Live TS e Safari nativo restano senza sottotitoli (non finti in UI)
  — Blocco 3.
- Auto-next M3U assente per design: ogni episodio M3U è una serie a
  sé; raggrupparli per nome sarebbe una feature nuova, decisione per
  Giuseppe — Blocco 9.
- Watchdog in quasi-stallo: se il flusso avanza pochissimo ma non è
  fermo, il tick di controllo può ritardare (l'effect dei listener
  video si ricrea a ogni `timeupdate`) — Blocco 8. Da valutare in un
  blocco dedicato se Giuseppe lo chiede.
- Un probe backend fallito resta in cache per URL fino al riavvio del
  backend (durata di fallback 7200 s) — Blocco 9, intervento Fase 1
  se Giuseppe lo chiede.
- In modalità copy i segmenti cadono solo sui keyframe della sorgente:
  con GOP molto lunghi la durata reale non corrisponde ai 6 s
  dichiarati (limite noto del Blocco 5 Fase 1).
- Un avvio più lento di 15 s con zero avanzamento viene trattato dal
  watchdog come stallo: su reti molto lente il fallback potrebbe
  forzare una transcodifica `h264=1` su un VOD che stava solo
  partendo piano — Blocco 4.
- Dopo che l'errore terminale è mostrato, la modale diagnostica non è
  più raggiungibile (l'overlay errore copre i controlli) — Blocco 4.
- Note cosmetiche pre-esistenti (non toccate): le righe "Frame persi"
  in modale diagnostica stanno in fondo e richiedono lo scroll; nella
  modale EPG la X si sovrappone al pulsante "Guarda Ora"; in Home un
  errore di caricamento cataloghi resta invisibile.

### Fuori dalla Fase 3

- Player nativo iOS/Android (non implementato; `UniversalVideoPlayer`
  usa `<video>`/MSE solo Web).
- Supabase / account Streamix / sync cloud (Fase 4).
- Motore Rust (Fase 5, solo se miglioramento misurabile).
- Collaudo multipiattaforma (Fase 6: Web desktop, iOS, Android, iPad,
  tablet Android — anche su dispositivi fisici).
- Release e deploy (Fase 7; nessun deploy eseguito).
- Decisione password IPTV in chiaro (di Giuseppe, non implementata
  senza di lui).
- Test con la playlist reale di Giuseppe (credenziali reali mai usate
  in Fase 3).
- `.env.example` frontend ancora con `EXPO_PUBLIC_API_URL=
  http://localhost:8080` (da allineare, Fase 7).
