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

## Chiusura della Fase 4

_(da compilare al Blocco 10: verifica finale, criterio di completamento
— account testati, sincronizzazione verificata, sicurezza documentata —
limiti noti e fuori ambito.)_
