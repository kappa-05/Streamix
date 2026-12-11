# Streamix — Guida al progetto

Streamix è un'applicazione IPTV (Expo / React Native + backend Python).
Versione attuale: **1.0.0** (release candidate in preparazione — vedi
`CHANGELOG.md`). La web app sul mobile **è** l'app: non esiste un player
nativo (decisione Fase 6).

## Cosa fa

- Accesso IPTV con **Xtream Codes** oppure **playlist M3U** diretta.
- Canali live, film VOD e serie TV, con ricerca, preferiti e "Continua a
  guardare".
- Player web: HLS, sottotitoli, tracce audio, mini-player flottante,
  picture-in-picture (pulsante o tasto `P`), "Torna alla diretta",
  zapping tra canali.
- Guida TV solo con i dati reali del provider: senza EPG del provider
  la guida mostra "Guida non disponibile per questo canale". Nessun
  palinsesto viene inventato.
- Account Streamix **opzionale** (Supabase, Fase 4): il player IPTV
  funziona anche senza account. Con l'account, preferiti e cronologia
  si sincronizzano tra dispositivi (solo dati sanificati: mai
  credenziali IPTV, URL M3U o `rawItem`).
- PWA: manifest e service worker che mette in cache la shell
  dell'applicazione (pagina, manifest, icone). La riproduzione richiede
  comunque la rete: i contenuti multimediali e le API non vengono
  messi in cache.

## Cosa NON fa (per non creare equivoci)

- Nessun player nativo iOS/Android: su telefono e tablet si usa la web
  app nel browser.
- Nessun account demo: per provare serve un account IPTV proprio
  (Xtream o M3U) oppure i provider di prova usati solo dagli sviluppatori.
- Nessuna guida TV generata: senza EPG del provider non c'è palinsesto.
- Nessuna Smart TV dedicata: l'app è pensata per browser desktop e
  mobile (telefono e tablet).

## Avvio in locale (verificato)

Prerequisiti: Python 3.11+, Node.js con npm, FFmpeg installato.

Backend (porta predefinita 8080):

```bash
cp services/backend/.env.example services/backend/.env   # valori locali
pip install -r services/backend/requirements.txt
python services/backend/server.py
```

Controllo salute: `http://localhost:8080/healthz` risponde
`{"service": "streamix-backend", "status": "ok"}`; versione:
`http://localhost:8080/api/version`. Il backend serve anche il
frontend esportato (`apps/frontend/dist`) quando è presente.

Frontend web (server di sviluppo, porta 8081):

```bash
cp apps/frontend/.env.example apps/frontend/.env         # valori locali
cd apps/frontend
npm ci
npm run web
```

Apri `http://localhost:8081`. Per la build statica:
`npm run build:web` (produce `apps/frontend/dist/`).

I file `.env` sono ignorati da git. Non metterci mai credenziali IPTV,
la chiave `service_role` di Supabase o segreti di produzione.

## Struttura del progetto

```
Streamix/
├── apps/frontend/          # App Expo (Web, Android, iOS) — TypeScript
│   ├── App.tsx             # Orchestratore, navigazione, stato
│   ├── index.ts            # Entry point (registra anche il service worker)
│   ├── e2e/                # Test E2E Playwright
│   └── src/                # Componenti, servizi, player, tema
├── services/backend/       # Backend Python (proxy, HLS, FFmpeg)
│   ├── server.py
│   ├── VERSION             # Fonte unica della versione (1.0.0)
│   └── tests/
├── supabase/               # Schema e policy RLS (Fase 4)
│   └── migrations/0001_fase4_schema.sql
├── render.yaml             # Blueprint Render (servizi, env da impostare)
├── CHANGELOG.md            # Storia delle versioni
└── docs/                   # Documentazione (vedi sotto)
```

## Documentazione

- `CHANGELOG.md` — storia delle versioni e note della RC 1.0.0.
- `docs/ARCHITECTURE.md` — responsabilità dei servizi e confini dei dati.
- `docs/SECURITY_FASE4.md` — cosa non va mai sul cloud, RLS, chiavi.
- `docs/TESTING_FASE6.md` — matrice di copertura e checklist
  iPhone/iPad (prove fisiche da fare).
- `docs/TEST_PLAN.md` — piano dei test (in inglese).
- `docs/INSTALLAZIONE_AGGIORNAMENTO.md` — installazione e aggiornamento.
- `docs/LIMITI_NOTI.md` — limiti noti e decisioni aperte.
- `docs/RUNBOOK.md` — come avviare, controllare e ripristinare.
- `docs/RELEASE_NOTES_1.0.0.md` — note della release candidate 1.0.0.
- `docs/WORK_LOG_FASE*.md` — registri di lavoro per fase.
- `docs/REVISIONE_PULIZIA.txt` — nota storica su una pulizia
  dell'archivio del 2026 (Variante C), non è documentazione corrente.
