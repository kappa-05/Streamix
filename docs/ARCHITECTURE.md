# Streamix architecture

The frontend is a standalone Expo application. Its only backend endpoint source is
`EXPO_PUBLIC_API_URL`. The backend uses `BACKEND_PUBLIC_URL` when it emits HLS
playlists, segment URLs or subtitle URLs.

## Service responsibilities

| Component | Responsibility |
| --- | --- |
| Expo frontend | UI, local IPTV account storage, catalog browsing and native/web playback controls |
| Python backend | Controlled IPTV proxying, HLS conversion, subtitles, FFmpeg and media metadata |
| Supabase | Optional Streamix identity and synchronisation of non-sensitive user data |

## Data boundary

IPTV credentials, raw provider URLs, `rawItem`, catalog caches and transient playback
data remain only on the device or in short-lived backend memory. They must not enter
Supabase.

## Deployment boundary

The frontend and backend are deployed independently. Browser CORS is constrained by
`ALLOWED_ORIGINS`; native playback uses public backend URLs and does not depend on
custom HTTP headers.
