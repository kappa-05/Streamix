# Sicurezza pre-release — Fase 7, Blocco 4 (2026-12-11)

Audit eseguito da zero sul repo a `main @ 6746a03`. Solo verifica e
documentazione: nessun codice, nessuna configurazione, nessuna
dipendenza modificata in questo blocco.

Esito per voce: **OK** (verificato, niente da fare) · **DA DECIDERE**
(decisione di Giuseppe, niente da implementare senza di lui) ·
**DA SISTEMARE** (azione tecnica aperta, con gravità) ·
**NON VERIFICATO** (non accertabile in locale, scritto esplicitamente).

## 1. Segreti — OK

Verificato con `git grep` su tutti i 157 file tracciati:

- **Nessun segreto reale**: nessun JWT, nessuna password, nessuna
  chiave API, nessun `.env` tracciato. Gli unici `.env` nel repo
  sono i due `.env.example` (valori vuoti o `localhost`).
- **`service_role` (Secret key Supabase)**: compare solo in
  commenti/divieti, nella documentazione e nella Edge Function
  `supabase/functions/delete-account/index.ts:60`, che la legge da
  variabile d'ambiente lato server
  (`Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")`) — mai un valore
  reale, mai nel frontend. In `syncModel.ts:256` la stringa
  `'service_role'` è solo una voce della lista di campi vietati
  alla sincronizzazione, non una chiave.
- **Chiave pubblicabile Supabase**: è pubblica per disegno di
  Supabase e viene incorporata nel bundle solo dove è prevista
  (`EXPO_PUBLIC_SUPABASE_ANON_KEY`); da sola non dà accesso ai
  dati altrui perché le policy RLS vincolano ogni riga a
  `auth.uid()` (vedi §6).
- **`.gitignore`**: copre `.env`, `.env.*` (tranne `.env.example`),
  `apps/frontend/dist/`, `node_modules/`, `state/`, `backups/`,
  `*.backup`, `iptv_auth.sqlite3`. Verificato: `dist/` esiste in
  locale (export di verifica) ma ha 0 file tracciati e risulta
  ignorato da git — non può essere committato per sbaglio. Resta
  valido l'avviso: l'export di verifica incorpora la
  configurazione Supabase reale, quindi `dist/` è un artefatto usa
  e getta, mai una sorgente da pubblicare.
- Nessun segreto trovato: **niente da correggere in questo blocco.**

## 2. CORS e origini — OK (in locale) · produzione DA DECIDERE (Blocco 2)

- Il backend **non** invia mai `Access-Control-Allow-Origin: *`
  (rimosso in Fase 1 Blocco 3). `server.py:308` costruisce
  `ALLOWED_ORIGINS` dalla variabile d'ambiente; `server.py:1526`
  (`_send_allow_origin`) rimanda l'origine solo se è nella lista,
  altrimenti non invia l'header; `server.py:1570,1579` rifiutano
  con **403 "Origin non autorizzata"** le origini non consentite
  (già visto in locale durante le verifiche).
- Default in `services/backend/.env.example`:
  `ALLOWED_ORIGINS=http://localhost:8081,http://localhost:19006,http://127.0.0.1:8081`
  — solo localhost. In produzione va aggiunta l'origine reale del
  frontend, altrimenti il browser viene rifiutato con 403.
- Nessuna origine di test (es. `127.0.0.1:8899` usata nelle
  verifiche) è presente nella configurazione del repo.
- **Da decidere (Blocco 2, Giuseppe)**: l'URL di produzione del
  frontend da allowlistare. `render.yaml` ha tutte le variabili
  con `sync: false`: nessun valore di produzione è nel repo, per
  disegno.

## 3. Dipendenze — OK con 9 avvisi solo build-time (DA SISTEMARE, bassa priorità)

Nessun aggiornamento eseguito in questo blocco.

### Backend — OK

- `services/backend/requirements.txt`: `requests>=2.31,<3`,
  `urllib3>=2.0,<3` (intervalli, non fissati — vedi sotto).
- `pip-audit 2.10.1` (installato in un venv temporaneo in `/tmp`,
  poi scartato): **0 vulnerabilità note**, versioni risolte al
  momento dell'audit `requests 2.34.2`, `urllib3 2.8.0` (+
  `charset-normalizer 3.5.3`, `idna 3.22`, `certifi 2026.11.20`).
- `ffmpeg` nel Dockerfile (`services/backend/Dockerfile`) è
  installato da apt **senza versione fissata**: ogni build Docker
  può prendere una versione diversa (in locale: 8.1.2). Rischio
  basso per una RC, ma la build non è perfettamente
  riproducibile — da registrare, non da cambiare ora.

### Frontend — 9 avvisi, tutti transitivi e solo in fase di build

`npm audit` **non eseguibile in questa VM**: il registro npm
risponde `403 policy_denied` sull'endpoint di audit. Audit
eseguito in alternativa con l'API pubblica OSV
(`api.osv.dev/v1/querybatch`) su **tutto l'albero**
(`package-lock.json`, 604 pacchetti): **9 avvisi su 6 pacchetti,
0 sulle 10 dipendenze dirette** (Expo 58.0.25, React 19.3.0,
React Native 0.88.1, hls.js 1.7.3, mpegts.js 1.8.2,
supabase-js 2.120.0, async-storage 2.2.0, metro-runtime,
expo-av, ngrok: pulite).

| Pacchetto (installato) | Avvisi | Gravità | Dove vive | Fix disponibile |
|---|---|---|---|---|
| cross-spawn 7.0.6 | 3 (iniezione comandi su Windows) | alta (CVSS 8.5 su una) | toolchain Expo CLI, solo dev | 7.1.1 |
| minimatch 10.2.6 | 2 (escape glob, DoS) | media | fingerprint Expo CLI, solo dev | 11.0.8 |
| node-forge 1.4.3 | 1 (RSA multi-prime) | media | certificati code-signing Expo CLI, solo dev | 1.4.4 |
| terser 5.51.2 | 1 (sorgenti esposte via sourcemap) | bassa | minificazione Metro, solo build | 5.51.3 |
| uuid 3.4.0 | 1 (buffer v3/v5/v6) | alta | tunnel ngrok Expo, solo dev | 11.1.1 (major) |
| ws 7.5.13 | 1 (DoS esaurimento memoria via pong) | media | tunnel ws Expo CLI, solo dev | 7.5.14 |

Valutazione:

- **Nessuno di questi pacchetti finisce nel bundle web spedito
  agli utenti**: sono strumenti della toolchain (CLI Expo, Metro,
  tunnel di sviluppo). Non sono raggiungibili da un utente
  dell'app né dal backend in produzione.
- Il più concreto è **cross-spawn su Windows** (iniezione di
  comandi quando la CLI genera comandi): riguarda la macchina di
  sviluppo Windows di Giuseppe, non gli utenti; richiede comunque
  stringhe di comando controllate dall'attaccante.
- **terser**: la "fuga" di sorgenti via sourcemap riguarda il
  codice sorgente dell'app, che è già pubblico su GitHub.
- **uuid 3.4.0** è fissato da `@expo/ngrok`: la fix richiede un
  major (11.x) e un aggiornamento di ngrok — non un bump sicuro
  da fare a mano.
- **Azione proposta (non eseguita)**: aggiornare le dipendenze
  transitive con `npm update` / rigenerazione del lockfile solo
  dopo verifica che build ed export restino verdi, e solo con
  l'approvazione di Giuseppe — gli aggiornamenti indiscriminati
  sono vietati dalle regole del progetto. Priorità bassa per la
  RC: nessun avviso tocca il codice in esecuzione.

### Versioni non fissate (da registrare)

- Backend: `requests`/`urllib3` con intervallo (`>=x,<y`).
- Frontend: `hls.js ^1.7.3`, `mpegts.js ^1.8.2`, `supabase-js
  ^2.120.0`, `expo-av ^16.0.8` con caret; il lockfile
  (`package-lock.json`) fissa comunque le versioni installate
  (es. supabase-js 2.120.0, hls.js 1.7.3).
- `expo-av` è installato ma **mai importato** (`src/`): resta
  come dipendenza inutilizzata — coerenza da registrare, non un
  rischio di sicurezza.

## 4. Guardie di sicurezza del backend — OK

Verificate una per una nel codice (`services/backend/server.py`):

| Guardia | Stato | Evidenza |
|---|---|---|
| SSRF: solo URL HTTP(S) verso IP pubblici | OK | `_validate_external_http_url` (righe 496-544): rifiuta schemi non http(s), credenziali nell'URL, `localhost`/`.local`/`.internal`, risolve il DNS con `getaddrinfo` e richiede `is_global` su ogni indirizzo (IPv4-mapped normalizzato); redirect non seguiti automaticamente (`_NoRedirectHandler`, righe ~206-212: ogni hop va rivalidato dal chiamante) |
| TLS attivo di default | OK | `INSECURE_TLS` (riga 46) falso di default; `_tls_verify()` usato in `requests` (righe 247, 269); opt-out solo con `STREAMIX_INSECURE_TLS=1` esplicito, con warning in log (righe 151-159, 2918) |
| Rate limiting | OK | Attivo di default (riga 358-359), finestra 60 s: stream 300, compute 60, default 600 (righe 360-368); 429 con `Retry-After` (riga 1517); `/healthz` e `/api/version` esenti |
| Validazione `track_index` sottotitoli | OK | Righe 2549-2562: intero 0-99, altrimenti 400 con WebVTT vuoto |
| Cap cache API | OK | `API_CACHE_MAX_ENTRIES = 500` (riga 194); `_api_cache_put` (righe 197-205) elimina la voce più vecchia quando piena |
| `Content-Length` | OK | Inviato nelle risposte JSON/errori (righe 1520, 1624, 1644, 1694) e `0` sulle 403 senza body (riga 1574) |
| Fiducia nel proxy | OK | `STREAMIX_TRUST_PROXY` default `0` (riga 375): `X-Forwarded-For` ignorato salvo configurazione esplicita — in produzione va impostato a `1` (Render è un reverse proxy fidato), altrimenti il rate limiting per-IP non distingue i client; fuori da un proxy fidato permetterebbe di falsificare l'IP (documentato in `.env.example`) |

Limite noto (già documentato, non un difetto nuovo): il rate
limiter è **in memoria e per processo** — con una singola istanza
Render è coerente; se in futuro si scala a più istanze, ogni
istanza avrà contatori separati (limite effettivo moltiplicato).

## 5. Password IPTV in chiaro — DA DECIDERE (Giuseppe)

**Stato esatto, verificato nel codice. Niente è stato modificato e
niente va implementato senza la decisione di Giuseppe.**

- `apps/frontend/src/services/storage.ts:66-76`
  (`saveAccount`): l'intero oggetto `Account` viene salvato con
  `AsyncStorage.setItem(KEYS.ACCOUNTS, JSON.stringify(accounts))`.
- `apps/frontend/src/types/index.ts:4-16` (`interface Account`):
  l'oggetto contiene `host`, `username`, **`password?`**,
  `m3uUrl` (URL M3U completo), oltre a nome, tipo, scadenze.
- Su Web, AsyncStorage usa **localStorage in chiaro**: la
  password è leggibile come testo da chiunque abbia accesso al
  browser/profilo del dispositivo, o da qualsiasi script JavaScript
  eseguito sulla stessa origine dell'app.
- Anche preferiti e cronologia salvano in locale l'oggetto intero
  (`rawItem`, che può contenere URL con credenziali):
  `storage.ts:385` e `storage.ts:428`. Quei dati **non** vanno mai
  su Supabase (bloccati da `FORBIDDEN_SYNC_FIELDS`, §6), ma restano
  in chiaro sul dispositivo.
- Sul Web **non esiste uno storage sicuro** per una password:
  l'unica alternativa tecnica è non salvarla.

**Le due opzioni già note (da presentare a Giuseppe, non scelte):**

1. **Password solo-sessione**: richiesta a ogni avvio, mai
   salvata. Più sicura; scomoda (login a ogni apertura).
2. **Accettare e documentare il rischio**: la password resta in
   chiaro in locale; il rischio va scritto nero su bianco nelle
   note di versione e nei limiti noti.

**Domanda per la release: è un blocco o una limitazione
dichiarata?** Finché Giuseppe non decide, la RC non può
dichiarare la questione risolta. Da scrivere nella decisione
finale (Blocco 10) e, se si accetta il rischio, nelle note di
versione.

## 6. Supabase — OK (confronto con `docs/SECURITY_FASE4.md`)

Confronto riga per riga tra `docs/SECURITY_FASE4.md` e
`supabase/migrations/0001_fase4_schema.sql`: **nessuna
discrepanza.**

- 3 tabelle (`profiles`, `favorites`, `watch_history`), RLS
  attiva su tutte e 3, **12 policy owner-only** (4 per tabella:
  SELECT/INSERT/UPDATE/DELETE, `auth.uid() = id` /
  `auth.uid() = user_id`) — conteggio verificato nella migration.
- Permessi: `REVOKE ALL` da `anon` e `authenticated`, poi `GRANT
  SELECT, INSERT, UPDATE, DELETE` solo a `authenticated`.
- Nessuna colonna per credenziali, URL M3U, `rawItem` o id
  account IPTV locale; unicità `(user_id, content_key)`;
  `updated_at` scritta dal client (nessun trigger server, chiave
  del merge last-write-wins).
- Sanitizzazione lato client confermata:
  `syncModel.ts:245-257` (`FORBIDDEN_SYNC_FIELDS`: `rawItem`,
  `accountId`, `password`, `host`, `username`, `m3uUrl`,
  `streamId`, `direct_source`, `stream_url`, `token`,
  `service_role`); `syncService.ts:829` rifiuta l'upload se
  `isSyncSafePayload` fallisce.
- Guardia guest confermata: `supabaseClient.ts:81` — senza URL e
  chiave configurati non viene creato nessun client e non parte
  nessuna chiamata di rete.
- **Restano aperti (non verificabili in locale, già documentati in
  SECURITY_FASE4)**: SMTP personalizzato (avviso bounce
  2026-12-10, servizio email di default già segnalato), redirect
  di produzione TBD, piano Supabase free/Pro, Edge Function
  `delete-account` pronta ma **non distribuita** (l'eliminazione
  account cancella i dati cloud ma non il record `auth.users`),
  click sui link email in casella reale mai provato. Sono
  decisioni del Blocco 5, non di questo blocco.

## 7. Riepilogo per la RC

| Voce | Esito |
|---|---|
| Segreti nei file tracciati | OK — nessuno |
| `service_role` mai nel frontend | OK |
| CORS senza wildcard, 403 su origini non consentite | OK |
| Guardie backend (SSRF, TLS, rate limit, track_index, cache, Content-Length) | OK — tutte in piedi |
| RLS + policy Supabase come documentato | OK — nessuna discrepanza |
| Dipendenze backend (`pip-audit`) | OK — 0 vulnerabilità |
| Dipendenze frontend (OSV, albero completo) | OK con riserva — 9 avvisi solo build-time, nessuno nel bundle; aggiornamento da valutare, non urgente |
| Password IPTV in chiaro | **DA DECIDERE (Giuseppe)** — blocco o limitazione dichiarata? |
| URL/origini di produzione | **DA DECIDERE (Blocco 2)** |
| SMTP, redirect, piano Supabase, Edge Function | **DA DECIDERE (Blocco 5)** |

**Non verificato in locale** (serve la dashboard / Giuseppe):
piano e limiti Supabase attuali, redirect allowlistati, stato
della Edge Function, comportamento del progetto in caso di
inattività. Niente di tutto questo è stato inventato in questo
documento.

## Verifiche eseguite (numeri)

- `git grep` segreti su 157 file tracciati: 0 segreti reali.
- `pip-audit 2.10.1` su `requirements.txt`: 0 vulnerabilità
  (requests 2.34.2, urllib3 2.8.0).
- Audit OSV su 604 pacchetti del lockfile frontend: 9 avvisi
  (6 pacchetti transitivi build-time), 0 sulle dipendenze dirette.
- `npm audit` non eseguibile in VM (registro: 403
  `policy_denied` sull'endpoint di audit) — sostituito da OSV,
  stessa copertura di advisory.
- Test frontend Vitest: 528/528 (29 file); backend: 65/65;
  `npx tsc --noEmit`: pulito; `git diff --check`: pulito.
