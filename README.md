# Streamix

Streamix is an Expo application for Web, Android and iOS with a separately deployed
Python playback backend. It supports Xtream Codes, M3U playlists, live TV, VOD,
series, HLS, subtitles and FFmpeg-based compatibility handling.

Version: **1.0.0** (release candidate in preparation — see `CHANGELOG.md`).
The version is defined once, in `services/backend/VERSION`; the backend
exposes it at `/api/version`.

## Local development

1. Copy `services/backend/.env.example` to `services/backend/.env` and set local values.
2. Install backend dependencies with `pip install -r services/backend/requirements.txt`.
3. Start the backend with `python services/backend/server.py` (default port 8080;
   health check at `http://localhost:8080/healthz`). The backend also serves the
   exported frontend from `apps/frontend/dist` when present.
4. Copy `apps/frontend/.env.example` to `apps/frontend/.env`.
5. Install frontend dependencies with `npm ci` from `apps/frontend`.
6. Start Expo Web with `npm run web` from `apps/frontend`
   (`http://localhost:8081`), or build the static export with `npm run build:web`.

The `.env` files are intentionally ignored. Never place IPTV credentials, Supabase
service-role keys, or production secrets in the repository.

## Streamix account (optional)

Supabase is integrated (Fase 4) and the Streamix account is **optional**: the IPTV
player works without one. A Streamix account adds cross-device synchronisation of
favorites and watch history (sanitised data only — never IPTV credentials, M3U
URLs or `rawItem`). Details in `docs/SECURITY_FASE4.md`.

## Deployment boundary

- `streamix-backend`: Render Web Service (free plan, Frankfurt); proxy, HLS,
  subtitles and FFmpeg. https://streamix-backend-oumt.onrender.com
- Frontend: Vercel (Hobby plan), Expo Web bundle from `apps/frontend`.
  https://streamix-lyart.vercel.app
- **A push to `main` redeploys production automatically** (Render backend and
  Vercel frontend). See `docs/INSTALLAZIONE_AGGIORNAMENTO.md`.

## Documentation

- `CHANGELOG.md` — version history and release notes.
- `docs/README.md` — project guide (Italian).
- `docs/ARCHITECTURE.md` — service responsibilities and data boundary.
- `docs/SECURITY_FASE4.md` — what never goes to the cloud, RLS, keys.
- `docs/TESTING_FASE6.md` — test coverage matrix and physical-device checklists.
- `docs/TEST_PLAN.md` — test plan.
- `docs/LIMITI_NOTI.md` — known limits (Italian).
- `docs/RUNBOOK.md` — operations runbook (Italian).
