"""Test di onestà della versione (Fase 7, Blocco 1).

/api/version deve dichiarare solo ciò che l'app fa davvero. La stessa
regola della guida EPG rimossa in Fase 2: nessun dato inventato.
Se una nuova funzione viene implementata, va aggiunta sia qui (lista
REAL_FEATURES) sia in server.APP_FEATURES, con l'evidenza nel codice.
"""
import json
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

import server  # noqa: E402

VERSION_FILE = BACKEND_DIR / "VERSION"


def _read_version_file():
    return VERSION_FILE.read_text(encoding="utf-8").strip()


# Funzioni che /api/version può dichiarare: SOLO capacità realmente
# implementate. Evidenza (Fase 7, Blocco 1):
# - mobile_ui / desktop_ui: MobileApp.tsx / DesktopApp.tsx
# - vod_hls_pipeline: HLS VOD (Fase 3 Blocco 2)
# - live_hls_pipeline: live HLS + transcode (Fase 3 Blocchi 5-6)
# - continue_watching_carousel: ContinueWatchingRow.tsx
# - audio_subtitle_track_selector: sottotitoli HLS + tracce audio (Fase 3)
# - streamix_account_sync: account + sync Supabase (Fase 4 Blocco 8)
# - pwa_standalone_manifest: public/manifest.json (display: standalone),
#   collegato da public/index.html
# - floating_mini_player: App.tsx isMiniPlayer + onToggleMinimize,
#   UniversalVideoPlayer isMinimized -> miniPlayerContainer 320x180
#   flottante in basso a destra
# - picture_in_picture: usePlayerCore togglePictureInPicture (browser
#   requestPictureInPicture), pulsante in UniversalVideoPlayer + tasto P
REAL_FEATURES = {
    "mobile_ui",
    "desktop_ui",
    "vod_hls_pipeline",
    "live_hls_pipeline",
    "continue_watching_carousel",
    "audio_subtitle_track_selector",
    "streamix_account_sync",
    "pwa_standalone_manifest",
    "floating_mini_player",
    "picture_in_picture",
}

# Funzioni inventate: dichiarate da /api/version prima del Blocco 1
# (v2.7.0) ma MAI implementate. Non devono mai ricomparire.
# "offline_app_shell_cache" è qui e non sopra: public/sw.js esiste ma
# NESSUN codice registra mai il service worker
# (grep: zero "serviceWorker" in src/ e in public/index.html), quindi la
# cache offline non si attiva mai — dichiararla sarebbe falso.
# "device_native_player" è qui: nessun import di expo-av in src/, il
# player è un <video> DOM (solo Web) — il lettore nativo non esiste.
FORBIDDEN_FEATURES = {
    "device_native_player",
    "offline_app_shell_cache",
}


class TestAppVersion(unittest.TestCase):
    def test_load_app_version_reads_version_file(self):
        self.assertEqual(server.load_app_version(), _read_version_file())

    def test_fallback_version_matches_version_file(self):
        # Il fallback non deve mai divergere dal file: se cambia la
        # versione, cambia anche qui (il test lo impone).
        self.assertEqual(server.FALLBACK_APP_VERSION, _read_version_file())

    def test_version_info_app_and_version(self):
        info = server.build_version_info()
        self.assertEqual(info["app"], "Streamix")
        self.assertEqual(info["version"], _read_version_file())

    def test_version_info_declares_only_real_features(self):
        info = server.build_version_info()
        declared = set(info["features"])
        self.assertEqual(
            declared - REAL_FEATURES, set(),
            f"funzioni dichiarate senza implementazione: {declared - REAL_FEATURES}",
        )
        self.assertEqual(
            declared & FORBIDDEN_FEATURES, set(),
            f"funzioni inventate dichiarate: {declared & FORBIDDEN_FEATURES}",
        )

    def test_version_info_has_no_invented_fields(self):
        info = server.build_version_info()
        self.assertNotIn("latest_update", info)
        self.assertNotIn("branch", info)
        self.assertEqual(set(info.keys()) - {"commit"}, {"app", "version", "features"})

    def test_version_info_commit_absent_without_env(self):
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("STREAMIX_COMMIT", None)
            os.environ.pop("RENDER_GIT_COMMIT", None)
            self.assertNotIn("commit", server.build_version_info())

    def test_version_info_commit_short_sha_from_env(self):
        with mock.patch.dict(os.environ, {"STREAMIX_COMMIT": "abcdef1234567890"}):
            self.assertEqual(server.build_version_info()["commit"], "abcdef1")
        with mock.patch.dict(os.environ, {"RENDER_GIT_COMMIT": "1234567"}):
            self.assertEqual(server.build_version_info()["commit"], "1234567")


if __name__ == "__main__":
    unittest.main()
