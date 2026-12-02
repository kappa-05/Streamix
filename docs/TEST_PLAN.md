# Test plan

## Local checks

- Python syntax compilation.
- Frontend TypeScript check.
- Expo Web export.
- Backend health endpoint.

## Functional checks before release

- Xtream login and M3U import.
- Live TV, VOD and series playback.
- HLS playlist, segments, audio tracks and subtitles.
- FFmpeg fallback for incompatible codecs or containers.
- Web desktop/mobile, Android and iOS player behaviour.
- Guest mode, then authenticated Streamix mode after Supabase integration.

No real provider credentials are stored in automated tests.
