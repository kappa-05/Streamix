# Supabase per la produzione — preparazione (Blocco 5, NON completato)

> **Stato: bozza preparatoria con verifica dashboard completata
> (2026-12-11 ~11:06 CET, sola lettura).** **Il Blocco 5 NON è
> completato**: le decisioni di Giuseppe mancano ancora. Nulla è
> stato modificato: nessuna impostazione remota, nessun deploy,
> nessun utente creato o eliminato, nessuna email inviata.

Progetto: **Streamix**, ref `pzfvqrydlfthquqqbbts`,
URL `https://pzfvqrydlfthquqqbbts.supabase.co`
(dati forniti da Giuseppe il 2026-12-10; la chiave pubblicabile non è
riportata qui né in alcun file del repo).

## 1. Stato verificato in sola lettura (lato repo e prove Fase 4)

### 1.1 Schema e sicurezza dei dati — verificato

- Tabelle `profiles`, `favorites`, `watch_history` con RLS attiva su
  tutte e 3 (`supabase/migrations/0001_fase4_schema.sql:145-147`).
- 12 policy owner-only, verificate live in Fase 4 Blocco 3 (24/24
  asserzioni, 2026-12-10); la migration in repo è la stessa applicata.
- FK `on delete cascade` verso `auth.users` su tutte e 3 le tabelle
  (migration righe 36, 64, 107): cancellare il record `auth.users`
  rimuove in cascata profilo, preferiti e cronologia.
- Sincronizzabili solo dati sanitizzati (preferiti, cronologia);
  MAI credenziali IPTV, URL M3U, `rawItem`, cache cataloghi
  (`docs/SECURITY_FASE4.md`, `docs/SECURITY_RELEASE.md`).
- Chiavi: la chiave pubblicabile sta nel frontend per disegno; la
  chiave segreta (`service_role`) non compare MAI nel frontend
  (audit Blocco 4: 0 segreti in 157 file tracciati).
- Guardia ospite: senza URL/chiave configurati non viene creato
  alcun client e non parte alcuna chiamata Supabase
  (`apps/frontend/src/services/supabaseClient.ts`).

### 1.2 Conferma email — attiva (verificato live in Fase 4)

- Conferma email attiva nel progetto: un utente non confermato non
  può accedere (API: HTTP 400 `email_not_confirmed`, verificato in
  Fase 4 Blocco 4). Gli utenti di prova sono stati creati dalla
  dashboard con Auto Confirm.
- **Conseguenza**: finché la conferma resta attiva, ogni nuovo utente
  deve cliccare il link nell'email; se l'email non arriva, l'utente
  non entra. Questo rende la questione SMTP (punto 3.1) critica per
  la release.

### 1.3 Redirect email — il codice è pronto, l'URL di produzione manca

- L'app usa come ritorno l'origine corrente:
  `getEmailRedirectTo()` = `window.location.origin + '/'`
  (`apps/frontend/src/services/streamixAuth.ts:1339`), sia per la
  conferma registrazione sia per il recupero password.
- Quindi in produzione il redirect sarà l'origine del frontend
  (dipende dalla decisione URL del **Blocco 2**, ancora aperta).
- **Verificato in dashboard (2026-12-11 ~11:06 CET)**: Site URL
  attuale `http://localhost:3000`; **Redirect URLs: nessuno**
  ("No Redirect URLs"). Quindi oggi un link email di conferma o
  recupero in produzione non avrebbe dove andare: i redirect vanno
  impostati dopo la decisione URL del Blocco 2.

### 1.4 Edge Function `delete-account` — pronta, NON distribuita

- Codice pronto in repo: `supabase/functions/delete-account/index.ts`
  (Deno; verifica il JWT del chiamante e cancella `auth.users` con
  la Admin API; le righe collegate vanno via in cascata).
- **Non distribuita.** Il client NON la invoca (solo un commento in
  `streamixAuth.ts:910`).
- L'eliminazione account lato client (Fase 4 Blocco 7) cancella già
  le righe di dati via RLS e chiude la sessione; resta solo il
  record `auth.users`, cancellabile oggi solo a mano dalla dashboard.
- Per distribuirla servono (solo dopo l'ok di Giuseppe):
  `supabase functions deploy delete-account` e i secret remoti
  `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (mai in repo, mai nel
  frontend, mai in chat).

### 1.5 Email — servizio di default, già segnalato

- Provider email: **servizio di default di Supabase** (verificato
  in dashboard 2026-12-11: "Enable custom SMTP" spento, nessun host
  né credenziali compilati).
- **Avviso bounce del 2026-12-10**: alto tasso di email rimbalzate
  (invii di prova a indirizzi fittizi durante i Blocchi 4–6) con
  minaccia di blocco degli invii dal servizio di default.
  Regola in vigore da allora: mai più email di test a indirizzi
  fittizi; i test futuri richiedono una casella reale di Giuseppe.
- Rate limiter email del piano free osservato durante la Fase 4
  (429 su reinvii e registrazioni duplicate).

## 2. Stato verificato in dashboard (2026-12-11 ~11:06 CET, sola lettura)

Progetto Streamix, ref `pzfvqrydlfthquqqbbts`, organizzazione
"kappa", regione West EU (Irlanda), ramo "main", ambiente
PRODUCTION. Stato: **Healthy**; Health Advisor 0 errori, 0 avvisi;
nessun avviso di pausa o inattività. Manutenzione programmata:
15 dicembre 15:15–16:15, servizi possibili brevi interruzioni.

| # | Voce | Valore letto |
|---|------|--------------|
| D1 | Piano e limiti | **Free Plan** ("FREE", spend cap attivo; nessuna carta, nessuna fattura). Uso nel periodo: database 33,03 MB / 500 MB; storage 0 B / 1 GB; banda 8,25 MB / 5 GB; utenti attivi mensili 0 / 50.000; invocazioni Edge Function 0 / 500.000; CPU Postgres 1,32% di 33 ore. Compute Nano; CPU 2%, disco 15%, RAM 57%, 6/60 connessioni; **ultimo backup: nessuno** |
| D2 | Conferma email | **Attiva** (spunta "Confirm email"); "Allow new users" attivo; "Secure email change" spento. Solo il provider Email è attivo, tutti gli altri (Google, Apple, GitHub, ecc.) sono spenti |
| D3 | Site URL e Redirect URLs | Site URL `http://localhost:3000`; **Redirect URLs: nessuno** |
| D4 | Provider SMTP | **Servizio di default**; "Enable custom SMTP" spento; nessun avviso di limite mostrato nella pagina |
| D5 | Edge Functions distribuite | **Nessuna** ("No functions yet"); `delete-account` **NON distribuita** |
| D6 | Backup database / PITR | **Free: nessun backup automatico.** Pro: backup giornalieri con 7 giorni di conservazione; PITR è un extra Pro da 100 $/mese |
| D7 | Stato progetto | Healthy, 0 avvisi; nessuna pausa |

Nota: il tentativo di lettura pubblica dell'endpoint
`/auth/v1/settings` da questa VM è stato rifiutato (401); le
impostazioni Auth non sono leggibili senza dashboard.

## 3. Decisioni aperte — domande esatte per Giuseppe

### 3.1 SMTP personalizzato, sì o no?

- **Opzione A — restare sul servizio di default.** Costo zero,
  nessuna configurazione. Rischio: il servizio è già stato segnalato
  per bounce; se Supabase blocca gli invii, conferma registrazione
  e recupero password smettono di funzionare in produzione.
- **Opzione B — SMTP personalizzato.** Serve scegliere un provider
  (es. il provider email che Giuseppe usa già, o un servizio
  transazionale), configurarlo in dashboard e verificarlo con una
  casella reale. Costo e lavoro di configurazione a carico di
  Giuseppe; le credenziali SMTP non vanno mai in chat né nel repo.
- **Se non si decide**: si rilascia con il servizio di default e il
  rischio va dichiarato nelle note di versione (conferma/recupero
  potrebbero non arrivare).

### 3.2 Piano Supabase: free o Pro?

- **Free**: costo zero; limiti da leggere in dashboard (D1) e
  rischio di pausa del progetto dopo inattività. Il rate limiter
  email è già stato toccato in fase di test.
- **Pro** (~25 $/mese, da confermare in dashboard): niente pausa
  per inattività, PITR/backup, limiti più alti.
- **Se non si decide**: si rilascia sul piano attuale (molto
  probabilmente free) con i limiti dichiarati.

### 3.3 Redirect di produzione

- Dipende dall'URL di produzione del frontend (**Blocco 2**).
  Quando l'URL è deciso, vanno impostati in dashboard Site URL e
  Redirect URLs con l'origine di produzione (e si decide se tenere
  anche `http://localhost` per lo sviluppo).
- **Se non si decide**: i link di conferma/recupero in produzione
  non funzionano (o rimandano all'origine sbagliata).

### 3.4 Deploy Edge Function `delete-account`, sì o no?

- **Opzione A — distribuirla.** L'eliminazione account diventa
  completa (dati + record `auth.users`). Richiede deploy via CLI e
  secret remoto `service_role` impostato in dashboard.
- **Opzione B — non distribuirla.** L'eliminazione resta parziale:
  i dati cloud vengono cancellati, il record `auth.users` resta e
  va cancellato a mano dalla dashboard. Il limite va dichiarato
  onestamente (è già dichiarato nel pannello di conferma
  dell'app).
- **Se non si decide**: resta l'Opzione B di fatto.

## 4. Cosa succede se non si decide nulla

La release può comunque avvenire con: servizio email di default,
piano attuale (free), redirect da sistemare dopo la decisione URL,
Edge Function non distribuita. Ma in quel caso vanno dichiarati
nelle note di versione: (1) conferma/recupero dipendono da un
servizio email già segnalato; (2) l'eliminazione account lascia il
record di accesso (cancellabile solo dalla dashboard); (3) i link
email funzionano solo dopo aver impostato i redirect di produzione.
Il Blocco 5 si chiude solo quando le quattro decisioni sopra sono
prese e, per ciascuna, il cambio è eseguito o esplicitamente
rinviato con il limite dichiarato.
