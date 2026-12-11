# Registro di lavoro — Fase 7: ottimizzazione finale e preparazione release

Stato: in corso. Il deploy resta fermo: solo su approvazione esplicita
di Giuseppe. Analisi gap in `~/workspace/fase7/` (solo lettura).

## Blocco 1 — Versionamento reale + changelog (2026-12-11, verificato)

Problema (dall'analisi gap): `/api/version` dichiarava hardcoded
`"IPTV Player V2" v2.7.0` con funzioni inventate; altrove la versione
era `1.0.0` mai cambiata in 40 commit; nessun CHANGELOG, nessun tag.
**Correzione in revisione (parent, 2026-12-11 ~09:50 CET, dopo la
domanda di Giuseppe)**: delle 3 funzioni tolte come "inventate", solo
`device_native_player` lo era davvero (nessun import di expo-av in
`src/`, player solo `<video>` DOM). `floating_mini_player` e
`picture_in_picture` ESISTONO e sono state rimesse: mini-player =
`App.tsx` `isMiniPlayer` + `onToggleMinimize` → riquadro flottante
320x180 in basso a destra; PiP = `togglePictureInPicture` con
`requestPictureInPicture()` del browser, pulsante nel player + tasto
`P` + voce nella modale scorciatoie. L'errore era nel controllo
dell'analisi, non nel codice. `latest_update` e la cache offline
(`offline_app_shell_cache`: `sw.js` mai registrato) restano tolti
perché falsi.

- **Una sola versione, in un solo posto**: `services/backend/VERSION`
  (`1.0.0`). Sta lì — e non in radice — perché il Dockerfile ha come
  contesto `services/backend` (render.yaml `rootDir`): un VERSION in
  radice non verrebbe spedito nell'immagine. Il backend lo legge
  all'avvio (`load_app_version()` in `server.py`, con fallback
  costante `FALLBACK_APP_VERSION` che un test impone uguale al file);
  il Dockerfile ora copia anche `VERSION`. Il frontend dichiara la
  stessa versione in `app.json` (`expo.version`) e `package.json`,
  allineamento imposto da `src/version.test.ts`.
- **`/api/version` corretto**: `{"app": "Streamix", "version":
  "1.0.0", "features": [...]}` con 10 funzioni SOLO se verificate
  nel codice (mobile_ui, desktop_ui, vod_hls_pipeline,
  live_hls_pipeline, continue_watching_carousel,
  audio_subtitle_track_selector, streamix_account_sync,
  pwa_standalone_manifest, floating_mini_player,
  picture_in_picture). Tolti `branch`
  e `latest_update` (inventati). Nuovo campo `commit` (short SHA)
  solo se presente `STREAMIX_COMMIT` o `RENDER_GIT_COMMIT`
  (assente in locale). Verificato live su backend locale: risposta
  corretta, nessuna funzione inventata.
- **Correzione in revisione (parent, 2026-12-11 ~00:55 CET)**:
  `offline_app_shell_cache` era stato tenuto come verificato, ma è
  falso: `public/sw.js` esiste ma NESSUN codice registra mai il
  service worker (grep: zero `serviceWorker` in `src/` e in
  `public/index.html`), quindi la cache offline non si attiva mai.
  Tolto da `APP_FEATURES` e aggiunto a `FORBIDDEN_FEATURES` nel test
  con il motivo. Il manifest invece resta: `manifest.json` esiste
  ed è collegato da `public/index.html:22`. Test backend 65/65 e
  frontend 528/528 rieseguiti dopo la correzione.
- **Altre affermazioni false corrette nello stesso spirito**:
  descrizione del manifest (`native player support` tolto);
  nome cache del service worker `iptv-player-v2-cache-v3` →
  `streamix-cache-v1` (il filtro di pulizia cancella anche le
  vecchie chiavi `iptv-player-v2-cache-*`); banner di avvio
  `[IPTV Player V2]` → `[Streamix 1.0.0]`; mock `api.test.ts`
  allineato a `Streamix`.
- **CHANGELOG.md** nuovo (radice, italiano): storia reale delle
  Fasi 1-6 con date dai commit, sezione "Non rilasciato / da
  decidere", policy semver e fonte unica della versione.
- **Test nuovi**: backend `tests/test_version.py` (7 test: lettura
  file, fallback, app/versione, solo funzioni reali, niente campi
  inventati, commit da env/assente); frontend `src/version.test.ts`
  (1 test: VERSION = app.json = package.json); aggiornato il test
  esistente che si aspettava `2.7.0` (ora legge il file VERSION).
  Due fix del test frontend durante lo sviluppo: percorso VERSION
  (`../../../services/backend/VERSION` da `src/`) e versione in
  `app.json` sotto `expo.version`, non in radice.

**Numeri finali:** test frontend 528/528 (29 file, +1 nuovo),
test backend 65/65 (+7 nuovi), tsc pulito, export web OK, E2E
Playwright completa 39 passed + 4 skipped (spec 07 senza utente
confermato, normale) + 1 flaky (04-live-m3u desktop-chromium:
fallito al primo tentativo, passato al retry e 4/4 alla riesecuzione
dedicata — timing di riproduzione, non legato a questo blocco).

**Non fatto qui (blocchi successivi):** tag git (Blocco 6),
render.yaml/.env (Blocco 2), README/docs di release (Blocco 3),
deploy.
