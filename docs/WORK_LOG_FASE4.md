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
| Registrazione utenti | ❌ Assente |
| Login (Streamix) | ❌ Assente |
| Logout (Streamix) | ❌ Assente |
| Conferma email | ❌ Assente |
| Recupero password | ❌ Assente |
| Gestione sessioni | ❌ Assente |
| Profili utente | ❌ Assente |
| Sincronizzazione tra dispositivi | ❌ Assente |
| Dati utente | ⚠️ Parziale (solo in locale: preferiti, cronologia, impostazioni) |
| Sicurezza | ⚠️ Parziale (confine documentato, non implementato) |
| Policy RLS | ❌ Assente |
| Gestione errori (auth) | ❌ Assente |
| Client Supabase | ❌ Assente (nessuna dipendenza) |

Verdetto: **0 attività complete su 12.** La Fase 4 parte da zero sul piano
funzionale; esiste solo il confine documentato (cosa NON deve andare in
cloud) e il modello dati locale (preferiti/cronologia con `updatedAt`).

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

## Chiusura della Fase 4

_(da compilare al Blocco 10: verifica finale, criterio di completamento
— account testati, sincronizzazione verificata, sicurezza documentata —
limiti noti e fuori ambito.)_
