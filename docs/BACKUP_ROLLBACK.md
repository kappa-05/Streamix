# Backup e rollback — Streamix 1.0.0 (RC)

Procedure scritte per preparare la release. Non c'è ancora una
produzione: niente di qui è stato eseguito su servizi reali, e
niente va eseguito senza approvazione esplicita di Giuseppe.
Per i controlli di salute e la risoluzione dei guasti in locale
vedi `docs/RUNBOOK.md` (questo documento non lo duplica: lo
integra con ciò che va salvato *prima* di una release e con come
tornare indietro *dopo*).

## 1. Cosa va salvato prima di una release

### 1.1 Codice — il tag git

Il punto di ritorno certo è il **tag di release**, non un commit
cercato a mano nella storia. Convenzione:

- `v1.0.0-rc.1`, `v1.0.0-rc.2`, … per le release candidate;
- `v1.0.0`, `v1.1.0`, … per le release pubblicate (semver, vedi
  `CHANGELOG.md`).

Il primo tag, `v1.0.0-rc.1`, è stato creato sul commit `6c3bd70`
(Fase 7 Blocco 4) ed è **solo locale** finché Giuseppe non decide
di pubblicarlo: un tag locale non è un backup finché non è sul
remoto. Prima di ogni deploy, il tag deve esistere anche su
GitHub (solo su approvazione esplicita di Giuseppe, come per i
push su `main`).

### 1.2 Valori di configurazione di produzione — checklist

Le variabili reali vivono solo nelle dashboard Render/Vercel/Supabase
(`sync: false` in `render.yaml`): se si perdono, il repo non le
ricostruisce. Prima di una release, verificare che esistano
tutte queste chiavi (nomi e scopo, **mai i valori** — i valori
segreti non vanno mai in documenti, chat o file tracciati):

| Chiave | Dove | Scopo |
| --- | --- | --- |
| `BACKEND_PUBLIC_URL` | Render, servizio `streamix-backend` | URL pubblico del backend, senza slash finale |
| `ALLOWED_ORIGINS` | Render, servizio `streamix-backend` | Origini browser autorizzate (l'origine reale del frontend; senza, il browser risponde 403) |
| `STREAMIX_TRUST_PROXY` | Render, servizio `streamix-backend` | `1` dietro Render, altrimenti il rate limiting per IP non funziona (default 0) |
| `EXPO_PUBLIC_API_URL` | Vercel, progetto `streamix` | URL del backend, incorporato nel bundle all'export: cambiarlo richiede una nuova build |
| `EXPO_PUBLIC_SUPABASE_URL` | Vercel, progetto `streamix` | URL del progetto Supabase Streamix |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Vercel, progetto `streamix` | Chiave pubblicabile Supabase (mai la chiave Secret / `service_role`) |

La lista è verificata contro il codice: sono tutte e sole le
variabili lette da `server.py` e dal frontend (`EXPO_PUBLIC_*`).
Produzione attuale (dal 2026-12-11): backend Render free a
Francoforte, frontend Vercel Hobby, Supabase Free; URL in
`docs/INSTALLAZIONE_AGGIORNAMENTO.md`. Le variabili
opzionali di rate limiting (`STREAMIX_RATE_LIMIT_*`) e
`STREAMIX_INSECURE_TLS` (mai in produzione) restano ai default
salvo decisione esplicita.

**Limite onesto:** la checklist mitiga, non risolve. Le
impostazioni di dashboard non in blueprint (piano, branch,
health check) non hanno backup automatico: un errore umano in
dashboard può mettere fuori uso backend e frontend insieme.
Conservare la checklist compilata (nomi, non valori) fuori dal
repo, insieme alle note di release.

### 1.3 Dati cloud Supabase — come si esportano

Tabelle con dati utente (schema `supabase/migrations/0001_fase4_schema.sql`):

- `profiles` (nome visualizzato)
- `favorites` (preferiti sincronizzati)
- `watch_history` (cronologia e posizioni)

**Procedura di backup (da eseguire solo su decisione di
Giuseppe, mai come test improvvisato):**

1. Dalla dashboard Supabase → Table Editor → tabella →
   Export (CSV), una tabella alla volta; oppure `pg_dump` con
   la stringa di connessione del progetto (solo lettura).
2. Conservare l'export fuori dal repo e fuori da canali
   condivisi, con data nel nome del file. Gli export contengono
   dati personali: non vanno mai committati, mai inviati in chat,
   mai caricati su servizi di condivisione.
3. Frequenza minima: prima di ogni release che tocca lo schema
   o la sincronizzazione; in regime, prima di ogni release.
4. Verificare che l'export non sia vuoto (conteggio righe per
   tabella) e che si riapra.

**Non verificato in locale:** cosa offra il piano attuale
Supabase (backup giornalieri automatici, PITR, export) — va
verificato sulla dashboard del progetto (Blocco 5, Fase 7).
Finché non è verificato, l'export manuale di cui sopra è
l'unico backup dei dati cloud.

### 1.4 Dati locali degli utenti — dichiarazione onesta

I dati degli ospiti (account IPTV, preferiti e cronologia non
sincronizzati) vivono **solo sul dispositivo** dell'utente
(AsyncStorage / localStorage). Non sono recuperabili da nessuna
parte: se l'utente cancella i dati del browser o cambia
dispositivo senza account Streamix, sono persi. È il
comportamento disegnato (local-first), non un bug: va dichiarato
nelle note di release (`docs/LIMITI_NOTI.md`), non nascosto.
Nessun backup è possibile né previsto per questi dati.

### 1.5 Backend e artefatti di build — niente da salvare

- **Backend stateless:** cache in memoria e segmenti HLS in
  directory temporanee. Niente da salvare prima di un riavvio
  o di un rollback: si ricostruiscono.
- **Artefatti di build:** `dist/` (gitignored) si ricostruisce
  con `npm ci && npx expo export --platform web`. Nessuna
  retention di artefatti: il punto di ritorno è il tag git, non
  una vecchia cartella `dist`.

## 2. Rollback — procedura passo per passo

Il rollback è un'operazione git + redeploy, non un pulsante.
Si torna al **tag o commit precedente funzionante** (mai a un
commit non verificato).

### 2.1 Decidere se fare rollback

Vedi §3 per i criteri. Se la decisione è rollback:

1. Annotare nel registro di lavoro (`docs/WORK_LOG_FASE7.md`)
   il motivo, il commit da cui si torna e quello a cui si torna.
2. Verificare che il commit di destinazione passi i test
   **prima** di ri-deployarlo (in locale o in anteprima): la
   prova del Blocco 6 (§4) mostra come.

### 2.2 Rollback backend

```bash
git checkout <tag-o-commit-precedente>   # es. v1.0.0-rc.1
# ricostruire l'immagine Docker e riavviare il servizio
# (Render: nuovo deploy dal commit; in locale: python services/backend/server.py)
```

Verifica: `curl /healthz` → `{"status": "ok"}` e
`/api/version` → versione attesa (vedi `docs/RUNBOOK.md`).

### 2.3 Rollback frontend

```bash
git checkout <tag-o-commit-precedente>
npm ci && npx expo export --platform web   # ricostruisce dist/
# ripubblicare dist/ (Render: nuovo deploy dal commit)
```

Verifica: l'app si apre, compare la schermata di login IPTV,
il login funziona (vedi `docs/RUNBOOK.md`).

### 2.4 Dati cloud (Supabase) — il rollback del codice non tocca i dati

Le righe di preferiti, cronologia e profili restano: tornare
indietro col codice non cancella né modifica i dati. Due casi:

- **Schema invariato** (situazione attuale: lo schema è quello
  della migrazione `0001_fase4_schema.sql`, invariato dalla
  Fase 4): niente da fare sui dati.
- **Schema cambiato da una migrazione:** il rollback dello
  schema va preparato **prima** del deploy che lo applica
  (script di discesa o ripristino dall'export del §1.3). In
  Fase 7 non sono previste nuove migrazioni: se ne serviranno,
  la procedura di rollback dello schema va scritta prima di
  applicarle, non dopo.

### 2.5 Dopo il rollback

1. Rieseguire tutti i controlli di salute del `RUNBOOK.md`.
2. Verificare con un login IPTV di prova che la riproduzione
   funzioni (almeno un canale live e un VOD, se disponibili).
3. Annotare l'esito nel registro di lavoro: ora, commit di
   partenza e di arrivo, controlli eseguiti, esito.
4. Comunicare agli utenti solo se l'interruzione è stata
   visibile: cosa è successo, cosa è stato fatto, cosa cambia.

## 3. Criteri: rollback o correzione in avanti?

Fare **rollback** quando:

- la release rompe il login o la riproduzione per tutti
  (regressione grave, non un singolo canale);
- l'errore è nel codice rilasciato e la causa non è evidente
  in pochi minuti;
- il backend non si avvia o risponde 5xx in modo sistematico.

Correggere **in avanti** (hotfix) quando:

- il problema è circoscritto (un fornitore, una funzione
  secondaria, un testo) e la causa è nota;
- il rollback costerebbe più del fix (es. migrazione di
  schema già applicata con dati nuovi che il vecchio codice
  non saprebbe leggere).

In caso di dubbio, rollback: tornare a una versione che
funziona è sempre più sicuro di improvvisare una correzione
sotto pressione.

## 4. Validazione fatta in locale (Blocco 6)

Prova di rollback eseguita il 2026-12-11 in una worktree
temporanea (`/tmp/streamix-rollback-test`, cancellata dopo),
con checkout del commit precedente `6746a03` (Blocco 3):

- **Test backend: 65/65 OK** (`python3 -m unittest discover`).
- **Test frontend: 528/528** (29 file, Vitest).
- **Avvio backend: OK** — `/healthz` → `{"service":
  "streamix-backend", "status": "ok"}`; `/api/version` →
  `1.0.0` con 11 funzioni.
- Worktree rimossa e processo di prova spento dopo la verifica.

La prova conferma che il commit precedente è un punto di
ritorno valido. Non prova il deploy su Render (nessuna
produzione) né il ripristino dei dati Supabase (nessun export
eseguito): quelli restano da validare quando ci sarà una
produzione reale (§5).

## 5. Cosa resta da fare per la produzione

- Pubblicare il tag `v1.0.0-rc.1` (solo su decisione di
  Giuseppe) e taggare ogni release successiva.
- Verificare sulla dashboard Supabase cosa offre il piano
  attuale (backup automatici, PITR) e fissare la frequenza
  degli export manuali.
- Verificare che Render mantenga lo storico dei deploy e che
  il ritorno al deploy precedente funzioni come descritto.
- Eseguire un export di prova dei dati Supabase in sola
  lettura e verificarne il contenuto.
- Tenere aggiornata la checklist del §1.2 a ogni cambio di
  variabile nelle dashboard (i valori restano fuori dal repo).

## 6. Cosa NON fare mai

- **Non cancellare dati** (tabelle Supabase, export, tag) per
  "fare pulizia" durante un rollback.
- **Non forzare push** (`git push --force`) su `main`: la
  storia è la copia di sicurezza del codice.
- **Non modificare lo schema Supabase a caldo** senza una
  procedura di ritorno scritta prima.
- **Non mettere valori segreti** (chiavi, password, stringhe di
  connessione) in documenti, chat, commit o export condivisi.
- **Non fare rollback a un commit non verificato** (senza test
  verdi): si passa da un problema noto a uno sconosciuto.
- **Non nascondere la perdita dei dati locali**: se un utente
  perde i dati del dispositivo, dirlo chiaramente.
