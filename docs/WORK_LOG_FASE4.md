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

## Chiusura della Fase 4

_(da compilare al Blocco 10: verifica finale, criterio di completamento
— account testati, sincronizzazione verificata, sicurezza documentata —
limiti noti e fuori ambito.)_
