# Installazione e aggiornamento — Streamix 1.0.0

## Requisiti

- Python 3.11 o superiore, con `pip`.
- Node.js (versione LTS) con `npm`.
- FFmpeg installato e raggiungibile da riga di comando
  (il backend lo usa per probe e transcodifica).
- Un account IPTV proprio (Xtream Codes oppure playlist M3U).
  Non esiste un account demo.

## Installazione in locale

```bash
git clone https://github.com/kappa-05/Streamix.git
cd Streamix
```

### 1. Backend

```bash
cp services/backend/.env.example services/backend/.env
pip install -r services/backend/requirements.txt
python services/backend/server.py
```

Il backend ascolta sulla porta `8080` (o sulla variabile `PORT`).
Verifica: `http://localhost:8080/healthz` deve rispondere
`{"service": "streamix-backend", "status": "ok"}`.
Il backend serve anche il frontend esportato (`apps/frontend/dist`)
quando è presente. Valori locali nel `.env` (vedi il file
`.env.example` commentato: URL pubblico, origini consentite,
rate limiting, verifica TLS attiva di default).

### 2. Frontend web

```bash
cp apps/frontend/.env.example apps/frontend/.env
cd apps/frontend
npm ci
npm run web
```

Apri `http://localhost:8081` (server di sviluppo Expo con hot reload).
Per la build statica:

```bash
npm run build:web
```

Produce `apps/frontend/dist/` (ignorata da git). Per provarla in
locale si può servire la cartella con un server statico qualsiasi,
oppure lasciarla servire dal backend su `http://localhost:8080`
(il backend serve `/dist` quando esiste).

## Primo avvio dell'app

All'apertura senza account IPTV configurato, l'app mostra subito la
schermata di login Xtream/M3U. Inserisci i dati del tuo provider.
L'account Streamix è opzionale: si crea dalle Impostazioni, sezione
"Account Streamix", e serve solo a sincronizzare preferiti e
cronologia tra dispositivi. Senza account, tutto resta sul dispositivo.

## Aggiornamento a una nuova versione

1. Chiudi backend e frontend.
2. `git pull` (oppure scarica la nuova versione) e controlla
   `CHANGELOG.md` per le novità e le rotture note.
3. Backend: `pip install -r services/backend/requirements.txt`
   (solo se `requirements.txt` è cambiato) e riavvia
   `python services/backend/server.py`.
4. Frontend: `cd apps/frontend && npm ci` (solo se
   `package.json` è cambiato), poi `npm run build:web` e riavvia.
5. Verifica: `/healthz` risponde `ok`, `/api/version` riporta la
   nuova versione, l'app si apre e il login IPTV funziona.
6. Se qualcosa non torna, torna alla versione precedente: vedi
   `docs/RUNBOOK.md` (rollback via git).

## Produzione (dal 2026-12-11, tutto gratuito)

- **Backend**: Render, servizio `streamix-backend` (piano Free,
  Francoforte, Docker da `render.yaml`, health check `/healthz`):
  https://streamix-backend-oumt.onrender.com — sul piano Free si
  addormenta dopo ~15 minuti senza traffico e la prima richiesta
  lo risveglia (attesa di qualche decina di secondi).
- **Frontend**: Vercel, progetto `streamix` (piano Hobby, Root
  Directory `apps/frontend`, build `npx expo export --platform
  web`, output `dist`): https://streamix-lyart.vercel.app
- **Account**: Supabase (piano Free), Site URL e Redirect URLs =
  origine Vercel.
- **Un push su `main` ridistribuisce automaticamente entrambi**
  (Render e Vercel): mai pushare senza approvazione esplicita.
- Le variabili d'ambiente vivono nelle dashboard (Render per il
  backend, Vercel per il frontend), non nel repository; elenco in
  `docs/BACKUP_ROLLBACK.md` §1.2. `EXPO_PUBLIC_API_URL` è
  incorporata nel bundle al momento dell'export: cambiarla
  richiede una nuova build, non un riavvio.
