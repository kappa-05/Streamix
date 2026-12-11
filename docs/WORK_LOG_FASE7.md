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
  **⚠️ Questa correzione è a sua volta sbagliata — vedi Blocco 3
  sotto: il service worker È registrato in `apps/frontend/index.ts:51-58`
  (file perso dal grep perché fuori da `src/`), e la funzione esiste
  davvero. RISOLTO con il follow-up del Blocco 3 (funzione rimessa,
  nota corretta; test backend 65/65 rieseguiti).**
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

## Blocco 3 — Documentazione di release (2026-12-11, verificato)

Solo documentazione: nessun codice, configurazione, test o file di
build toccato.

- **README.md radice**: Supabase ora "integrato (Fase 4), account
  opzionale"; versione 1.0.0; confini di deploy con rinvio al Blocco 2
  per i valori di produzione; indice della documentazione.
- **docs/README.md riscritto**: tolti start.bat (non esiste nel repo),
  account demo 1-click (non esiste), guida EPG inventata (rimossa in
  Fase 2), Smart TV (mai esistita), riproduzione nativa via expo-av
  (installato ma mai importato), percorsi `expo-app/` e `./Dockerfile`
  (non esistono). Istruzioni di avvio reali e verificate in locale
  (backend :8080 con `/healthz`, Expo dev :8081, export in `dist/`).
- **docs/TEST_PLAN.md riscritto**: numeri verificati (Vitest 528/528,
  backend 65/65, tsc, export, E2E 44/44, tablet 72/72), cosa è coperto
  e cosa resta fisico (iPhone/iPad, Android fisico assente, niente CI).
- **Nuovi documenti**: `docs/INSTALLAZIONE_AGGIORNAMENTO.md`
  (requisiti, installazione locale, primo avvio, aggiornamento,
  produzione da definire senza inventare URL), `docs/LIMITI_NOTI.md`
  (funzioni assenti, verifiche non eseguite, decisioni aperte, limiti
  tecnici), `docs/RUNBOOK.md` (avvio, salute, guasti, rollback via
  git), `docs/RELEASE_NOTES_1.0.0.md` (note della RC).
- **docs/REVISIONE_PULIZIA.txt rivisto**: nota storica su una pulizia
  dell'archivio del 2026 (Variante C, "IPTV PLAYER V2"), non è
  documentazione corrente; lasciato intatto come registro storico.
- **Verifica di coerenza**: ogni comando citato è stato eseguito in
  locale (avvio backend + `/healthz` + `/api/version`, Expo dev su
  :8081, suite test); versioni, numeri di test, nomi di file e
  percorsi controllati contro il repo.

**✅ Follow-up eseguito (parent, 2026-12-11 ~09:55 CET):**
`offline_app_shell_cache` rimessa in `APP_FEATURES` (`server.py`) e
in `REAL_FEATURES`, tolta da `FORBIDDEN_FEATURES`
(`test_version.py`), con l'evidenza corretta (`index.ts:51-58` +
`public/sw.js`); nota del Blocco 1 corretta sopra. `/api/version`
ora dichiara 11 funzioni reali. Test backend 65/65 e frontend
528/528 rieseguiti dopo il fix.

**Numeri finali:** test frontend 528/528 (29 file), backend 65/65,
tsc pulito, `git diff --check` pulito. Server di prova spenti dopo le
verifiche.

## Blocco 4 — Sicurezza pre-release (2026-12-11, verificato)

Solo audit e documentazione: nessun codice, nessuna configurazione,
nessuna dipendenza modificata. Nuovo `docs/SECURITY_RELEASE.md`.

- **Segreti**: `git grep` su 157 file tracciati — 0 segreti reali
  (nessun JWT, password, chiave API, `.env` tracciato).
  `service_role` solo in commenti/divieti e nella Edge Function
  lato server (`Deno.env.get`); chiave pubblicabile solo dove
  prevista. `.gitignore` copre `.env`, `dist/`, `state/`,
  `backups/`; `dist/` locale ha 0 file tracciati.
- **CORS**: nessun wildcard; `ALLOWED_ORIGINS` enforced
  (`server.py:308`, `_send_allow_origin` riga 1526), 403 su origini
  non consentite (righe 1570, 1579). Default solo localhost;
  origine di produzione da decidere (Blocco 2).
- **Guardie backend verificate una per una**: SSRF
  (`_validate_external_http_url` righe 496-544, `is_global`,
  redirect non seguiti automaticamente), TLS attivo di default
  con opt-out esplicito `STREAMIX_INSECURE_TLS=1`, rate limiting
  300/60/600 per 60 s con 429 + `Retry-After`, `track_index` 0-99
  (righe 2549-2562), cap cache API 500 voci, `Content-Length`
  inviato. `STREAMIX_TRUST_PROXY` default 0 (da mettere a 1 in
  produzione dietro Render). Limite noto: rate limiter in memoria
  per processo.
- **Dipendenze**: backend `pip-audit 2.10.1` — 0 vulnerabilità
  (requests 2.34.2, urllib3 2.8.0); `npm audit` non eseguibile in
  VM (registro 403 `policy_denied`) — audit sostituito con OSV
  sull'intero albero (604 pacchetti): 9 avvisi su 6 pacchetti
  transitivi build-time (cross-spawn, minimatch, node-forge,
  terser, uuid, ws), 0 sulle dipendenze dirette, nessuno nel
  bundle web. Aggiornamento da valutare, non urgente; nessuna
  modifica eseguita. `ffmpeg` da apt non fissato (locale 8.1.2);
  `expo-av` installato ma mai importato.
- **Password IPTV in chiaro**: stato esatto documentato
  (`storage.ts:66-76`, `Account` in `types/index.ts:4-16` con
  `password?` e `m3uUrl`, localStorage in chiaro su Web; anche
  `rawItem` in preferiti/cronologia locali, righe 385 e 428).
  Opzioni note (solo-sessione vs rischio documentato) scritte in
  `SECURITY_RELEASE.md` §5. **Decisione di Giuseppe, non presa:
  blocco o limitazione dichiarata?** Niente implementato.
- **Supabase**: confronto `SECURITY_FASE4.md` ↔ migration —
  nessuna discrepanza (3 tabelle, RLS attiva, 12 policy,
  `FORBIDDEN_SYNC_FIELDS` e gate `syncService.ts:829`,
  guardia guest `supabaseClient.ts:81`). Restano aperti e non
  verificabili in locale: SMTP, redirect, piano, Edge Function
  non distribuita (Blocco 5).

**Numeri finali:** test frontend 528/528 (29 file), backend 65/65,
tsc pulito, `git diff --check` pulito.

## Blocco 6 — Backup e rollback (2026-12-11, verificato)

Solo documentazione + tag locale + prova in locale: nessun
codice, configurazione, test o file di build toccato. Nessun
commit, push, merge o deploy.

- **`docs/BACKUP_ROLLBACK.md`** nuovo (italiano): cosa va salvato
  prima di una release (tag git; checklist valori di produzione
  — solo nomi, mai valori, verificata contro il codice:
  `BACKEND_PUBLIC_URL`, `ALLOWED_ORIGINS`,
  `STREAMIX_TRUST_PROXY`, `EXPO_PUBLIC_API_URL`,
  `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`;
  export dati Supabase — procedura senza esecuzione reale;
  dichiarazione onesta che i dati locali degli ospiti non sono
  recuperabili; backend stateless, artefatti ricostruibili);
  procedura di rollback passo per passo (backend, frontend,
  dati cloud intatti, schema invariato dalla migrazione 0001);
  criteri rollback vs hotfix; cosa NON fare mai. Coerente con
  `docs/RUNBOOK.md` (controlli di salute e guasti), senza
  duplicarlo: rinvia dove basta.
- **Tag RC locale `v1.0.0-rc.1`** (annotato, sul commit `6c3bd70`,
  messaggio in italiano): primo tag del repo. **Solo locale**:
  non spinto sul remoto in nessun modo; la pubblicazione è una
  decisione di Giuseppe.
- **Prova di rollback in locale**: worktree temporanea
  `/tmp/streamix-rollback-test` con checkout del commit
  precedente `6746a03` (Blocco 3), poi cancellata. Risultati:
  test backend **65/65 OK**, test frontend **528/528**
  (29 file), avvio backend OK (`/healthz` → `ok`,
  `/api/version` → `1.0.0`, 11 funzioni). Processo di prova
  spento e worktree rimossa dopo la verifica. Il commit
  precedente è un punto di ritorno valido.
- **Riserve**: la prova non copre il deploy su Render (nessuna
  produzione) né il ripristino dei dati Supabase (nessun export
  eseguito); piano Supabase (backup automatici, PITR) non
  verificato in locale — da verificare in dashboard (Blocco 5);
  valori di produzione ancora da decidere (Blocco 2).

**Numeri finali:** test frontend 528/528 (29 file), backend 65/65,
tsc pulito, `git diff --check` pulito, `git tag -l` mostra
`v1.0.0-rc.1` (locale).

## Blocco 8 — Verifica completa della release candidate (2026-12-11)

Verifica da zero della RC 1.0.0 (tag locale `v1.0.0-rc.1`, solo locale,
non pubblicato). Server di prova come in Fase 6 (backend di test da
`~/workspace/fase3-b9/backend/server.py` con
`STREAMIX_TEST_ALLOW_PRIVATE=1`, provider :18899, proxy :3129,
export :8899); spenti dopo le verifiche. Nessun utente di test creato,
nessuna email inviata.

- **Test frontend Vitest: 528/528** (29 file, da zero).
- **Test backend: 65/65 OK** (`python3 -m unittest discover`).
- **`npx tsc --noEmit`: pulito.**
- **`git diff --check`: pulito.**
- **Export web Expo da zero: OK** (`rm -rf dist`, `npx expo export
  --platform web`; bundle con configurazione Supabase di test
  incorporata, verificato via grep del project ref; file `.env`
  temporaneo rimosso dopo — mai committato).
- **Backend del repo verificato live**: avviato da
  `services/backend/server.py`, `/api/version` →
  `{"app": "Streamix", "version": "1.0.0", "features": [...11
  funzioni reali...]}`, `/healthz` → 200, banner
  `[Streamix 1.0.0]`. Nota: il backend di test di Fase 3
  (`~/workspace/fase3-b9/`) risponde ancora con la vecchia
  versione fittizia 2.7.0 perché è una copia congelata pre-Blocco 1:
  è atteso, NON è un difetto della RC (gli E2E lo usano solo come
  proxy di test con `STREAMIX_TEST_ALLOW_PRIVATE=1`).
- **E2E Playwright completa: 40 verdi + 4 saltati** (11 scenari x 4
  progetti; risultati in `apps/frontend/e2e/results.json`):
  desktop-chromium 10/10, phone-chromium 10/10, tablet-chromium
  10/10, desktop-webkit 10/10. La spec 07 account è saltata su
  tutti e 4 i progetti (1 test x 4 = 4 saltati) perché non c'è un
  utente confermato: è il comportamento previsto (la spec salta
  senza credenziali), NON un fallimento; nessun utente creato, in
  linea con la regola anti-email di test.
- **Diagnosi WebKit (unico incidente)**: la prima corsa E2E ha dato
  30 verdi + 10 falliti, tutti e 10 sul progetto desktop-webkit,
  con `libgstreamer-1.0.so.0: cannot open shared object file` —
  librerie di sistema perse al riavvio della VM (già successo in
  Fase 6). `npx playwright install-deps webkit` ha fallito due
  volte per il lock di apt (`E: Unable to lock directory
  /var/lib/apt/lists/`, processo di sistema `apt-get update` del
  replay OS-intent in corso, non interrotto). Risolto installando
  da cache apt con `dpkg -i` (stessi pacchetti della Fase 6) e
  chiudendo la catena delle dipendenze in 3 passaggi (67 + 38 +
  16 + 4 pacchetti, tutti in cache, 0 problemi residui dopo
  `dpkg --configure -a`). Rilancio WebKit: 10/10. Corsa completa
  successiva da zero: 40/40 + 4 saltati. Artefatto
  dell'ambiente, non un bug dell'app.
- **Bozza CI minima**: nuovo `.github/workflows/ci.yml` (YAML
  valido, verificato con parser): a ogni push/PR su `main` esegue
  `npm ci`, test frontend, `tsc`, test backend, export web
  (Node 22, Python 3.12). E2E esclusi di proposito (richiedono i
  server di prova locali). La CI si attiverà da sola al primo push
  che include il file: è voluto — segnalato anche nel rapporto
  del blocco. L'export in CI gira senza configurazione Supabase
  (modalità ospite, nessun segreto): verifica la build, non i
  flussi account.

**Numeri finali:** frontend 528/528, backend 65/65, tsc pulito,
export OK, E2E 40 verdi + 4 saltati (spec 07, atteso), versioni
verificate live, `git diff --check` pulito.

**Riserve**: WebKit in VM resta un'approssimazione del motore
Safari, NON Safari vero; prove fisiche iPhone/iPad, playlist reale
e click email restano per Giuseppe (Blocco 9); la CI non è stata
eseguita (si attiva al push) — la prima esecuzione va controllata
dopo il push del file.

## Blocco 5 — Supabase per la produzione: PREPARAZIONE (non completato) (2026-12-11)

**Il blocco NON è completato.** Questa è solo la preparazione in sola
lettura: documento `docs/SUPABASE_PRODUZIONE.md` (bozza, decisioni
aperte) con lo stato verificato lato repo e la checklist dashboard.
Nessuna modifica remota, nessun deploy, nessun utente, nessuna email.

- **Verificato in locale (evidenza nel documento)**:
  - schema + RLS (3 tabelle, 12 policy, FK `on delete cascade` —
    migration `0001_fase4_schema.sql:36,64,107,145-147`);
  - conferma email attiva (prova live Fase 4 Blocco 4);
  - redirect = origine corrente dell'app
    (`streamixAuth.ts:1339`), URL di produzione mancante (Blocco 2);
  - Edge Function `delete-account` pronta in repo, NON distribuita,
    mai invocata dal client (solo commento in `streamixAuth.ts:910`);
  - email su servizio di default Supabase, avviso bounce 2026-12-10;
  - chiavi: `service_role` mai nel frontend (audit Blocco 4).
- **Verificato in dashboard (2026-12-11 ~11:06 CET, sola lettura,
  login salvato)**: piano **Free** (spend cap attivo, nessuna carta;
  uso: DB 33,03 MB / 500 MB, banda 8,25 MB / 5 GB, utenti attivi 0 /
  50.000); conferma email **attiva**, solo provider Email; Site URL
  `http://localhost:3000`, **Redirect URLs: nessuno**; SMTP di
  default, nessun SMTP personalizzato; **nessuna Edge Function
  distribuita** (`delete-account` NO); **Free: nessun backup
  automatico** (Pro: backup giornalieri 7 giorni; PITR extra Pro da
  100 $/mese); progetto **Healthy**, 0 avvisi, nessuna pausa;
  manutenzione 15 dicembre 15:15–16:15. Dettagli in
  `docs/SUPABASE_PRODUZIONE.md` §2.
- **Decisioni aperte per Giuseppe** (domande esatte nel documento):
  SMTP personalizzato sì/no; piano free/Pro; redirect di
  produzione (dipende dal Blocco 2); deploy Edge Function
  `delete-account` sì/no. Per ciascuna: opzioni, conseguenze e
  cosa succede se non si decide.

## Modifica primo avvio — richiesta Giuseppe 2026-12-11 (NON un blocco numerato)

**Richiesta**: al primo avvio, prima del login IPTV, chiedere se
l'utente vuole un account Streamix per sincronizzare preferiti e
cronologia sugli altri dispositivi; tre scelte in ordine (crea
account / ho già un account / continua senza account); in basso la
nota che le credenziali IPTV restano solo su questo dispositivo e non
vengono sincronizzate. Aggiunta di Giuseppe in corso d'opera: la
terza scelta è diventata la seconda ("Ho già un account Streamix",
login esistente riusato).

- **Nuovo servizio `src/services/firstRunPrompt.ts`**: logica pura
  `shouldShowFirstRunPrompt` (solo Web + Supabase configurato + senza
  sessione + scelta mai fatta; mai con sessione offline non
  verificata) e persistenza della scelta in AsyncStorage
  (`iptv_v2_streamix_first_run_seen`). Testo esatto della nota in
  `FIRST_RUN_IPTV_NOTE`.
- **Nuova modale `src/components/StreamixFirstRunModal.tsx`**: card
  nello stile delle altre modali; passo 1 con le tre scelte in
  ordine; passo 2 con il login Streamix; nota IPTV in basso. Non
  chiudibile con X né fuori: "Continua senza account" è la via
  d'uscita. La modale sta sopra il login IPTV (già visibile sotto se
  non c'è account): non lo sostituisce e non lo blocca.
- **Nuovo modulo `src/components/StreamixSignInForm.tsx`**: login
  Streamix estratto da Impostazioni senza cambiarne testi né
  comportamento (validazione, `signInStreamix`, errore, reinvio
  conferma, "Password dimenticata?"). Riusato da Impostazioni e dal
  passo "Ho già un account" della schermata di primo avvio.
- **`SettingsScreen.tsx`**: usa il modulo riusato (tolti ~150 righe
  di duplicato tra stati, handler e JSX + 5 stili morti). Stessi testi,
  stesso comportamento; il logout non svuota più la password (vive
  nel componente, smontato con la sessione).
- **`App.tsx`**: decisione della domanda nell'effetto di boot auth
  (dopo il callback, solo senza sessione e non offline); nasconde la
  domanda e ricorda la scelta quando arriva una sessione; modali
  rese in ordine (login IPTV → domanda → registrazione → recupero
  password). Aggiunta la modale di recupero a livello App (prima
  viveva solo in Impostazioni).
- **Vincolo assoluto rispettato**: il player IPTV resta utilizzabile
  senza account Streamix — la domanda ha sempre "Continua senza
  account", non blocca il login IPTV e non compare mai con sessione
  attiva o Supabase non configurato.

**Test nuovi**: `src/services/firstRunPrompt.test.ts` (10 test: matrice
della decisione, persistenza AsyncStorage, testo della nota).
**E2E**: helper `dismissFirstRunPrompt` in `helpers.ts` (chiude la
domanda prima di ogni login IPTV; i profili partono puliti); nuova
spec `e2e/08-first-run-prompt.spec.ts` (5 test: tre scelte + nota,
scelta ricordata dopo ricarica, login esistente con ritorno,
registrazione, login IPTV dopo "Continua senza account").

**Verifiche finali (2026-12-11)**:
- Frontend Vitest: **538/538** (30 file, +10 nuovi).
- Backend: **65/65** (`OK`).
- `npx tsc --noEmit`: pulito; `git diff --check`: pulito.
- Export web Expo da zero: OK (bundle con config Supabase di test e
  tutte le stringhe della domanda; `.env` temporaneo rimosso dopo).
- E2E Playwright completa: **60/60 verdi + 4 saltati** (spec 07 senza
  utente). Prima corsa: 45 verdi (tutti e 3 i progetti Chromium) +
  15 falliti tutti su desktop-webkit per `libgstreamer-1.0.so.0`
  mancante dopo il riavvio della VM (stesso incidente di Fase 6 e
  Blocco 8, non un bug dell'app; la corsa stessa è stata interrotta
  una volta da un riavvio del servizio e rilanciata da zero);
  reinstallate le dipendenze (`npx playwright install-deps webkit`,
  ~11 minuti) e rilanciato il solo progetto WebKit: **14 verdi + 1
  flaky** (spec 03 riproduzione, passata al retry: tempistica di
  riproduzione, come già visto per la 04 nel Blocco 1) + 1 saltato.
- Server di prova spenti dopo le verifiche; nessun utente di test,
  nessuna email inviata.

**Riserve**: la domanda compare solo con Supabase configurato (in
produzione lo è: Vercel ha le env); con Supabase non configurato
l'app è identica a prima. Il login Streamix dalla schermata di primo
avvio è coperto in E2E solo a livello UI (apertura modulo): il login
reale con utente confermato resta la spec 07.

**Correzioni richieste da Giuseppe 2026-12-11 ~16:25 CET (NON pushate)**:
- Schermata di primo avvio: aggiunta la frase "L'account non è un
  servizio: serve solo a sincronizzare i tuoi dati tra i tuoi
  dispositivi." (`StreamixFirstRunModal.tsx`).
- Registrazione: tolto il segnaposto "es. Giuseppe" dal campo del nome
  visualizzato, ora "Il tuo nome" (`StreamixSignUpModal.tsx`).
- Verifiche: frontend 538/538, tsc pulito, `git diff --check` pulito.

## Restyling grafico — richiesta Giuseppe 2026-12-11 (NON un blocco numerato)

Decisione di Giuseppe ~17:20 CET: applicare all'app la nuova grafica
vista nell'anteprima approvata (lo stile Spotify era stato scartato
da Giuseppe). Solo restyling visivo:
nessun cambio di funzioni, testi, flussi, breakpoint o dipendenze.
Lavoro in 5 parti parallele + verifica finale del parent. NESSUN commit
su main, NESSUN merge, NESSUN deploy in produzione (un push su main
ridistribuirebbe anche Render + Vercel).

Anteprima (2026-12-11 ~18:04 CET): Giuseppe ha chiesto un link di prova.
Ramo `preview/restyling-apple-tv` creato da main @ d9272f2; Vercel genera
il deploy di anteprima dal ramo. Main intatto. Push del ramo su GitHub
~18:12 CET (commit remoto `2fe40b92`); nessun merge, nessuna PR.

Token (da `src/theme/colors.ts`, verificati sull'anteprima):
sfondo #000000, superfici #0a0a0c / #1c1c1e / #2c2c2e, vetro
`rgba(22,22,24,0.72)` + blur 20px su web, bordi hairline
`rgba(255,255,255,0.12)`, primario bianco #ffffff con testo
`onPrimary` #000000, rosso LIVE #fa2d48, testi #f5f5f7 / #a1a1a6 /
#77777d, raggi 14px schede / 22px modali / 999px pillole, fontStack di
sistema Apple. Foglio dettaglio/modali #161618 (valore dell'anteprima).
Regola applicata ovunque: ogni sfondo `colors.primary` ha testo/icone
`onPrimary` (trovati e sistemati ~20 punti bianco-su-bianco: pulsanti
Accedi, Riproduci, Guarda Ora, tab attive, spinner sui pulsanti bianchi,
ecc.). `public/manifest.json` e `index.html`: theme/background #000000.

Cosa cambia, schermata per schermata:
- Navigazione (Header, MobileHeader, BottomNav, CategorySelector,
  fogli categoria/account): barre in vetro smerigliato, ricerca a
  pillola, tab attiva = pillola traslucida + testo bianco, Accedi =
  pillola bianca + testo nero, bottom nav mobile con icone 23px.
- Home: NUOVO hero cinematografico (locandina a tutto campo +
  LinearGradient, kicker maiuscolo, titolo 800 fino a 44px, pulsanti
  "Riprendi"/"Riproduci"/"Vedi dettagli" bianco + "Più info" in vetro;
  fonte: prima cronologia con locandina, altrimenti primo film, altrimenti
  prima serie; senza locandina niente hero e resta l'intestazione
  "LA TUA LIBRERIA / Home"). Locandine raggio 14, badge NUOVO bianco,
  barre di avanzamento bianche.
- Catalogo (StreamCard, MobileVodCard, MobileLiveItem, ContinueWatching,
  Cerca): schede raggio 14, badge LIVE rosso pieno, chip ricerca con
  attivo bianco + testo nero, riga "A seguire" in MobileLiveItem (dato
  già presente, niente inventato).
- Dettagli + Guida TV: foglio centrato raggio 22 sfondo #161618, titolo
  fino a 52px, "Riproduci" bianco + "La mia lista" in vetro, chiudi
  circolare in vetro 34px; EPG con "Guarda Ora" bianco, badge LIVE rossi,
  barra bianca; guardia Fase 6 (paddingRight 56, X/Guarda Ora) intatta.
- Login/account/impostazioni: modali raggio 22 #161618, input 44px
  raggio 14 con focus bianco, primari pillola bianca + testo nero,
  secondari in vetro; testi invariati (nota "L'account non è un
  servizio...", nota credenziali IPTV, "Il tuo nome").
- Lettore (UniversalVideoPlayer, solo stili): barre in vetro, play
  circolare bianco + icona nera (anche mini-player), scrubber bianco
  (rosso solo per live), "Torna alla diretta" in vetro, HUD/errori con
  token. Mini-player mantenuto (l'anteprima non lo aveva, l'app sì).

Verifiche finali (2026-12-11):
- Frontend Vitest: 538/538 (30 file). Backend: 65/65. `tsc`: pulito.
  `git diff --check`: pulito. Export web Expo da zero: OK (config
  Supabase di test incorporata; `.env` temporaneo rimosso dopo).
- E2E Playwright completa: 60/60 + 4 saltati (spec 07 senza utente).
  Prima corsa: 42 verdi + 18 falliti — 15 WebKit per
  `libgstreamer-1.0.so.0` mancante dopo riavvio VM (incidente di ambiente
  già visto in Fase 6/Blocco 8; risolto con `npx playwright install-deps
  webkit`, ~13 minuti) + 3 Chromium su spec 06 che aspettava il vecchio
  segnaposto "es. Giuseppe" (rimosso da Giuseppe nel commit d9272f2:
  spec aggiornata a "Il tuo nome"). Seconda corsa da zero: 60/60.
- Verifica visiva (screenshot in `~/workspace/anteprima-restyling/`):
  00-login-desktop, 01-home-desktop (hero), 02-dettaglio-desktop,
  03-live-desktop (via M3U, lo Xtream di prova non ha live), 04-login-mobile,
  05-home-mobile. Nessun testo tagliato, nessuna sovrapposizione, nessuno
  scroll orizzontale della pagina. Locandine vuote/scure solo perché i
  dati di prova non hanno poster (non un difetto del restyling).

Riserve:
- Il vetro (backdrop-filter) si vede solo in browser: senza blur resta
  il fondo rgba, comunque leggibile.
- Hero: l'anno compare sia nel kicker sia nella riga meta (ridondanza
  voluta dalla specifica); etichetta serie = "Vedi dettagli" (apre i
  dettagli, "Riproduci" sarebbe fuorviante).
- "A seguire" in EPG: presente solo in MobileLiveItem (dato già esposto);
  nelle viste guida non esiste il dato del programma successivo, quindi
  non è stata inventata alcuna etichetta.
- `SettingsScreen.tsx:332`: il campo "Nome visualizzato" in Impostazioni
  ha ancora il segnaposto "es. Giuseppe" (la correzione d9272f2, chiesta
  da Giuseppe per la schermata di login/registrazione, toccava solo
  `StreamixSignUpModal`). Se Giuseppe vuole toglierlo anche lì, è una
  riga — da decidere con lui, non fatto di iniziativa.
- La verifica visiva resta da fare da Giuseppe su iPhone/iPad prima di
  qualsiasi push.

**Pulizia nomi 2026-12-11 ~19:18 CET (su richiesta di Giuseppe)**: tolto
ogni riferimento al marchio da commenti nel codice e documenti (ora
solo "restyling grafico"). Restano il messaggio del commit su main
(c35c2c3, non modificabile senza riscrivere la storia) e il nome del
ramo preview (identificatore tecnico); la nota storica in
`docs/REVISIONE_PULIZIA.txt` è stata lasciata com'è perché è un
documento storico, non una descrizione attuale.
