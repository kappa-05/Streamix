# Test plan

Current status (verified 2026-12-11, main @ 83e0cc7; re-run before any release):

| Suite | Command | Result |
| --- | --- | --- |
| Frontend unit tests (Vitest, 29 files) | `npm test` in `apps/frontend` | 528/528 |
| Backend tests (Python unittest) | `python3 -m unittest discover -s services/backend/tests` | 65/65 |
| TypeScript check | `npx tsc --noEmit` in `apps/frontend` | clean |
| Expo Web export | `npm run build:web` in `apps/frontend` | OK |
| E2E (Playwright, 11 scenarios × desktop/phone/tablet Chromium + desktop WebKit) | `npm run test:e2e` in `apps/frontend` | 44/44 |
| Tablet layout driver (5 viewports, overflow/overlap checks) | Fase 6 scripts | 72/72 |

## Local checks

- Python syntax compilation (`python3 -m py_compile services/backend/server.py`).
- Frontend TypeScript check.
- Expo Web export.
- Backend health endpoint (`/healthz`) and version endpoint (`/api/version`:
  app `Streamix`, version `1.0.0`, only verified features).

## Functional checks before release

- Xtream login and M3U import (test providers only; no real provider
  credentials are stored in automated tests).
- Live TV, VOD and series playback (episode past 5 s, live past 5 s).
- HLS playlist, segments, audio tracks and subtitles.
- FFmpeg fallback for incompatible codecs or containers.
- Web desktop / phone / tablet layouts and breakpoints
  (phone <600, tablet 600–899, desktop ≥900).
- Guest mode (zero Supabase calls), then authenticated Streamix mode:
  login, account section, favorite uploaded to the cloud, logout
  (spec `07-account-confirmed`, skipped without dashboard-created
  confirmed-user credentials — never create test users via signup).
- EPG: guide shows provider data when available, "Guida non
  disponibile" otherwise. No invented schedules.

## What is NOT covered here

- **No native player**: by decision (Fase 6) the web app on mobile
  *is* the app. There is no native iOS/Android player to test.
- **No CI**: there is no `.github/` workflow; tests run manually in
  the VM. Every number above must be re-run and recorded before a
  release.
- **No physical Android device**: Android is covered only by
  headless Chromium viewports, not by a real device or emulator.
- **Physical iPhone/iPad checks** (real Safari, rotation, "Add to
  Home", long sessions, network changes): checklists in
  `docs/TESTING_FASE6.md`, to be executed and signed by Giuseppe.
- **Real playlist and real-mailbox email flows** (confirmation /
  recovery link clicks): never tested; they require Giuseppe.
