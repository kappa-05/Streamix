# Sicurezza — Fase 4 (Supabase e account cloud)

Documento di chiusura della Fase 4 (2026-12-10). Ogni affermazione è
verificata contro il codice e lo schema reale del progetto; dove una
verifica è solo in unit test o resta aperta, è scritto esplicitamente.

## 1. Cosa NON va mai sul cloud

Questi dati restano solo in locale (AsyncStorage/localStorage) e non
vengono mai inviati a Supabase, in nessuna operazione:

- credenziali IPTV (host, username, password Xtream Codes);
- URL M3U completi;
- `rawItem` (l'oggetto intero del catalogo, che può contenere URL con
  credenziali);
- cache dei cataloghi;
- dati temporanei di riproduzione (sessioni, segmenti, buffer).

Applicazione: `apps/frontend/src/services/syncModel.ts` definisce
`FORBIDDEN_SYNC_FIELDS` (`rawItem`, `accountId`, `password`, `host`,
`username`, `m3uUrl`, `streamId`, `direct_source`, `stream_url`, `token`,
`service_role`) e `findForbiddenSyncData`/`isSyncSafePayload`; il
servizio di sync (`syncService.ts:829`) rifiuta l'upload se il payload
non è sicuro. I tipi sincronizzabili (`SyncableFavorite`,
`SyncableHistory`) contengono solo titolo, tipo, chiave contenuto e
posizione — mai i campi sopra. Copertura: 523 test frontend (totale
a chiusura Fase 4), inclusi test di sanitizzazione del payload.

## 2. Schema e RLS

File: `supabase/migrations/0001_fase4_schema.sql` (applicata il
2026-12-10, verificata con 2 utenti di prova: 24/24 asserzioni RLS).

- 3 tabelle: `profiles` (id = `auth.uid()`, display name), `favorites`,
  `watch_history`. Nessuna colonna per credenziali, URL M3U, `rawItem`
  o id account IPTV locale.
- RLS attiva sulle 3 tabelle.
- 12 policy owner-only (4 per tabella: SELECT/INSERT/UPDATE/DELETE):
  `auth.uid() = id` per `profiles`, `auth.uid() = user_id` per
  `favorites` e `watch_history`. Un utente non legge, scrive, modifica
  né cancella le righe di un altro; l'anonimo riceve 401.
- Permessi: `REVOKE ALL` da `anon` e `authenticated`, poi `GRANT
  SELECT, INSERT, UPDATE, DELETE` solo a `authenticated`.
- Unicità `(user_id, content_key)` su preferiti e cronologia; la
  chiave di merge last-write-wins è `updated_at` (scritta dal client).

## 3. Chiavi

- Nel frontend c'è solo la **Publishable key** (`anon`): è pubblica
  per disegno di Supabase e viene incorporata nel bundle web con
  `EXPO_PUBLIC_SUPABASE_ANON_KEY`. Da sola non basta ad accedere ai
  dati di altri utenti: le policy RLS la vincolano a `auth.uid()`.
- La **Secret key (`service_role`) non compare mai nel frontend**:
  verificato con `git grep` su tutto il repo — compare solo in
  commenti/documentazione (come divieto) e nella Edge Function
  `delete-account`, che la legge da secret lato server
  (`Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")`) e non viene distribuita
  (vedi §6). Nessun valore di chiave reale è committato: `git grep`
  non trova JWT reali né `.env` tracciati (i file `.env` sono
  gitignored; `.env.example` ha i valori vuoti).
- Le credenziali IPTV restano in chiaro in locale (decisione aperta
  dalla Fase 2, fuori ambito Fase 4): la Fase 4 non la risolve e non
  la peggiora — quei dati non toccano mai Supabase.

## 4. Account opzionale, guest come default

- "Il player IPTV deve rimanere utilizzabile anche senza account
  Streamix." Senza configurazione Supabase non viene creato nessun
  client e non parte nessuna chiamata di rete (Blocco 1, guardia
  guest). Senza sessione Streamix l'app è identica a prima della
  Fase 4: login IPTV prioritario all'avvio, dati solo in locale,
  nessuna sincronizzazione.
- Verificato live a ogni blocco (da ultimo Blocco 10, 15/15 fumo da
  guest: zero chiamate a Supabase, nessuno stato sync visibile).

## 5. Flussi account verificati

- Registrazione + conferma email (Blocco 4): login pre-conferma
  rifiutato (400 `email_not_confirmed`); conferma verificata con
  sessione attiva e riga `profiles` creata.
- Login/logout + sessione persistente con refresh (Blocco 5).
- Recupero/cambio password con messaggio anti-enumerazione (Blocco 6).
- Profilo + eliminazione dati cloud con doppia conferma (Blocco 7).
- Sincronizzazione preferiti/cronologia tra due dispositivi (Blocco 8).
- Errori/stati auth in italiano, senza codici tecnici (Blocco 9).

## 6. Cosa resta aperto (non nascosto)

- **SMTP personalizzato per la produzione**: il progetto usa il
  servizio email di default di Supabase. Il 2026-12-10 Supabase ha
  avvisato di un alto tasso di email rimbalzate (invii di prova a
  indirizzi fittizi dei Blocchi 4-6) e minaccia di bloccare gli invii
  dal servizio di default. REGOLA da allora: mai più email di test a
  indirizzi fittizi; i test dei flussi email richiedono una casella
  reale. Se gli invii venissero bloccati, conferma email e recupero
  password smetterebbero di funzionare finché non si configura un
  provider SMTP personalizzato — decisione di Giuseppe (Fase 7).
- **Edge Function `delete-account` non distribuita**: il client
  cancella tutti i dati cloud dell'utente (profili, preferiti,
  cronologia) ma non può cancellare il record `auth.users` (serve la
  Admin API con `service_role`). La funzione è pronta in
  `supabase/functions/delete-account/` ma NON è distribuita e il
  client non la invoca; finché non lo è, la cancellazione completa
  richiede la dashboard. Il pannello di eliminazione lo dice
  all'utente.
- **Click sui link email in casella reale non provato**: conferma
  e recupero sono verificati fino al click escluso (servono una
  casella vera e l'origine in allowlist nelle Redirect URLs).
- **Redirect di produzione TBD (Fase 7)**: Site URL e Redirect URLs
  non sono stati modificati in Fase 4; l'origine di test
  (`http://127.0.0.1:8899`) non è in allowlist.
- **Decisioni proposte, non prese**: sync per-utente (i preferiti di
  provider diversi si mescolano in una lista) e conflitti
  last-write-wins. Tombstone di cancellazione: 30 giorni — un
  dispositivo offline più di 30 giorni dopo una cancellazione può
  rivedere la riga. Cancellazione da ospite non propagata (la riga
  torna dal cloud al login).
- **Rate limiter email (piano free)**: invii lenti (~1/ora); reinvio,
  duplicato e password debole restano da riprovare dal vivo dopo la
  ricarica, e solo con casella reale.
