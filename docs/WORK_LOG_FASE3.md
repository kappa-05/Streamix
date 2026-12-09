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
