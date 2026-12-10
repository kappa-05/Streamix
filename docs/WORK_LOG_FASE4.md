# Registro di lavoro — Fase 4 (Supabase e account cloud)

Ambito di questo registro: **account Streamix opzionale e sincronizzazione
cloud dei dati utente non sensibili**. Il player IPTV resta utilizzabile
anche senza account Streamix; il login IPTV resta prioritario e invariato.

Regola di lavoro: implementazione diretta su `main`, verifica locale, mostrare
le modifiche prima del push; push solo con il via libera di Giuseppe.
Il lavoro remoto (progetto Supabase: schema, RLS, configurazione) richiede
autorizzazione esplicita di Giuseppe prima di iniziare.

Vincoli vincolanti (dal roadmap e dalle decisioni di Giuseppe):
- "Il player IPTV deve rimanere utilizzabile anche senza account Streamix."
- MAI sincronizzare su Supabase: credenziali IPTV, password Xtream Codes,
  URL M3U completi, `rawItem`, cache dei cataloghi, dati temporanei di
  riproduzione.
- MAI esporre la chiave `service_role` di Supabase nel frontend (solo la
  chiave pubblica `anon`, protetta dalle policy RLS lato server).

## Stato della Fase 4 (analisi gap, 2026-12-09, main 1685618)

Tabella dall'analisi gap:

| Attività | Stato |
|---|---|
| Registrazione utenti | ✅ Completa (Blocco 4) |
| Login (Streamix) | ✅ Completa (Blocco 5) |
| Logout (Streamix) | ✅ Completa (Blocco 5) |
| Conferma email | ✅ Completa (Blocco 4; click in casella reale non provato — limite) |
| Recupero password | ✅ Completa (Blocco 6; click in casella reale non provato — limite) |
| Gestione sessioni | ✅ Completa (Blocco 5: persistente + refresh) |
| Profili utente | ✅ Completa (Blocco 7) |
| Sincronizzazione tra dispositivi | ✅ Completa (Blocco 8) |
| Dati utente | ✅ Completa (solo consentiti, sanitizzati — Blocchi 2, 8) |
| Sicurezza | ✅ Completa (documentata in `docs/SECURITY_FASE4.md`) |
| Policy RLS | ✅ Completa (Blocco 3: 12 policy owner-only) |
| Gestione errori (auth) | ✅ Completa (Blocco 9) |
| Client Supabase | ✅ Completa (Blocco 1) |

Verdetto (chiusura Blocco 10, 2026-12-10): **13 attività complete su 13.**
Progetto Supabase creato da Giuseppe il 2026-12-10 (ref
`pzfvqrydlfthquqqbbts`, `https://pzfvqrydlfthquqqbbts.supabase.co`):
la sezione "Stato del progetto Supabase: NON ESISTE" qui sotto è il
quadro dell'analisi gap del 2026-12-09, superata dai Blocchi 3-10.

## Stato del progetto Supabase: NON ESISTE (per quanto visibile)

- `apps/frontend/.env.example:5-6` — `EXPO_PUBLIC_SUPABASE_URL=` e
  `EXPO_PUBLIC_SUPABASE_ANON_KEY=` vuoti.
- `render.yaml:24-26` — slot `EXPO_PUBLIC_SUPABASE_URL` /
  `EXPO_PUBLIC_SUPABASE_ANON_KEY` con `sync: false` e valori assenti.
- `README.md:16,23` — divieto di `service_role` nel repo; "not integrated
  until its schema and policies are approved".
- `docs/ARCHITECTURE.md:13,19` — Supabase solo come "Optional Streamix
  identity and synchronisation of non-sensitive user data".
- Nessun file `.env` reale, nessun client, nessuno schema, nessuna
  migration, nessuna policy, nessun endpoint auth nel backend.
- Se Giuseppe ha già creato un progetto fuori dal repo, va detto
  esplicitamente (decisione aperta, vedi sotto).

## Gap confermati e blocchi proposti (in sequenza)

Legenda: 🟢 LOCALE = solo codice locale, nessun servizio remoto — eseguibile
subito. 🔴 REMOTO = tocca il progetto Supabase remoto — richiede
autorizzazione esplicita di Giuseppe prima di iniziare.

1. **🟢 Client + guardia guest** — client Supabase con disattivazione
   automatica senza configurazione → Blocco 1.
2. **🟢 Modello dati di sync** — tipi sanitizzati e chiave contenuto
   provider-agnostica → Blocco 2.
3. **🔴 Progetto Supabase remoto: schema + RLS** — tabelle `profiles`,
   `favorites`, `watch_history` con RLS owner-only → Blocco 3
   (COLLO DI BOTTIGLIA: serve la decisione sul progetto).
4. **🟢 Registrazione + conferma email (UI)** → Blocco 4.
5. **🟢 Login/logout Streamix + sessione persistente** → Blocco 5.
6. **🟢 Recupero password + cambio password** → Blocco 6.
7. **🟢 Profilo utente + eliminazione account** → Blocco 7.
8. **🟢+🔴 Sincronizzazione preferiti + cronologia** (merge
   last-write-wins su `updatedAt`) → Blocco 8.
9. **🟢 Gestione errori e stati auth** → Blocco 9.
10. **🟢 Chiusura Fase 4** (verifica finale, documentazione sicurezza) →
    Blocco 10.

I Blocchi 1-2 sono eseguibili senza alcuna decisione remota; il Blocco 3
sblocca tutto il resto (4-7 dipendono da Auth attivo, 8 da 2+3+5).

## Decisioni aperte (per Giuseppe, nessuna risposta inventata)

1. Esiste già un progetto Supabase? Se sì, qual è (URL/ref)? Se no, va
   creato — e da chi?
2. Quali dati sincronizzare tra i consentiti (preferiti, cronologia,
   preferenza interfaccia `deviceMode`, altro)?
3. Email di conferma/recupero: provider di default Supabase o SMTP
   personalizzato? Con quale mittente/dominio?
4. Profilo utente: cosa contiene (solo nome visualizzato, o anche avatar)?
5. Conflitti tra dispositivi: merge automatico last-write-wins o scelta
   dell'utente?
6. I preferiti sincronizzati sono per-utente o per-provider?
7. Eliminazione account Streamix: cancella anche tutti i dati cloud?
8. L'account IPTV resta locale e in chiaro? (Decisione aperta Fase 2,
   fuori ambito Fase 4.)
9. URL di redirect per conferma/recupero password su Web (dominio di
   produzione o anche localhost per i test)?
10. Piano Supabase: gratuito sufficiente per iniziare, o serve altro?

## Blocco 1 — Fondamenta locale: client + guardia guest

- Dipendenza mirata aggiunta: `@supabase/supabase-js` 2.120.0
  (`package.json` + `package-lock.json`). Nessun altro aggiornamento.
- Nuovo servizio `apps/frontend/src/services/supabaseClient.ts`:
  - `resolveSupabaseConfig(env)` (pura): URL deve essere http(s) valido,
    chiave anon non vuota; motivi di rifiuto: `missing-url`,
    `missing-anon-key`, `invalid-url`.
  - `createSupabaseClientFromConfig(config)`: `null` senza config, senza
    eccezioni e senza rete (la creazione è pigra: nessuna chiamata parte
    finché non si invoca un'operazione); errori imprevisti intercettati
    e trattati come "non configurato".
  - Singleton `getSupabaseClient()` (cache chiaveata sulla config),
    `isSupabaseConfigured()`, `getSupabaseStatus()`. Chi chiama DEVE
    gestire `null` come "guest": mai un crash per la config Supabase.
- Nessuna integrazione in UI/App: senza config l'app è IDENTICA a oggi.
- 14 nuovi test (`supabaseClient.test.ts`): config presente/assente/
  parziale/non valida, singleton guest, ricreazione al cambio di config.
- Verifiche: test frontend 306/306 (20 file), `npx tsc --noEmit` pulito,
  export web OK, avvio headless senza config 6/6 (schermata login IPTV
  visibile, zero errori console, zero richieste fallite, NESSUNA richiesta
  verso Supabase, nessun token auth in localStorage, nessuna richiesta
  esterna oltre localhost). Evidenze in `~/workspace/fase4-b1b2/`
  (`cdp-boot-guest.mjs`, `risultati-avvio-guest.json`).
- Nota di ambiente (non un difetto del prodotto): al primo run del test
  di avvio il backend rispondeva 403 "Origin non autorizzata" alla
  richiesta di salute perché l'export di prova era servito da
  `127.0.0.1:8898`, origine non in `ALLOWED_ORIGINS`; riavviato il
  backend di test con `ALLOWED_ORIGINS=http://127.0.0.1:8898`, 6/6 PASS.

## Blocco 2 — Modello dati di sync (locale, nessuna rete)

- Nuovo servizio `apps/frontend/src/services/syncModel.ts` (logica pura):
  - Tipi `SyncableFavorite` e `SyncableHistory`: SOLO campi sicuri
    (chiave, tipo, titolo, nome serie, stagione/episodio, posizione,
    percentuale, `updatedAt`, categoria per i preferiti).
  - Esclusi SEMPRE: `rawItem`, `accountId` locale, `streamId` (ID
    provider), `icon`, `poster`, host/username/password IPTV, URL M3U.
    Il poster è escluso di proposito: le icone/copertine arrivano dal
    provider e possono contenere credenziali o token in query string;
    sono ri-derivabili dal catalogo su ogni dispositivo.
  - Chiave contenuto provider-agnostica (`fav:<tipo>:<titolo>` /
    `hist:vod:<titolo>` / `hist:series:<nome>:s<stag>e<ep>`): titolo
    normalizzato (minuscole, senza accenti, spazi compattati). Stesso
    contenuto su due dispositivi con provider diversi → stessa chiave.
  - Mappature pure `toSyncableFavorite` / `toSyncableHistory` (restituiscono
    `null` se il contenuto non è identificabile: titolo vuoto) e inverse
    `fromSyncableFavorite` / `fromSyncableHistory` (ricostruiscono "shell"
    locali: `streamId` contiene la chiave contenuto, `rawItem` è `null`,
    poster vuoto — il Blocco 8 dovrà risolvere la chiave contro il
    catalogo locale prima di riprodurre).
  - Guardia `findForbiddenSyncData` / `isSyncSafePayload`: scansiona un
    payload (anche annidato) e segnala campi vietati e URL con
    credenziali; da usare prima di ogni upload (Blocco 8).
- Limiti documentati nel codice: l'identità è il titolo — omonimi
  (remake, canali con lo stesso nome) collidono; la chiave non deve mai
  decidere cosa riprodurre, solo ritrovare preferiti/posizioni; serie
  senza numerazione → la chiave identifica la serie, non l'episodio;
  i live non hanno posizioni (il player salva il progresso solo per
  VOD/serie).
- 18 nuovi test (`syncModel.test.ts`): chiavi stabili tra dispositivi,
  insensibilità a maiuscole/spazi/accenti, titoli vuoti → `null`, clamp
  posizioni, round-trip locale→sync→locale, e soprattutto: con `rawItem`
  contenente URL con credenziali e password fittizie, NESSUN marcatore
  sensibile compare nel payload serializzato.
- Verifiche: test frontend 306/306 (20 file), `npx tsc --noEmit` pulito,
  export web OK.

## Blocco 3 — Schema + RLS (PREPARAZIONE locale; applicazione remota in attesa)

- Giuseppe ha creato il progetto Supabase (2026-12-10 ~13:48 CET) e ha
  comunicato in chat URL e Publishable key. La chiave publishable è
  pubblica per design ma NON è copiata in file committati, log o memoria:
  vive solo in `~/workspace/fase4-b3/.env` (fuori dal repo, per i test
  dello script di verifica). La Secret key (`service_role`) non è mai
  stata chiesta, ricevuta o usata, e non deve mai entrare nel frontend.
- Migration pronta in `supabase/migrations/0001_fase4_schema.sql`
  (nuova cartella versionata, revisionabile):
  - `profiles` (id uuid PK = `auth.uid()`, `display_name`, created/updated);
  - `favorites` (id, user_id, `content_key`, type check 'live'/'vod'/'series',
    title, series_name, season, episode, created/updated;
    UNIQUE(user_id, content_key); indici su user_id e content_key);
  - `watch_history` (id, user_id, `content_key`, type check 'vod'/'series',
    title, series_name, season, episode, current_time/duration/percent
    numeric con vincoli 0-100 e >= 0, updated_at; UNIQUE(user_id,
    content_key); indici su user_id e updated_at).
  - RLS ATTIVA su tutte e tre le tabelle, 12 policy owner-only
    (SELECT/INSERT/UPDATE/DELETE solo dove `auth.uid() = user_id`, o
    `auth.uid() = id` per profiles); GRANT solo al ruolo `authenticated`,
    REVOKE da `anon`: nessun accesso anonimo alle righe.
  - Niente trigger su `updated_at` (scelta deliberata: è la chiave del
    merge last-write-wins del Blocco 8 e viene scritta dal client).
  - Commenti SQL sul confine: nessun campo per credenziali, URL M3U,
    `rawItem`, `accountId` IPTV — non esistono colonne per quei dati.
- Corrispondenza col modello del Blocco 2 (`syncModel.ts`), verificata
  campo per campo (disallineamenti documentati nella migration e qui):
  1. `updatedAt` (epoch ms in TS) vs `updated_at` (timestamptz in SQL):
     il mapper del Blocco 8 deve convertire ms ↔ ISO timestamptz.
  2. `categoryId` di `SyncableFavorite` non ha colonna SQL: resta solo
     locale e viene scartata in sync (aggiungibile con una nuova
     migration se in futuro servirà).
  3. `series_name`/`season`/`episode` in `favorites` non sono popolati
     dal modello del Blocco 2: restano NULL finché il modello non verrà
     esteso (il mapper non deve inventarli).
  4. `current_time`/`duration`/`percent` numeric in SQL, interi in TS:
     mappatura diretta. `key` del modello si chiama `content_key` in SQL.
- Script di verifica pronto in `~/workspace/fase4-b3/verify-rls.mjs`
  (Node, nessuna dipendenza; procedura in `~/workspace/fase4-b3/README.md`):
  crea 2 utenti di prova via Auth API (email fittizie `fase4-b3-test-*`),
  20 asserzioni PASS/FAIL — A/B scrivono e leggono solo le proprie righe,
  A non legge (0 righe) e non scrive (403) i dati di B e viceversa,
  A non modifica/cancella le righe di B (riga di B intatta dopo),
  l'anonimo non legge nulla, A cancella i propri dati; poi cancella gli
  utenti di prova (self-delete, con fallback manuale documentato:
  dashboard o `delete from auth.users where email like 'fase4-b3-test-%'`).
  Lo script non stampa mai token o chiavi per intero. Se la conferma
  email è attiva nel progetto, lo script si ferma con uscita 2 e spiega
  come procedere (disattivarla per il test, oppure creare gli utenti
  dalla dashboard con "Auto Confirm User").
- Verifiche locali: controllo strutturale SQL (parentesi bilanciate,
  3 tabelle, 3 RLS, 12 policy, 4 indici, grant/revoke; le parole
  vietate compaiono solo in commenti/`COMMENT ON` descrittivi, mai
  come colonne). `psql`/`sqlparse`/`pg-mem` non disponibili in VM:
  **la validazione sintattica definitiva avverrà all'esecuzione nel
  SQL editor** (la procedura lo prevede). Sintassi dello script di
  verifica OK (`node --check`).
- **NULLA è stato applicato al progetto remoto in questo passaggio**:
  nessuna tabella creata, nessuna policy attivata, nessun utente di
  prova creato. L'applicazione avverrà dopo, dal SQL editor della
  dashboard (serve il login Supabase di Giuseppe nel browser), e la
  verifica RLS solo dopo l'applicazione.
- Stato: preparazione completa, in attesa di applicazione remota e
  verifica. Blocchi 4-8 restano bloccati finché la verifica RLS non è
  verde.
- Primo tentativo di applicazione (2026-12-10 ~14:00 CET, browser):
  FALLITO due volte, nulla applicato. (1) Primo run: errore di incollaggio
  nel browser ("operator too long" sulla riga dei `====` dell'intestazione)
  — non era lo SQL. (2) Secondo run (cloud, incollaggio verificato):
  errore GENUINO dello SQL — `current_time` è parola riservata in
  Postgres (ERROR 42601, LINE 42, definizione di `watch_history`).
  Verifiche post-tentativo: 0 tabelle, 0 policy — nessuna modifica al
  progetto. Correzione: colonna virgolettata `"current_time"` nella
  migration (definizione + check) con nota in commento; il nome è stato
  mantenuto per non cambiare la mappatura col modello del Blocco 2; rimosse
  anche le righe decorative `====` dallo SQL. Riapplicato con lo SQL corretto.
- Applicazione remota (2026-12-10 ~14:10 CET, SQL editor dashboard):
  controllo preliminare 0 righe; migration eseguita UNA volta, nessun
  errore. Controlli post-applicazione: 3 tabelle (profiles, favorites,
  watch_history), RLS attiva su tutte e 3, 12 policy (4 per tabella).
  Nessun'altra tabella creata, nessun'altra impostazione toccata.
- Verifica RLS (2026-12-10 ~14:12 CET, script `verify-rls.mjs`):
  **24/24 asserzioni PASS** — A/B scrivono e leggono solo le proprie
  righe; A non legge (0 righe) e non scrive (403) i dati di B e viceversa;
  A non modifica/cancella le righe di B (riga di B intatta dopo); anonimo
  non legge nulla (401); A cancella i propri dati. La conferma email
  attiva nel progetto ha bloccato la signup via API: usati 2 utenti di
  prova creati dalla dashboard con "Auto Confirm User" (email fittizie
  `@example.com`, password di prova, in `.env` locale fuori dal repo).
  Self-delete via API non riuscita (HTTP 405): pulizia manuale eseguita
  via SQL editor (`delete from auth.users where email like
  'fase4-b3-test-%'`, controllo count = 0 confermato ~14:16 CET).
  Entrambi gli utenti di prova eliminati, nessuna riga orfana (cascata).
- Stato: Blocco 3 COMPLETO (schema applicato + RLS verificata 24/24).
  Blocchi 4-8 sbloccati.

## Blocco 4 — Registrazione + conferma email (2026-12-10, in corso)

Registrazione Streamix separata dal login IPTV (che resta in
`LoginModal.tsx`, intatto) e dal boot gate IPTV (`App.tsx:98-100,206-227`,
intatto). Account opzionale: senza account Streamix l'app è identica a
oggi (guest invariato). La conferma email è ATTIVA nel progetto (default
Supabase, scoperto al Blocco 3): dopo la registrazione l'utente NON è
loggato finché non conferma.

### File
- `apps/frontend/src/services/streamixAuth.ts` (nuovo): `signUpStreamix`
  (registrazione via Supabase Auth; con conferma attiva restituisce
  `needsConfirmation: true` e nessuna sessione; rileva l'email già
  registrata sia dall'errore 422 sia dal caso enumeration-protection —
  successo con `identities` vuote; `display_name` in `user_metadata`),
  `resendStreamixConfirmation`, `getStreamixSessionUser`,
  `ensureStreamixProfile` (upsert in `profiles`, id = auth.uid(),
  idempotente, RLS owner-only), `parseAuthCallbackUrl` (puro: codice PKCE
  `?code=`, token impliciti in hash, `error`/`error_description`),
  `handleStreamixAuthCallback` (sessione prima — il client può
  auto-scambiare il codice alla creazione; poi `exchangeCodeForSession`
  con retry 5×300 ms per la corsa parallela; token hash via `setSession`;
  errori mappati in italiano; parametri auth rimossi dall'URL con
  replaceState), `mapAuthError` (puro: già registrato, password debole,
  email non valida, email non confermata, rate limit, link scaduto/non
  valido, rete), `validateSignUpInput` (puro: email valida; password
  **minimo 8 caratteri** — più dei 6 di Supabase, regola scelta e
  documentata; conferma uguale; display name facoltativo, max 60),
  `getStreamixClient()`, `getEmailRedirectTo()` =
  `window.location.origin + '/'` (da allowlistare nel progetto; valore
  produzione TBD in Fase 7).
- `apps/frontend/src/components/StreamixSignUpModal.tsx` (nuovo):
  modale dedicata (nome visualizzato facoltativo, email, password,
  conferma password con mostra/nascondi, errori di campo, caricamento,
  stato "Controlla la tua email" con indirizzo e pulsante "Reinvia email
  di conferma"). Nota privacy: i dati IPTV non si sincronizzano mai.
- `apps/frontend/src/components/SettingsScreen.tsx`: nuova sezione
  "Account Streamix" (solo se `onOpenStreamixSignUp` è fornito: nascosta
  quando Supabase non è configurato). "Crea account Streamix" da sloggato;
  email + "Account confermato" da loggato.
- `apps/frontend/App.tsx`: stato `streamixUser` / `streamixSignUpVisible`;
  effect di boot (dopo `booted`, solo Web, solo se Supabase configurato,
  una sola volta) che chiama `handleStreamixAuthCallback`, poi
  `ensureStreamixProfile` e imposta l'utente di sessione; modale montata
  accanto a `LoginModal`.
- `apps/frontend/src/desktop/DesktopApp.tsx`,
  `apps/frontend/src/mobile/MobileApp.tsx`: propagazione delle prop
  opzionali `streamixUser` / `onOpenStreamixSignUp` a `SettingsScreen`.
- `apps/frontend/src/services/streamixAuth.test.ts` (nuovo): **51 test**
  (validazione, mappatura errori, parsing/gestione callback incl. corsa
  parallela e token impliciti, signup/resend/sessione/profilo con client
  mock). Correzioni in corso di verifica: descrizione errore di test in
  italiano vs inglese di Supabase; ordine dei rami di mapping (link
  scaduto prima di email-non-valida).

### Bug trovato e corretto in `supabaseClient.ts` (Blocco 1)
`resolveSupabaseConfig(process.env)` passava `process.env` come
parametro: il bundler Expo incorpora le `EXPO_PUBLIC_*` SOLO sugli
accessi diretti `process.env.EXPO_PUBLIC_*`. In bundle l'URL restava una
lettura a runtime (sempre assente sul Web) e l'app restava in guest anche
con il progetto configurato — la sezione Account Streamix non compariva
(verifica live run 1: 8/22). Correzione: nuovo `readEnvConfig()` che
legge le due variabili con accesso DIRETTO a `process.env`, usato da
`getSupabaseStatus()` e `getSupabaseClient()`; `resolveSupabaseConfig`
resta pura e testabile. Commento nel codice spiega il vincolo. Dopo la
correzione il bundle contiene URL e chiave (verificato con grep) e la
sezione compare (run 2: 15/22).

### Configurazione remota cambiata
Nessuna modifica al progetto remoto in questo blocco (finora). Redirect
URL / Site URL invariati: l'app passa
`emailRedirectTo = window.location.origin + '/'`; per il test del click
sul link reale serve allowlistare l'origine di test
(`http://127.0.0.1:8899`) nelle Redirect URLs del progetto (solo URL
minimi di test, da fare via dashboard; produzione TBD in Fase 7). Da
verificare con la run live se Supabase accetta la signup con quel
`redirect_to` non allowlistato.

### Verifiche
- `npm test`: **357/357** (21 file, +51 del Blocco 4). `npx tsc --noEmit`
  pulito. Export Web OK (`dist/index.html`).
- Verifica live (headless Chromium, CDP, export + backend locale + fake
  provider Xtream come nei blocchi precedenti; script
  `~/workspace/fase4-b4/cdp-b4.mjs`, risultati
  `~/workspace/fase4-b4/risultati-live.json`):
  - Run 1 (8/22): sezione assente per il bug di `supabaseClient.ts`
    (vedi sopra); guest e login IPTV invariati; 0 errori console.
  - Run 2 (15/22): sezione visibile; validazione client 4/4 PASS
    (email vuota, malformata, password corta, conferma diversa); signup
    fallita con "Connessione non disponibile" — il Chromium headless non
    raggiungeva internet: la VM esce via proxy egress
    (`hatch-egress-proxy:3128`, env `HTTPS_PROXY`), che Chrome non usa da
    solo. Tentativi falliti: flag `--proxy-server` con credenziali,
    senza credenziali, auth via CDP `Fetch.authRequired`, IP IPv6.
    Risolto con un forward proxy locale
    (`~/workspace/fase4-b4/fwd-proxy.mjs`, 127.0.0.1:3129, aggiunge
    `Proxy-Authorization` verso l'egress) e Chrome con
    `--proxy-server=http://127.0.0.1:3129 --proxy-bypass-list=localhost,127.0.0.1`
    (sonda: `fetch` health Supabase da pagina = HTTP 401 atteso).
  - Run 3 (14/22, 15:25 CET): browser connesso a Supabase, ma tutte e 3 le signup
    tornano **HTTP 429 `over_email_send_rate_limit`** ("email rate limit
    exceeded"). Causa: le signup via API dello script di verifica RLS del
    Blocco 3 (`verify-rls.mjs:104-120`) hanno inviato email di conferma e
    hanno esaurito il budget email orario del piano free. La modale
    mappa correttamente il 429 in "Troppi tentativi. Aspetta qualche
    minuto e riprova." (verificato da screenshot). Re-run programmata
    dopo l'azzeramento della finestra (~15:20 CET).
  - Run 4 (15/21, 16:30 CET) INVALIDA: l'attesa in background era stata
    uccisa con SIGTERM alle 15:35 (disruption del runtime) e con lei
    tutti i server di test (backend :8080, frontend :8899, provider
    :18899, proxy :3129 — verificato: tutte le porte morte). La run ha
    caricato l'app dalla cache di Chrome (banner "Backend non
    raggiungibile" visibile negli screenshot) e la signup è fallita con
    "Connessione non disponibile" (proxy morto). I passi UI passano
    comunque (modale, validazione, guest), ma signup/reinvio/duplicato
    non hanno mai raggiunto Supabase. Server riavviati e riverificati
    (8080: 200, 8899: 200, 18899: 404 atteso, 3129: 501 atteso,
    Supabase via proxy: 401 atteso).
  - Bug del driver trovato e corretto (run 4): `waitFor` valuta STRINGHE
    di espressione via `evalJs`, non funzioni — `modalOpen` definita come
    funzione non veniva mai valutata e l'attesa scadeva sempre. Ora
    `modalOpenExpr` (stringa); 3 punti aggiornati. Altro bug driver:
    `innerText` non include i placeholder, quindi l'attesa "modale
    aperta" su 'Almeno 8 caratteri' non poteva mai passare — ora attesa
    su `input[placeholder="Almeno 8 caratteri"]` (come espressione
    stringa, vedi sopra).
  - Run 5 (15/21, 16:37 CET, server riavviati): modale aperta PASS,
    validazione 4/4 PASS, guest invariato, 0 errori console. Ma la signup
    principale torna **400 "L'indirizzo email non è valido"** per
    `...@streamix-test-xyz123.com`: GoTrue valida il dominio (servono
    record MX — un dominio inesistente è rifiutato, così come
    `@example.com`). La duplicata torna 429 (limiter). Azioni: dominio di
    test cambiato in `@gmail.com` (dominio con MX; local-part fittizia
    `fase4-b4-test-*`: la mail rimbalza, nessun destinatario reale;
    l'utente di prova va eliminato dalla dashboard dopo il test, come
    quelli del Blocco 3). Modello del limiter aggiornato: il check è
    PRIMA della validazione (la 400 della principale ha consumato
    l'unico gettone disponibile; la duplicata poi 429); ricarica lenta
    (~1 gettone/ora stimata dai dati). Re-run programmata alle 17:40 CET.
  - Run 6 (18/21, 17:36 CET — **signup principale VERIFICATA LIVE**):
    l'attesa fino alle 17:40 è stata uccisa con SIGTERM a 57 min e i
    server di test erano di nuovo morti; riavviati con `setsid nohup`
    (8080: 200, 8899: 200, 18899: 404 atteso, 3129: 501 atteso) e driver
    lanciato subito. **PASS: stato "Controlla la tua email" mostrato,
    email mostrata nello stato di attesa, guest invariato (nessun token
    auth in localStorage), validazione client 4/4, modale aperta, 0
    errori console. Via API: signin con l'utente di prova rifiutato con
    HTTP 400 `email_not_confirmed` "Email not confirmed" — l'utente
    ESISTE nel progetto ma NON è confermato (comportamento atteso).**
    Email di test in `~/workspace/fase4-b4/risultati-live.json`
    (`fase4-b4-test-*@gmail.com`, password di test nello stesso file —
    mai nel registro né in chat). Reinvio e duplicato restano 429
    (`/auth/v1/resend` e `/auth/v1/signup`): la signup principale ha
    consumato l'unico gettone disponibile. Da verificare dopo la
    ricarica: reinvio conferma, duplicato ("Esiste già un account"),
    password debole (`password1` via singola chiamata API).
  - Run 7 — VERIFICA CONFERMA (18:50 CET, script
    `~/workspace/fase4-b4/cdp-b4-confirm.mjs`, risultati
    `~/workspace/fase4-b4/risultati-conferma.json`): **13/13 PASS**.
    L'utente di prova è stato confermato dalla dashboard
    (`email_confirmed_at` 2026-12-10T16:47:15Z). Sign-in API ora riesce
    (HTTP 200; prima: 400 "Email not confirmed"). Sessione impostata
    nello storage del browser (formato supabase-js) e app ricaricata:
    l'effect di boot rileva la sessione, `ensureStreamixProfile` fa
    l'upsert, Impostazioni mostra "Account confermato" + email e NON
    mostra più "Crea account Streamix"; sessione persistita in
    localStorage dopo la ricarica. Riga `profiles` verificata via
    PostgREST con il token dell'utente: id = UID, display_name
    "Utente Prova B4". Guest/login IPTV invariati (Serie TV, nessuna
    modale login). Zero errori console, zero richieste fallite.
    Screenshot: `~/workspace/fase4-b4/07-conferma.png.png`.
    L'utente di prova NON è stato eliminato: pronto per l'eliminazione
    dalla dashboard (parent/browser).
- Da completare: eliminare l'utente di prova dalla dashboard dopo il
  test. Redirect URLs: per il test del click sul link reale serve
  allowlistare l'origine di test (`http://127.0.0.1:8899`) nelle
  Redirect URLs del progetto (solo URL minimi di test; produzione TBD
  in Fase 7).
- Stato: Blocco 4 IMPLEMENTATO e verificato in locale; verifica live
  PARZIALE ma con il flusso principale provato (signup → stato attesa →
  utente non confermato → conferma dashboard → sessione attiva + riga
  profiles, run 6: 18/21, run 7: 13/13). Restano: reinvio, duplicato,
  password debole (rate limiter), eliminazione utente di prova, click
  sul link in casella reale (non provabile con indirizzo fittizio).
    placeholder, quindi l'attesa "modale aperta" su 'Almeno 8 caratteri'
    non poteva mai passare — ora attesa su
    `input[placeholder="Almeno 8 caratteri"]` (come espressione stringa,
    vedi sopra).
- Da completare (verifica live in corso): signup di un account di prova
  `fase4-b4-test-*@example.com`, stato "Controlla la tua email", reinvio,
  duplicato ("Esiste già un account"), signin utente non confermato
  rifiutato con "Email not confirmed", guest invariato; conferma
  dashboard + sessione attiva + riga `profiles` VERIFICATI (run 7,
  13/13); resta da eliminare l'utente di prova. Email `@example.com` non recapitata: il click sul
  link nella mail vera NON è provabile con questa casella — procedura per
  il test reale: casella vera, click sul link, verificare sessione attiva
  e riga `profiles` (documentare onestamente).

### Limiti noti
- Click sul link di conferma in una casella reale non provato (vedi
  sopra); gestione callback coperta da unit test (51) ma non end-to-end
  con link vero.
- Rate limit email del piano free: 3 signup con conferma ravvicinate
  possono esaurire il budget orario; la UI segnala "Troppi tentativi"
  in italiano.
- Stato: Blocco 4 IMPLEMENTATO e verificato in locale; verifica live
  PARZIALE con il flusso principale provato (signup → stato attesa →
  utente non confermato → conferma dashboard → sessione attiva + riga
  profiles, run 6: 18/21, run 7: 13/13). Restano: reinvio, duplicato,
  password debole (rate limiter), eliminazione utente di prova, click
  sul link in casella reale.

## Blocco 5 — Login/logout Streamix + sessione persistente (2026-12-10, verificato; resta solo il check UI utente non confermato)

- Servizio `streamixAuth.ts` esteso (sopra `supabaseClient`, Blocco 1):
  `signInStreamix` (password grant; errore chiaro in italiano se email
  non confermata — `needsConfirmation: true` — credenziali errate, rete
  assente, troppi tentativi), `signOutStreamix` (chiude SOLO la
  sessione Streamix: account IPTV, preferiti e cronologia locali
  intatti; "session missing" trattato come logout già avvenuto),
  `subscribeStreamixAuthChanges` (notifica SIGNED_IN / SIGNED_OUT /
  TOKEN_REFRESHED / INITIAL_SESSION con `StreamixSessionUser | null`),
  `validateSignInInput` (email valida + password non vuota; NESSUN
  minimo di 8 caratteri qui — la regola del Blocco 4 vale solo per le
  NUOVE registrazioni).
- Persistenza della sessione (supabase-js, default sul Web):
  `persistSession: true` salva la sessione in `localStorage`, chiave
  `sb-<project-ref>-auth-token` (access_token + refresh_token + user);
  `autoRefreshToken: true` rinnova l'access token (durata 3600 s)
  prima della scadenza con il refresh token (a lunga durata,
  configurabile nel progetto); la sessione sopravvive a ricarica e
  riavvio del browser finché il refresh token è valido. Documentato
  nel servizio e qui. La scadenza di 3600 s NON è stata attesa live:
  il rinnovo si verifica via grant `refresh_token` (vedi sotto).
- UI in `SettingsScreen.tsx` (nessuna nuova prop: login/logout passano
  dal servizio e lo stato in App si aggiorna da solo via ascolto):
  sezione "Account Streamix" con modulo di login (email, password con
  mostra/nascondi, errori di campo e di form, link "Non hai un
  account? Crea account" → modale del Blocco 4, link "Password
  dimenticata?" DISABILITATO con nota "Il recupero password arriva
  con il Blocco 6") quando non c'è sessione; card "Account confermato"
  + pulsante "Esci dall'account Streamix" + messaggio di avvenuta
  disconnessione quando c'è sessione. Se l'errore è "email non
  confermata", compare anche "Reinvia email di conferma" (Blocco 4).
- `App.tsx`: nuovo effect (solo Web + configurato, una volta) che
  sottoscrive i cambi di sessione: SIGNED_IN → upsert profilo +
  `setStreamixUser`; SIGNED_OUT → `setStreamixUser(null)`;
  TOKEN_REFRESHED / INITIAL_SESSION → riallinea l'utente. L'effect di
  boot del Blocco 4 (callback → profilo → sessione) è intatto.
  `LoginModal.tsx` e boot gate IPTV NON toccati.
- Test Vitest: nuovo file `streamixAuthSignIn.test.ts`, 24 test
  (validazione, sign-in successo/errori/rete/rate limit, sign-out,
  listener con eventi simulati, mapping errori). Totale 381/381,
  tsc pulito, export web OK (bundle con env reale incorporata).
- Verifica live (driver CDP `~/workspace/fase4-b5/cdp-b5.mjs`,
  risultati in `risultati-live.json`, run 3, 2026-12-10 ~18:10 CET):
  **13/13 asserzioni PASS** — sezione Account con modulo di login,
  validazione (email vuota), errore "Credenziali non valide." con
  utente inesistente e nessuna sessione in localStorage, zero errori
  console, zero richieste fallite impreviste. Nota di metodo: la
  navigazione via hash da sola non bastava a fidarsi (la voce
  "Impostazioni" è anche nella barra: il controllo va fatto sul
  contenuto "PERSONALIZZAZIONE", con fallback al click sulla voce di
  menu); il campo email della modale di registrazione e quello del
  modulo login hanno lo stesso placeholder: il driver usa l'ultimo
  input nel DOM per la modale.
- PENDENTE — utente non confermato in UI: il singolo tentativo di
  signup in UI ha preso 429 (rate limiter email ancora scarico, come
  al Blocco 4); già provato al Blocco 4 via API (400
  `email_not_confirmed`) e in unit (`needsConfirmation`). Nessun
  utente creato da questo tentativo, nessun gettone ulteriore speso.
- Verifica live completata (driver CDP `~/workspace/fase4-b5/cdp-b5.mjs`,
  risultati in `risultati-live.json`, run 4, 2026-12-10 ~18:09 CET):
  **23/23 asserzioni PASS** — oltre alle 13 della run 3: utente di prova
  confermato creato da dashboard (Auto Confirm, email fittizia
  `fase4-b5-test-1@gmail.com`): login → "Account confermato" + email
  visibile, sessione persistita in localStorage (access + refresh
  token); persistenza dopo reload senza nuovo login (token ancora
  presente); refresh token via API grant → nuovo access token (HTTP
  200); logout → messaggio "Sei uscito", modulo di login di nuovo
  visibile, nessuna sessione in localStorage, login IPTV ancora
  funzionante; zero errori console, zero richieste fallite impreviste
  (429 e 400 attesi esclusi).
- PENDENTE — utente non confermato in UI: il singolo tentativo di
  signup in UI ha preso 429 (rate limiter email ancora scarico, come
  al Blocco 4); già provato al Blocco 4 via API (400
  `email_not_confirmed`) e in unit (`needsConfirmation`). Nessun
  utente creato da questo tentativo, nessun gettone ulteriore speso.
- Pulizia: utente di prova `fase4-b5-test-1@gmail.com` eliminato via
  dashboard dopo la verifica; controllo SQL `count(*) ... like
  'fase4-b5-test-%'` = 0 alle 18:10 CET. Nessun altro utente toccato.
- Stato: Blocco 5 IMPLEMENTATO e verificato (test 381/381, tsc pulito,
  export web OK, live 23/23). Resta solo il check UI dell'utente non
  confermato (serve ricarica del rate limiter).

## Blocco 6 — Recupero password + cambio password (2026-12-10, verificato: live Parte 1 14/14, Parte 2 31/36, re-test recovery 18/18; resta solo il click sul link in casella reale)

- Servizio `streamixAuth.ts` esteso (sopra `supabaseClient`, Blocco 1):
  `requestStreamixPasswordReset` (resetPasswordForEmail con redirectTo
  = origine dell'app; anti-enumerazione: Supabase risponde successo
  anche per email non registrate e non invia nulla — la UI mostra
  SEMPRE il messaggio generico senza rivelare se l'email è
  registrata; solo errori veri — 429, rete, email malformata — tornano
  come errore), `validatePasswordResetEmail`,
  `validateNewPasswordInput` (nuova password min 8 caratteri come la
  registrazione, conferma uguale),
  `updateStreamixPassword` (cambio da sessione attiva: richiede la
  password ATTUALE e la verifica con re-login silenzioso prima di
  `updateUser` — Supabase non la richiederebbe, ma così chi trova il
  dispositivo sbloccato non può cambiare la password e bloccare fuori
  il proprietario; password attuale sbagliata → errore di campo e
  `updateUser` NON chiamato; la sessione corrente resta valida),
  `setStreamixRecoveryPassword` (impostazione da sessione di recovery:
  niente password attuale — il link È l'autenticazione; serve solo
  una sessione attiva).
- Callback di recovery: `parseAuthCallbackUrl` legge ora anche `type`
  (fragment o query); `handleStreamixAuthCallback` restituisce
  `isRecovery: true` quando il callback è un recovery e c'è una
  sessione di recovery attiva. Rilevamento in due modi: (a) flusso
  implicito: `type=recovery` nel fragment; (b) flusso PKCE (default di
  supabase-js): il link ha solo `?code=`, senza `type` — il recovery
  si riconosce dal claim `amr` = `recovery` nell'access token JWT
  (`isRecoveryAccessToken`, decodifica del payload in sola lettura;
  l'oggetto `User` di supabase-js NON espone `amr`: il claim sta solo
  nel JWT — primo tentativo con `user.amr` corretto dopo che `tsc` ha
  segnalato che la proprietà non esiste). Il recovery NON viene
  rilevato da una sessione persistente senza parametri nell'URL: chi
  chiude la schermata senza impostare la password può cambiarla dopo
  da Impostazioni e non viene disturbato a ogni avvio. Link di
  recovery scaduto → errore "Richiedine uno nuovo dalla schermata di
  accesso" (non di conferma email). Redirect URLs / Site URL NON
  toccati (decisioni di Giuseppe, Fase 7).
- UI: `StreamixPasswordResetModal` (modale "Recupera password" da
  "Password dimenticata?" nel modulo login: campo email, stato
  "Controlla la tua email" con messaggio generico anti-enumerazione);
  `StreamixSetPasswordModal` (modale unica per "Cambia password"
  — con password attuale — e "Imposta la nuova password" da recovery
  — senza password attuale; stato "Password aggiornata", chiudibile
  senza impostare la password). `SettingsScreen`: link "Password
  dimenticata?" ora attivo (nota Blocco 6 rimossa); pulsante "Cambia
  password" nella card account. `App.tsx`: se il boot rileva un
  callback di recovery (`isRecovery`), apre la modale recovery.
  `LoginModal.tsx` e boot gate IPTV NON toccati.
- Test Vitest: nuovo file `streamixAuthPassword.test.ts`, 45 test
  (validazione reset/nuova password, richiesta reset — successo,
  429, rete, anti-enumerazione — cambio password — successo con
  re-auth, password attuale sbagliata senza updateUser, senza
  sessione, errore updateUser — recovery — parsing `type=recovery`
  PKCE/implicito, JWT `amr` nei due formati, callback recovery in
  tutti i percorsi). Totale 426/426, tsc pulito, export web OK
  (bundle con env reale incorporata, contiene le nuove stringhe).
- Verifica live Parte 1 (driver CDP `~/workspace/fase4-b6/cdp-b6.mjs`,
  risultati in `risultati-live.json`, run 2, 2026-12-10 ~18:26 CET):
  **14/14 asserzioni PASS** — login Xtream di prova, callback
  recovery con token invalidi gestito senza crash (app avviata, nessuna
  modale, URL ripulito), link "Password dimenticata?" attivo con nota
  Blocco 6 sparita, modale recupero aperta, validazione email vuota e
  malformata, reset con email NON registrata → stesso messaggio
  generico e nessuna sessione creata, zero errori console, zero
  richieste fallite impreviste.
  - Nota infrastruttura (run 1 fallita, poi corretta): il backend di
    test rifiuta via proxy le destinazioni con IP privato (guardia
    SSRF di Fase 1, per disegno: "Destinazione IP non pubblica"),
    quindi il login al provider di prova locale (127.0.0.1:18899) NON
    può passare da `/api/proxy`; inoltre il backend era stato
    riavviato senza `ALLOWED_ORIGINS` per l'origine 8899 (403 Origin
    non autorizzata). Risolto: backend riavviato con
    `ALLOWED_ORIGINS=http://127.0.0.1:8899,http://localhost:8899,...`
    e driver che disattiva il toggle "Bypass CORS (Proxy Locale)"
    nella modale (connessione DIRETTA al provider, funzione
    dell'app). Resta una domanda aperta: come i login dei Blocchi 4-5
    siano passati dal proxy (stesso server.py, stessi 403 attesi) —
    nei loro risultati il login risultava sempre "sessione già
    attiva", quindi il primo login riuscito non è tracciato nei file
    rimasti; da approfondire solo se servirà ancora il proxy verso
    il provider locale. Per il Blocco 6 il login IPTV è solo setup.
- Verifica live Parte 2 (stesso driver, run 4, 2026-12-10 ~18:30 CET,
  utente di prova confermato `fase4-b6-test-1@gmail.com` creato da
  dashboard): **31/36 asserzioni PASS** — richiesta reset con email
  registrata → "Controlla la tua email" (email inviata, NESSUN 429
  questa volta); cambio password: password attuale sbagliata rifiutata,
  cambio riuscito, login con la nuova password OK, login con la vecchia
  rifiutato. Le 5 asserzioni fallite sono tutte a cascata dalla prima
  ("recovery: modale Imposta la nuova password aperta"): il driver
  navigava con `Page.navigate` verso `APP_URL#type=recovery`.
- Re-test recovery via URL (driver `~/workspace/fase4-b6/cdp-b6-recovery.mjs`,
  risultati in `risultati-recovery.json`, run 2, 2026-12-10 ~18:36 CET,
  **18/18 asserzioni PASS**, ZERO email inviate — sessione ottenuta via
  password grant API diretta e iniettata in localStorage, nessun
  endpoint email toccato): **artefatto del driver CONFERMATO, nessun bug
  dell'app**. Passo A (riproduzione): con navigazione solo-hash la modale
  NON si apre e l'hash viene normalizzato a `#/` — la navigazione che
  cambia solo il fragment non ricarica la pagina, l'effect di boot
  (che chiama `handleStreamixAuthCallback` una sola volta al mount) non
  riparte e il listener `hashchange` normalizza l'hash sconosciuto a
  `#/` (è lo stesso meccanismo che nella Parte 1 faceva passare
  l'asserzione "URL ripulito" con token invalidi). Passo B (caricamento
  VERO con `#type=recovery` presente all'avvio, via replaceState +
  Page.reload): la modale "Imposta la nuova password" SI apre, senza
  campo "Password attuale", URL ripulito, "Password aggiornata" dopo
  l'impostazione; poi logout, login con la nuova password riuscito,
  login con la password precedente rifiutato e nessuna sessione,
  guest/IPTV invariati, zero errori console, zero richieste fallite
  impreviste. Nota: nella run 1 del re-test la coda (logout/login)
  falliva perché dopo la chiusura della modale l'app è sulla home e
  "Esci"/modulo login vivono nelle Impostazioni — corretto nel driver
  con navigazione alle Impostazioni prima di ogni logout/login; la
  password era già stata cambiata davvero ("Password aggiornata"
  mostrata), quindi la run 2 ha usato come password corrente quella
  impostata nella run 1. Il percorso reale (click sul link in email)
  è un caricamento completo della pagina, quindi il flusso reale è
  coperto dal passo B; resta non provato solo il click in casella
  vera (vedi sotto).
- AVVISO SUPABASE BOUNCE (2026-12-10 ~18:32 CET): Supabase ha avvisato
  Giuseppe di un alto tasso di email rimbalzate sul progetto (invii di
  prova a indirizzi fittizi `@gmail.com` dei Blocchi 4-6) e minaccia di
  bloccare gli invii dal servizio email di default, dopodiché servirebbe
  un provider SMTP personalizzato. REGOLA: mai più invii email di test
  a indirizzi fittizi; i test dei flussi email futuri (conferma,
  recupero) richiedono una casella reale di Giuseppe. Decisione aperta:
  SMTP personalizzato per la produzione (Fase 7).
- PENDENTE — click sul link di recupero in una casella REALE: mai
  provato (indirizzi di prova fittizi `@gmail.com`, la mail rimbalza).
  Il driver verifica la modale recovery con sessione reale e segnale
  URL simulato, e il parsing in unit; il click vero sul link resta da
  provare con una casella vera (serve la decisione di Giuseppe) e
  richiede che l'origine di test sia in allowlist nelle Redirect URLs
  (non verificato: il redirect di test `http://127.0.0.1:8899` non è
  stato provato contro l'allowlist; NON modificare le impostazioni
  remote senza autorizzazione).
- Stato: Blocco 6 IMPLEMENTATO e verificato (test 426/426, tsc pulito,
  export web OK, live Parte 1 14/14, Parte 2 31/36, re-test recovery
  18/18 con artefatto del driver confermato). Utente di prova
  `fase4-b6-test-1@gmail.com` eliminato via dashboard dopo la verifica
  (controllo SQL `count(*) ... like 'fase4-b6-test-%'` = 0 alle 18:38
  CET). Resta solo il click sul link in casella reale (serve casella
  vera + decisione di Giuseppe).

## Blocco 7 — Profilo utente + eliminazione account (2026-12-10, verificato; resta la decisione sulla Edge Function)

- Profilo: nuovo `updateStreamixProfile` in `streamixAuth.ts`
  (validazione pura `validateDisplayName`: facoltativo, max 60 come
  alla registrazione): scrive il nome in `user_metadata`
  (`auth.updateUser`) E nella riga `profiles` (upsert), così restano
  coerenti; il nome vuoto cancella il nome (null in entrambi, la card
  mostra l'email). Se l'upsert fallisce dopo i metadati, l'esito è
  errore ma con `user` valorizzato: la riga viene riallineata al
  prossimo accesso da `ensureStreamixProfile` (che copia dai metadati).
- UI in `SettingsScreen.tsx`: nella card "Account confermato",
  "Modifica nome visualizzato" apre il campo in linea con
  Salva/Annulla, "Nome aggiornato." a conferma, errori in italiano.
  `App.tsx`: l'ascolto ora gestisce anche `USER_UPDATED` (emesso da
  `updateUser`), così il nuovo nome si riflette nella card senza
  ricaricare; `LoginModal.tsx` e boot gate IPTV NON toccati.
- Eliminazione account — punto delicato: il client supabase-js NON
  può cancellare il record `auth.users` (serve la Admin API con
  `service_role`, che non deve MAI stare nel frontend). Nuovo
  `deleteStreamixAccount`: cancella in ordine le righe dell'utente in
  `favorites`, `watch_history`, `profiles` (RLS owner-only, Blocco 3)
  e poi fa signOut. Se una cancellazione fallisce, l'operazione SI
  FERMA e non finge di aver cancellato tutto (esito con tabelle già
  svuotate, tabella fallita e sessione ancora attiva per riprovare);
  se il signOut fallisce dopo le cancellazioni, l'esito è errore con
  i dati comunque eliminati. UI: "Elimina account" → pannello di
  doppia conferma con spiegazione e checkbox "Ho capito che i miei
  dati cloud saranno eliminati definitivamente" ("Elimina
  definitivamente" disabilitato finché non è spuntata); dopo il
  successo, messaggio "Account Streamix eliminato" e ritorno al modulo
  di login. Il pannello dice chiaramente che il record di accesso
  resta finché non viene cancellato dalla dashboard (la cancellazione
  completa richiede la funzione server, non ancora attiva) e che
  rientrando si troverà un profilo vuoto. I dati IPTV locali (account,
  preferiti e cronologia su questo dispositivo) NON vengono toccati.
- Edge Function `supabase/functions/delete-account/index.ts` (Deno):
  verifica il JWT del chiamante (header Authorization, apikey della
  richiesta per `getUser`) e cancella `auth.users` con la Admin API
  (`service_role` solo da secret lato server); le righe in
  profiles/favorites/watch_history vengono rimosse in cascata (FK
  `on delete cascade`, Blocco 3). PRONTA MA NON DISTRIBUITA: deploy e
  secret remoti richiedono la decisione di Giuseppe; il client NON la
  invoca finché non è distribuita. Istruzioni di deploy nel file.
- Test Vitest: nuovo file `streamixAuthProfile.test.ts`, 19 test
  (validazione nome, aggiornamento profilo successo/errori/parziale,
  eliminazione successo/errori parziali per tabella/signOut, client
  null, senza sessione). Totale 445/445, tsc pulito, export web OK
  (bundle con env reale, contiene le nuove stringhe).
- Verifica live Parte 1 (driver CDP `~/workspace/fase4-b7/cdp-b7.mjs`,
  risultati in `risultati-live.json`, run 2, 2026-12-10 ~19:15 CET):
  **8/8 asserzioni PASS** — sezione Account visibile, modulo login in
  guest, NESSUN "Modifica nome"/"Elimina account" senza sessione,
  zero errori console, zero richieste fallite impreviste. Nota di
  metodo: la run 1 dava 6/8 (sezione Account assente) perché
  `apps/frontend/.env` era stato sovrascritto con la config di test
  di `fase4-b3` (chiavi `SUPABASE_URL`/`SUPABASE_PUBLISHABLE_KEY`,
  non `EXPO_PUBLIC_*`): l'export non incorporava la config e l'app
  restava in guest senza sezione Account. Ricreato il `.env` con
  chiavi `EXPO_PUBLIC_SUPABASE_URL`/`EXPO_PUBLIC_SUPABASE_ANON_KEY`
  (valori da `fase4-b3/.env`), re-export, run 2 8/8. Il `.env` è
  gitignored e va rimosso quando non serve più.
- Verifica live Parte 2 (driver CDP `~/workspace/fase4-b7/cdp-b7.mjs`,
  risultati in `risultati-live.json`, run 3, 2026-12-10 ~19:17 CET):
  **36/36 asserzioni PASS** (8 della Parte 1 + 28 nuove) — login utente
  confermato creato da dashboard (Auto Confirm); modifica nome:
  "Nome aggiornato.", card con il nuovo nome, riga `profiles`
  aggiornata via PostgREST (`display_name` = "Utente Prova B7");
  nome vuoto → riga a null e card con l'email; persistenza dopo
  reload; seed 2 righe favorites + 1 watch_history via API;
  eliminazione: pulsante disabilitato senza checkbox, poi "Account
  Streamix eliminato", modulo login di nuovo visibile, sessione
  rimossa, conteggi via PostgREST favorites 0, watch_history 0,
  profiles 0; guest/IPTV invariati; zero errori console, zero
  richieste fallite impreviste. ZERO email inviate in questo blocco.
- Pulizia: utente di prova `fase4-b7-test-1@gmail.com` eliminato via
  dashboard dopo la verifica; controllo SQL `count(*) ... like
  'fase4-b7-test-%'` = 0 alle 19:18 CET. Nessun altro utente toccato.
- Stato: Blocco 7 IMPLEMENTATO e verificato (test 445/445, tsc pulito,
  export web OK, live 36/36). Resta la decisione aperta sulla
  distribuzione della Edge Function `delete-account` (serve per la
  cancellazione completa del record auth).

## Blocco 8 — Sincronizzazione preferiti + cronologia (2026-12-10, verificato; restano le decisioni su sync per-utente e last-write-wins)

- Nuovo motore `src/services/syncService.ts` (`StreamixSyncEngine`,
  una istanza in `App.tsx`): attivo SOLO con sessione Streamix; in
  guest non parte nessuna chiamata e l'app resta identica a prima.
  Sync completa (download + upload, merge last-write-wins su
  `updatedAt`) al login, al rilevamento della sessione all'avvio e da
  "Sincronizza ora" (forzata); sync con debounce (~3 s, intervallo
  minimo 10 s tra automatiche) dopo ogni modifica locale (preferito
  aggiunto/rimosso, posizione salvata, voce di cronologia rimossa).
  Offline: i dati locali restano intatti, la sync fallisce con stato
  'offline'/'error' e viene ritentata al ritorno della rete (listener
  `online`), al prossimo login o con "Sincronizza ora". Le scritture
  remote avvengono PRIMA di quelle locali (se falliscono, i locali
  restano intatti); ogni upload passa la guardia `isSyncSafePayload`
  (Blocco 2). Stato persistente per utente in AsyncStorage
  (`iptv_v2_sync_<userId>`): `lastSyncAt`, chiavi viste in remoto,
  `updatedAt` stabili dei preferiti, tombstone (30 giorni).
- Merge last-write-wins (`mergeSyncTable`, pura e testata): a parità
  di `updatedAt` vince il locale (nessuna scrittura). Cancellazioni
  come tombstone (chiave + istante) propagate in cloud; una riga
  cancellata su un altro dispositivo sparisce anche qui; una
  cancellazione NON resuscita (tombstone 30 giorni). Una cancellazione
  fatta da OSPITE non viene propagata (niente tombstone senza utente):
  al login successivo la riga torna dal cloud.
- Risoluzione delle shell scaricate contro il catalogo locale
  (titolo + tipo normalizzati): il preferito torna un oggetto locale
  completo se il contenuto esiste sul dispositivo, altrimenti resta
  una shell (titolo visibile, non riproducibile finché il catalogo
  non lo contiene). La cronologia di serie scaricata mostra titolo e
  posizione; la ripresa richiede di aprire l'episodio dalla serie
  (l'oggetto episodio non è sincronizzabile).
- I 5 disallineamenti Blocco 2/3 risolti, SOLO lato app (migration e
  schema remoto NON toccati):
  1. `updatedAt` epoch ms ↔ `updated_at` timestamptz: `epochMsToIso`
     in upload, `isoToEpochMs` in download; niente trigger server.
  2. `categoryId` senza colonna SQL: scartata in upload, resta solo
     locale.
  3. `series_name`/`season`/`episode` in `favorites`: si popola SOLO
     `series_name` per i preferiti di serie (il titolo È il nome della
     serie, non un dato inventato); `season`/`episode` restano NULL
     (il preferito è dell'intera serie).
  4. Numerici SQL vs interi TS: interi (floor) in upload, `Number()`
     + clamp in download; `key` ↔ `content_key` in entrambe le
     direzioni (disallineamento 5); `user_id` passato a parte in
     upload (è l'owner, imposto dalla sessione).
- UI: sezione "Sincronizzazione" in `SettingsScreen.tsx` (solo con
  sessione; assente in guest) con stato in italiano (`Sincronizzato ·
  HH:MM`, `Sincronizzazione in corso…`, `Non sincronizzato — offline`,
  `Errore di sincronizzazione, riprovo al prossimo avvio`) e pulsante
  "Sincronizza ora" (disabilitato durante la sync). Props propagate
  in `DesktopApp.tsx` e `MobileApp.tsx`. `storage.ts`: nuovi
  `setFavorites`/`setHistory` (scrittura intera lista per applicare
  il merge). `App.tsx`: sync al login/avvio, debounce dopo le
  modifiche locali, tombstone alle rimozioni, risoluzione delle shell
  quando arriva il catalogo completo.
- Test Vitest: nuovi `syncService.test.ts` e `syncModelSql.test.ts`
  (merge, risoluzione shell, motore con client fittizio, mapper
  SQL). Totale **492/492**, tsc pulito, export web OK.

### Diagnosi e fix della Parte 2 live (2026-12-10)

- Prima run (driver CDP `~/workspace/fase4-b8/cdp-b8.mjs`, due profili
  Chromium A/B, utente confermato da dashboard): **27/48 PASS**.
  Diagnosi, fallimento per fallimento:
  1. **Login Streamix in A fallito, in B riuscito** — ARTEFATTO DEL
     DRIVER, non bug dell'app: dopo la riproduzione da ospite il
     driver cliccava "Chiudi player", ma il pulsante esiste solo con
     i controlli visibili (auto-hide dopo 2,8 s di riproduzione), così
     il player restava aperto sopra tutta la UI e il click su "Accedi"
     non inviava nulla (zero richieste `/auth/v1/token`, zero errori
     console, nessun token). Confermato da un probe dedicato
     (`probe-b8.mjs`, `probe2-b8.mjs`): pulsante assente dopo 4 s di
     riproduzione, login fallito con player aperto, login riuscito
     dopo la chiusura con Esc. Fix driver: chiusura del player con
     Esc (`closePlayer()`, con fallback mouse-move + X) e retry del
     login con verifica del token.
  2. **Cronologia di B non in cloud dopo "Sincronizza ora"** — BUG
     REALE DELL'APP (non race): B scaricava la posizione 26 s come
     shell (id = chiave contenuto) e poi, riproducendo, salvava 40 s
     come voce reale (id = ID provider): in locale restavano DUE voci
     con la STESSA chiave e la mappa di merge teneva l'ultima in
     ordine di array (la shell stantia), così la posizione nuova non
     saliva mai (cloud fermo a 26 s). Fix minimo in `syncService.ts`:
     nella costruzione delle mappe locali vince la voce con
     `updatedAt` maggiore per chiave; in `applyFavoriteDownloads` /
     `applyHistoryDownloads` le occorrenze duplicate della stessa
     chiave si scartano (la prima in ordine, la più recente, vale).
     Test di regressione aggiunto (`chiave duplicata in locale...`:
     fallisce senza il fix, passa con il fix). Nella stessa run
     emerse anche la **race di `syncNow`**: l'attesa sul testo
     "Sincronizzato" scattava sul valore vecchio della sync
     precedente — fix driver: attesa di una transizione reale
     ("in corso" → "Sincronizzato") e polling PostgREST/locale con
     retry per i check sugli effetti.
  3. **Contraddizioni apparenti** (preferito "ri-aggiunto" FAIL ma
     "ancora in locale" PASS; "sparito dopo sync" FAIL ma "sparito in
     locale" PASS; "cancellato in cloud 0 righe" PASS vacuamente) —
     tutte spiegate dalla stessa cascata: il player aperto impediva
     i click in A (la rimozione in 3d non era mai avvenuta in locale,
     quindi la ri-aggiunta offline non trovava il pulsante "Aggiungi")
     e la race di `syncNow` faceva controllare la UI di B prima che
     la sync vera finisse. Fix driver: verifica dell'effetto locale
     dopo ogni click, pre-check NON VACUO prima della cancellazione
     (righe >= 1 in cloud), ri-navigazione della tab dopo la sync.
     In più, lato app, l'hook `onSyncRun` (vedi sotto) ricarica le
     liste quando una sync scarica o cancella in locale.
  4. **Stato offline vuoto in A** — due cause, entrambe lato test:
     A non era loggato (cascata dal punto 1), quindi la sezione sync
     non esisteva proprio in guest (corretto per disegno); e il
     getter del driver cercava un testo che inizia per "Sincronizz",
     mentre il testo offline è "Non sincronizzato — offline". Fix
     driver: getter sullo stato esatto + test offline con profilo
     loggato. In più è emerso un **BUG REALE DELL'APP**: con
     supabase.co bloccato lo stato era 'error' invece di 'offline',
     perché supabase-js converte i fallimenti di rete in un oggetto
     errore semplice (`{ message: "TypeError: Failed to fetch", ... }`,
     non `instanceof Error`) e `isNetworkSyncError` leggeva solo
     `e.message` per gli `Error` (`String(e)` = "[object Object]").
     Fix minimo in `syncService.ts`: si leggono `message` e `details`
     anche dagli oggetti errore semplici (test aggiunto).
  5. **"Nessuna chiamata Supabase dopo logout" (40 → 42)** —
     ARTEFATTO DEL DRIVER: le 2 richieste erano la chiamata di logout
     stessa (OPTIONS + POST `/auth/v1/logout`), contata perché il
     conteggio partiva prima del logout. Fix driver: conteggio dopo
     il logout completato (verificato: prima=42 dopo=42).
- Altro fix app (gap reale, non osservato come fallimento ma trovato
  leggendo il codice): le sync con debounce che scaricano voci da un
  altro dispositivo non ricaricavano le liste in App (solo le sync
  manuali lo facevano). Nuovo hook `onSyncRun` nel motore, chiamato a
  fine di ogni sync: App ricarica preferiti/cronologia quando il
  riepilogo ha download o cancellazioni locali (test aggiunto).
- Verifica live finale (run 3, 2026-12-10 ~20:10 CET, cloud ripulito
  prima: favorites 0, watch_history 0): **50/50 asserzioni PASS** —
  login A e B, upload guest (preferito + posizione 15 s) in cloud,
  download in B (Preferiti + "Continua a guardare"), A a 25 s in
  cloud, B a 40 s in cloud (current_time=40), conflitto risolto in A
  (40 s, vince la più recente), cancellazione propagata A → B
  (righe 0, pre-check non vacuo), offline in A (dati intatti, stato
  "Non sincronizzato — offline", 0 righe in cloud), ritorno rete
  (preferito in cloud), logout in A (dati intatti, 0 chiamate dopo il
  logout); zero errori console, zero richieste fallite impreviste.
  ZERO email inviate in questo blocco.
- La sincronizzazione funziona davvero end-to-end tra due dispositivi
  (due profili Chromium, stesso utente Streamix, stesso account IPTV):
  upload, download, conflitto last-write-wins, propagazione delle
  cancellazioni, offline con retry, logout pulito.
- Limiti (documentati, non nascosti): sync PER UTENTE (non per
  provider): i preferiti di provider diversi si mescolano in un'unica
  lista, riproducibili solo con l'account IPTV giusto collegato. Le
  shell scaricate restano visibili con titolo ma non riproducibili se
  il catalogo locale non contiene il contenuto. La cronologia di serie
  scaricata richiede di aprire l'episodio dalla serie per la ripresa.
  Cancellazione da ospite non propagata (la riga torna dal cloud al
  login). Tombstone 30 giorni: un dispositivo offline più di 30 giorni
  dopo una cancellazione può rivedere la riga.
- Decisioni da confermare con Giuseppe (proposte, NON decise
  esplicitamente): sync per-utente (preferiti di provider diversi
  nella stessa lista) e in caso di conflitto vince la modifica più
  recente (last-write-wins).
- Stato: Blocco 8 IMPLEMENTATO e verificato (test 492/492, tsc
  pulito, export web OK, live Parte 1 10/10, Parte 2 50/50 dopo
  diagnosi e fix). Utente di prova `fase4-b8-test-1@gmail.com`
  eliminato via dashboard dopo la verifica; controllo SQL `count(*)
  ... like 'fase4-b8-test-%'` = 0 alle 20:13 CET.

## Blocco 9 — Errori e stati auth (2026-12-10, verificato)

Audit dei percorsi di errore/stato dell'account Streamix (Blocchi
4-8), fatto leggendo il codice esistente prima di correggere:

- BUCO 1 — `mapAuthError` non mappava gli errori di sessione
  scaduta: "Invalid Refresh Token", "JWT expired", "session expired",
  "User from sub claim in JWT does not exist", codici
  `refresh_token_not_found` / `session_expired` → cadevano nel
  generico "Si è verificato un errore. Riprova." senza dire
  all'utente di rientrare.
- BUCO 2 — `mapAuthError` leggeva solo `message`, non `code` e
  `status` degli errori GoTrue: i 429 con codice
  `over_email_send_rate_limit` / `over_request_rate_limit` e il
  messaggio di cooldown del reinvio ("For security purposes, you can
  only request this once every 60 seconds") non venivano riconosciuti
  come rate limit.
- BUCO 3 — Sessione scaduta/non valida all'avvio: SILENT.
  `handleStreamixAuthCallback` restituiva `sessionUser: null` e
  l'app andava in guest senza spiegare niente (l'utente poteva
  pensare di essere stato disconnesso o che l'account fosse sparito).
  Lo stesso all'avvio offline con sessione salvata: guest silenzioso.
- BUCO 4 — SIGNED_OUT a sessione attiva (refresh fallito durante
  l'uso, token revocato): l'ascolto in App lo trattava come un
  logout volontario, senza alcun avviso.
- BUCO 5 — Errori del callback all'avvio (link di conferma/recovery
  scaduto) ignorati: `result.error` di
  `handleStreamixAuthCallback` non veniva mai mostrato in App.
- VERIFICATO OK — offline nei form: login/registrazione/recupero
  con rete assente mappano già in "Connessione non disponibile.
  Controlla la rete e riprova." (test in unit); email non
  confermata: messaggio + "Reinvia email di conferma" nel login e
  nella modale di registrazione; 429: mappato nei messaggi comuni;
  nessun messaggio tecnico trapelato in UI (il `message` grezzo
  della sync non viene renderizzato; modali e Impostazioni mostrano
  solo errori già mappati).
- NOTO, NON CORRETTO QUI — se l'upsert in `profiles` fallisce al
  login (es. offline), nessun messaggio dedicato: la riga viene
  riallineata al prossimo accesso (comportamento documentato al
  Blocco 7) e l'indicatore sync mostra comunque lo stato offline.

Correzioni applicate (solo frontend, nessun commit):

- `streamixAuth.ts`: `mapAuthError` ora legge `message` + `code` +
  `status`, mappa la sessione scaduta (prima del controllo link
  scaduto; \"Token has expired or is invalid\" resta sul messaggio
  link), mappa status 429 / codici `rate_limit` / cooldown reinvio
  su \"Troppi tentativi. Aspetta qualche minuto e riprova.\", mappa
  timeout/abort sul messaggio di connessione; nuovo helper
  `isNetworkAuthError` (legge `message`/`details` anche su oggetti
  semplici); nuovo `hasStoredStreamixSession()` (chiavi
  `sb-*-auth-token` in localStorage); costanti
  `STREAMIX_SESSION_EXPIRED_MESSAGE` e
  `STREAMIX_SESSION_OFFLINE_MESSAGE`; nuovo tipo
  `StreamixSessionNotice` (`expired` | `offline` |
  `callback-error`) e `StreamixBootSessionStatus` (`active` |
  `none` | `expired` | `offline`) restituito come `sessionStatus`
  da `handleStreamixAuthCallback`; flag di logout volontario
  (`markVoluntaryStreamixSignOut` /
  `consumeVoluntaryStreamixSignOut`, impostato in
  `signOutStreamix`) per distinguere il SIGNED_OUT inatteso da
  quello volontario.
- `App.tsx`: nuovo stato `streamixSessionNotice`; l'effect di boot
  mostra l'avviso per `sessionStatus` `expired`/`offline` e per
  `result.error` (errore callback); il listener azzera l'avviso su
  SIGNED_IN e mostra l'avviso scaduta su SIGNED_OUT inatteso con
  sessione precedente; banner non bloccante chiudibile (riusa gli
  stili del banner backend) passato a entrambi gli shell.
- `SettingsScreen.tsx` (+ `DesktopApp.tsx`, `MobileApp.tsx`):
  nuove prop `streamixSessionNotice` /
  `onDismissStreamixSessionNotice`; box ambra con messaggio e X
  nella sezione Account (ramo guest).
- Nuovo test `streamixAuthSessionStates.test.ts` (31 test):
  mapping sessione scaduta, rate limit (status 429, codici,
  cooldown), rete/timeout, sweep \"nessun messaggio tecnico\",
  `isNetworkAuthError`, `hasStoredStreamixSession`,
  `sessionStatus`, flag logout volontario, testi degli avvisi.
- Verifica codice: `npm test` 523/523 (27 file), `npx tsc
  --noEmit` pulito, `git diff --check` pulito, export web OK.

Verifica live — Parte 1 (senza utente confermato), driver
`~/workspace/fase4-b9/cdp-b9.mjs`, esito
`~/workspace/fase4-b9/risultati-live.json`:

- Prima esecuzione 13/20; diagnosi e fix (nessuna modifica al
  codice app, solo bundle e driver):
  1. Bundle servito STALE: l'export precedeva la correzione
     snapshot in `handleStreamixAuthCallback`
     (`hadStoredSession` catturato a inizio funzione, prima di
     ogni `await`, perché supabase-js può rimuovere il token
     invalido da localStorage durante il recupero automatico
     prima che `getSession()` ritorni). Riesportato; bundle
     verificato con le stringhe degli avvisi.
  2. Preferito di controllo non salvato + login offline senza
     messaggio: artefatti del driver — la modale dettaglio serie
     copriva la lista e i click cadevano sulla modale (stessa
     lezione del Blocco 8). Ora il preferito si aggiunge
     direttamente dalla lista serie, come al Blocco 8.
  3. `console.error` \"AuthApiError: Refresh token is not
     valid\": log INTERNO di supabase-js (GoTrueClient: il suo
     auto-refresh stampa l'errore quando il refresh token è
     invalido, codice `invalid_grant`, fuori dalla sua lista di
     casi \"warn\"). L'app non lo stampa: mostra il proprio
     avviso italiano e non logga l'errore. Escluso
     dall'asserzione zero-errori con questa motivazione.
  4. Avviso boot offline assente: supabase-js ritenta il refresh
     in backoff fino a 30 s (`AUTO_REFRESH_TICK_DURATION_MS`)
     prima di arrendersi; solo allora `getSession()` ritorna
     l'errore di rete. Il timeout del driver (20 s) era troppo
     corto; portato a 45 s. Comportamento della libreria, non
     bug dell'app (l'avviso arriva, dopo ~30 s).
- Seconda esecuzione **21/21 PASS**: login Xtream, sezione
  Account, login offline → \"Connessione non disponibile\",
  nessuna sessione creata, modulo ancora visibile (retry);
  token manomesso → banner \"La sessione Streamix è scaduta\",
  IPTV funzionante, avviso anche in Account, nessuna sessione,
  dati locali intatti (preferito presente); boot offline →
  avviso \"sessione non è stata ripristinata\"; callback link
  scaduto → avviso; dismiss con \"Chiudi\"; nessun messaggio
  tecnico; zero errori console (escluso il log interno di cui
  sopra); zero richieste fallite impreviste.

Verifica live — Parte 2 (run 3, 2026-12-10 ~20:44 CET, utente
confermato creato da dashboard): **9/9 asserzioni PASS** — login
reale → token manomesso → banner scaduta dopo reload (IPTV
funzionante, dati locali intatti) → nuovo login riuscito (avviso
sparito) → logout volontario SENZA avviso di scadenza. Totale live
Blocco 9: **30/30** (Parte 1 21/21 + Parte 2 9/9). Pulizia: utente
di prova `fase4-b9-test-1@gmail.com` eliminato via dashboard dopo
la verifica; controllo SQL `count(*) ... like 'fase4-b9-test-%'`
= 0 alle 20:44 CET. Nessun altro utente toccato.

Limiti (come da compito): 429 coperto in unit e al Blocco 4
(screenshot + unit), non forzato live; email non confermata
coperta dalla prova API del Blocco 4 (400
`email_not_confirmed`) + unit — il test live in UI richiede la
casella reale di Giuseppe (decisione sua, in sospeso dal Blocco
4); SIGNED_OUT a sessione attiva coperto in unit tramite flag
volontario, non live.

## Blocco 10 — Chiusura Fase 4 (2026-12-10, verificato)

- Verifica FINALE rifatta da zero (come la chiusura della Fase 3):
  test frontend **523/523** (27 file), test backend **58/58**
  (`python3 -m unittest discover -s services/backend/tests`; la riga
  `[Worker Error] start failed` in output è rumore atteso del test
  `test_hls_concurrency.py:172`, che inietta `OSError('start failed')`
  per verificare la gestione dell'errore), `npx tsc --noEmit` pulito,
  Expo Web export OK (bundle con env reale incorporata, verificato con
  grep del ref progetto).
- Documentazione di sicurezza: nuovo `docs/SECURITY_FASE4.md` (cosa
  NON va mai sul cloud, schema+RLS, chiavi, account opzionale, resti
  aperti). Ogni affermazione verificata contro codice/schema reale
  (12 policy contate nella migration, `isSyncSafePayload` applicato
  prima dell'upload in `syncService.ts:829`, `git grep` per
  `service_role` e chiavi reali: solo commenti/divieti, funzione
  Edge lato server e valori fittizi nei test).
- Verifica live finale (driver CDP `~/workspace/fase4-b10/cdp-b10.mjs`,
  risultati in `risultati-live.json`): **Parte 1 15/15 PASS** — boot
  gate (modale login IPTV per prima), login Xtream, cataloghi,
  riproduzione episodio oltre 5 s, preferito locale, NESSUNA chiamata
  Supabase da guest, NESSUNO stato sync, sezione Account con modulo
  login, nessun messaggio tecnico, zero errori console, zero richieste
  fallite. **Parte 2 12/12 PASS** (run 2, 2026-12-10 ~21:01 CET,
  utente confermato creato da dashboard) — login Streamix, sezione
  Account completa (email, modifica nome, cambio password, elimina
  account, stato sync), preferito in cloud dopo login (1 riga via
  PostgREST), logout con preferiti locali intatti e modulo login di
  nuovo visibile. **Totale live Blocco 10: 27/27.** Nota: la run 1
  dava 26/27 per un artefatto del driver (la baseline delle chiamate
  Supabase veniva presa PRIMA del logout, che da solo fa 2 chiamate
  OPTIONS + POST /auth/v1/logout — stessa lezione del Blocco 8);
  corretto prendendo la baseline dopo il logout completato e
  registrando le richieste: dopo il logout 0 nuove chiamate (12 → 12),
  le ultime 3 sono upsert favorites pre-logout + OPTIONS/POST logout.
  Pulizia: utente di prova `fase4-b10-test-1@gmail.com` eliminato via
  dashboard dopo la verifica; controllo SQL `count(*) ... like
  'fase4-b10-test-%'` = 0 alle 21:02 CET. Nessun altro utente
  toccato.
- Pulizie: file temporaneo `apps/frontend/.env` RIMOSSO (era gitignored,
  serviva solo per gli export di verifica; nessun test ne dipende —
  i test impostano `process.env` da sé; suite rieseguita dopo la
  rimozione: 523/523, tsc pulito). `.env.example` confermato con
  valori Supabase vuoti. Grep segreti su file tracciati: nessun JWT
  reale, nessuna password, nessun `.env` tracciato.

## Chiusura della Fase 4

**Stato dei 10 blocchi (tutti su `main` tranne il Blocco 10, in
chiusura):** 1 client+guardia guest, 2 modello sync, 3 schema+RLS
(applicato e verificato 24/24), 4 registrazione+conferma email,
5 login/logout+persistenza, 6 recupero/cambio password, 7 profilo+
eliminazione, 8 sync preferiti+cronologia (50/50 live dopo diagnosi
e fix di 2 bug reali), 9 errori/stati auth, 10 chiusura (questo
blocco).

**Criterio di completamento (gap 2026-12-09) — verificato voce per
voce:**
- Account testati: registrazione, login, logout, conferma,
  recupero/cambio password, profilo, eliminazione dati cloud —
  verificati live ai Blocchi 4-9 (totale ~260 asserzioni live) e
  rifatti in fumo al Blocco 10. Resta non provato solo il click sui
  link email in casella reale (serve casella vera di Giuseppe).
- Sincronizzazione verificata: upload/download, merge
  last-write-wins, cancellazioni propagate, offline con retry, due
  dispositivi (Blocco 8, 50/50).
- Sicurezza documentata: `docs/SECURITY_FASE4.md` (vedi sopra).

**Numeri finali:** test frontend 523/523 (27 file, +249 dalla
chiusura della Fase 3), test backend 58/58, tsc pulito, export web
OK, fumo live Parte 1 15/15 + Parte 2 12/12 (totale Blocco 10:
27/27).

**Limiti noti (non nascosti):**
- Click sui link di conferma/recupero in casella reale mai provato;
  redirect di test non in allowlist; redirect di produzione TBD
  (Fase 7).
- Rate limiter email (piano free, ~1/ora): reinvio, duplicato e
  password debole da riprovare dopo ricarica, solo con casella reale.
- Edge Function `delete-account` pronta ma NON distribuita: la
  cancellazione completa del record auth richiede il deploy (o la
  dashboard).
- Avviso Supabase bounce (2026-12-10): mai più email di test a
  indirizzi fittizi; SMTP personalizzato da decidere (Fase 7).
- Sync per-utente e last-write-wins: proposte implementate, non
  decisioni esplicite di Giuseppe. Tombstone 30 giorni; cancellazione
  da ospite non propagata.
- Password IPTV in chiaro in locale: decisione aperta dalla Fase 2,
  fuori ambito Fase 4.

**Decisioni aperte (per Giuseppe, nessuna risposta inventata):**
SMTP personalizzato, deploy Edge Function `delete-account`, casella
reale per i test email, redirect di produzione, sync per-utente vs
per-provider, conflitti last-write-wins vs scelta utente, piano
Supabase.

**Fuori ambito (resta per le fasi successive):** player nativo,
motore Rust (Fase 5), collaudo multipiattaforma (Fase 6), release e
deploy (Fase 7, solo con approvazione di Giuseppe).
