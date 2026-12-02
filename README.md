# Streamix

Streamix is an Expo application for Web, Android and iOS with a separately deployed
Python playback backend. It supports Xtream Codes, M3U playlists, live TV, VOD,
series, HLS, subtitles and FFmpeg-based compatibility handling.

## Local development

1. Copy `services/backend/.env.example` to `services/backend/.env` and set local values.
2. Install backend dependencies with `pip install -r services/backend/requirements.txt`.
3. Start the backend with `python services/backend/server.py`.
4. Copy `apps/frontend/.env.example` to `apps/frontend/.env`.
5. Install frontend dependencies with `npm ci` from `apps/frontend`.
6. Start Expo with `npx expo start` from `apps/frontend`.

The `.env` files are intentionally ignored. Never place IPTV credentials, Supabase
service-role keys, or production secrets in the repository.

## Deployment boundary

- `streamix-backend`: Render Web Service; proxy, HLS, subtitles and FFmpeg.
- `streamix-frontend`: Render Static Site; Expo Web bundle.
- Supabase remains optional and is not integrated until its schema and policies are approved.
