#!/usr/bin/env python3
"""
Streamix backend - IPTV proxy and playback service.

The Expo application is deployed separately. This service owns only API,
proxy, HLS, subtitle and FFmpeg endpoints.
"""

import collections
import sys
import os
import json
import ssl
import re
import urllib.request
import urllib.parse
import urllib.error
from http.server import HTTPServer, SimpleHTTPRequestHandler
from socketserver import ThreadingMixIn
import socket
import threading
import subprocess
import shutil
import gzip
import zlib
import time
import math
import tempfile
import atexit
import hashlib
import ipaddress
import itertools
import secrets

def _parse_insecure_tls(value):
    """Parse STREAMIX_INSECURE_TLS: only explicit truthy values opt out."""
    return str(value or '').strip().lower() in ('1', 'true', 'yes', 'on')


# TLS certificate verification is ON by default for every outbound HTTPS
# request (proxy, HLS, subtitles). Some IPTV providers use broken or
# self-signed certificates: set STREAMIX_INSECURE_TLS=1 ONLY if you trust
# the provider's network, to skip verification. Skipping verification
# exposes the proxy to man-in-the-middle attacks and must never be the
# default. See docs/WORK_LOG_FASE1.md (Blocco 4).
INSECURE_TLS = _parse_insecure_tls(os.environ.get('STREAMIX_INSECURE_TLS', ''))


# ---------------------------------------------------------------------------
# Versione dell'app — unica fonte di verità (Fase 7, Blocco 1).
# Il file VERSION vive accanto a server.py (services/backend/VERSION)
# perché è l'unico file che raggiunge l'immagine Docker (render.yaml ha
# rootDir services/backend e il Dockerfile copia solo server.py + VERSION):
# un VERSION in radice non verrebbe spedito. La versione del frontend
# (app.json, package.json) deve coincidere: lo impone il test
# apps/frontend/src/version.test.ts. Non dichiarare mai qui una versione
# diversa da quella del file.
# ---------------------------------------------------------------------------
FALLBACK_APP_VERSION = "1.0.0"


def load_app_version():
    """Legge la versione dal file VERSION (fallback alla costante)."""
    here = os.path.dirname(os.path.abspath(__file__))
    for candidate in (
        os.path.join(here, "VERSION"),
        os.path.join(here, "..", "..", "VERSION"),
    ):
        try:
            with open(candidate, "r", encoding="utf-8") as fh:
                version = fh.read().strip()
            if version:
                return version
        except OSError:
            continue
    return FALLBACK_APP_VERSION


APP_VERSION = load_app_version()


# Funzioni che /api/version può dichiarare: SOLO capacità realmente
# implementate e verificate nel codice. Non aggiungere mai una funzione
# qui senza l'implementazione corrispondente: l'endpoint non deve
# dichiarare il falso (stessa regola della guida EPG rimossa in Fase 2).
# Evidenza per voce (Fase 7, Blocco 1):
# - mobile_ui / desktop_ui: MobileApp.tsx / DesktopApp.tsx
# - vod_hls_pipeline: HLS VOD (Fase 3 Blocco 2; handle_transcode)
# - live_hls_pipeline: live HLS + transcode (Fase 3 Blocchi 5-6)
# - continue_watching_carousel: ContinueWatchingRow.tsx (Home/Desktop)
# - audio_subtitle_track_selector: sottotitoli HLS + tracce audio (Fase 3)
# - streamix_account_sync: account + sync Supabase (Fase 4 Blocco 8)
# - pwa_standalone_manifest: public/manifest.json (display: standalone),
#   collegato da public/index.html
# - offline_app_shell_cache: public/sw.js (cache shell + fallback
#   offline), REGISTRATO all'avvio da apps/frontend/index.ts:51-58
#   (navigator.serviceWorker.register('/sw.js'))
# - floating_mini_player: App.tsx isMiniPlayer + onToggleMinimize,
#   UniversalVideoPlayer isMinimized -> miniPlayerContainer 320x180
#   flottante in basso a destra
# - picture_in_picture: usePlayerCore togglePictureInPicture (browser
#   requestPictureInPicture), pulsante in UniversalVideoPlayer + tasto P
APP_FEATURES = [
    "mobile_ui",
    "desktop_ui",
    "vod_hls_pipeline",
    "live_hls_pipeline",
    "continue_watching_carousel",
    "audio_subtitle_track_selector",
    "streamix_account_sync",
    "pwa_standalone_manifest",
    "offline_app_shell_cache",
    "floating_mini_player",
    "picture_in_picture",
]


def build_version_info():
    """Costruisce la risposta di /api/version (solo fatti verificati)."""
    info = {
        "app": "Streamix",
        "version": APP_VERSION,
        "features": list(APP_FEATURES),
    }
    commit = (os.environ.get("STREAMIX_COMMIT")
              or os.environ.get("RENDER_GIT_COMMIT") or "").strip()
    if commit:
        info["commit"] = commit[:7]
    return info



def _build_tls_context(insecure):
    """TLS context for outbound HTTPS: verified by default, unverified
    only with the explicit STREAMIX_INSECURE_TLS=1 opt-out."""
    if insecure:
        return ssl._create_unverified_context()
    return ssl.create_default_context()


def _tls_verify():
    """`verify` value for requests: True by default, False only with the
    explicit STREAMIX_INSECURE_TLS=1 opt-out."""
    return not INSECURE_TLS


def _warn_insecure_tls():
    """Visible warning emitted whenever an outbound request skips TLS
    verification (STREAMIX_INSECURE_TLS=1 is active)."""
    print(
        'WARNING: TLS verification DISABLED (STREAMIX_INSECURE_TLS=1): '
        'outbound HTTPS is vulnerable to man-in-the-middle attacks.',
        file=sys.stderr, flush=True,
    )


if INSECURE_TLS:
    print(
        'WARNING: STREAMIX_INSECURE_TLS=1: TLS certificate verification is '
        'DISABLED for outbound proxy/HLS requests. Use only with providers '
        'you trust; unset the variable to restore verification.',
        file=sys.stderr, flush=True,
    )

SSL_CONTEXT = _build_tls_context(INSECURE_TLS)

# Opener with empty ProxyHandler to explicitly bypass Windows registry / system / env proxies
# preventing HTTP 407 Proxy Authentication Required errors
NO_PROXY_OPENER = urllib.request.build_opener(
    urllib.request.ProxyHandler({}),
    urllib.request.HTTPSHandler(context=SSL_CONTEXT)
)

# Persistent connection pool for high-speed API & proxy requests
try:
    import requests
    import requests.adapters
    import urllib3
    if INSECURE_TLS:
        # Silence the warning only when the user explicitly opted out;
        # with verification on (default) it must stay visible.
        urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
    GLOBAL_SESSION = requests.Session()
    _adapter = requests.adapters.HTTPAdapter(pool_connections=60, pool_maxsize=60, max_retries=1)
    GLOBAL_SESSION.mount("http://", _adapter)
    GLOBAL_SESSION.mount("https://", _adapter)
except Exception:
    GLOBAL_SESSION = None

# High-speed in-memory API cache (3 minutes TTL) to make category and stream switching instant
API_CACHE = {}
API_CACHE_LOCK = threading.Lock()
API_CACHE_TTL = 180
API_CACHE_MAX_ENTRIES = 500


def _api_cache_put(target_url, entry):
    """Insert into API_CACHE, evicting the oldest entry when full."""
    with API_CACHE_LOCK:
        if target_url not in API_CACHE and len(API_CACHE) >= API_CACHE_MAX_ENTRIES:
            oldest = min(API_CACHE, key=lambda key: API_CACHE[key][0])
            API_CACHE.pop(oldest, None)
        API_CACHE[target_url] = entry


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Do not follow redirects automatically; the caller validates each hop."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_NO_REDIRECT_OPENER = urllib.request.build_opener(
    urllib.request.ProxyHandler({}),
    urllib.request.HTTPSHandler(context=SSL_CONTEXT),
    _NoRedirectHandler(),
)

MAX_REDIRECTS = 5
_REDIRECT_CODES = (301, 302, 303, 307, 308)


def _resolve_redirect(current_url, location):
    """Resolve a Location header and validate it; return (url, reason)."""
    next_url = urllib.parse.urljoin(current_url, location)
    allowed, reason = _validate_external_http_url(next_url)
    if not allowed:
        return None, reason
    return next_url, None


def _fetch_requests_validated(http_client, url, headers, timeout=20):
    """GET with manual, SSRF-validated redirect following.

    Returns (response, None) on success, or (None, reason) when a redirect
    target is not allowed. The final response is left open for streaming.
    """
    if INSECURE_TLS:
        _warn_insecure_tls()
    current_url = url
    for _ in range(MAX_REDIRECTS + 1):
        resp = http_client.get(
            current_url,
            headers=headers,
            stream=True,
            timeout=timeout,
            verify=_tls_verify(),
            allow_redirects=False,
        )
        if resp.status_code not in _REDIRECT_CODES:
            return resp, None
        location = resp.headers.get('Location')
        if not location:
            return resp, None
        next_url, reason = _resolve_redirect(current_url, location)
        try:
            resp.close()
        except Exception:
            pass
        if next_url is None:
            return None, reason
        current_url = next_url
    # Too many redirects: return the last 3xx response as-is.
    resp = http_client.get(
        current_url,
        headers=headers,
        stream=True,
        timeout=timeout,
        verify=_tls_verify(),
        allow_redirects=False,
    )
    return resp, None


def _urllib_open_validated(url, headers, timeout=30):
    """Open with urllib, following only SSRF-validated redirects.

    Returns (response, None) on success, or (None, reason) when a redirect
    target is not allowed. Non-redirect HTTPError values are re-raised so
    the existing fallback error handling keeps working.
    """
    if INSECURE_TLS:
        _warn_insecure_tls()
    current_url = url
    for _ in range(MAX_REDIRECTS + 1):
        req = urllib.request.Request(current_url, headers=headers)
        try:
            return _NO_REDIRECT_OPENER.open(req, timeout=timeout), None
        except urllib.error.HTTPError as err:
            if err.code not in _REDIRECT_CODES:
                raise
            location = err.headers.get('Location') if err.headers else None
            try:
                err.close()
            except Exception:
                pass
            if not location:
                raise
            next_url, reason = _resolve_redirect(current_url, location)
            if next_url is None:
                return None, reason
            current_url = next_url
    req = urllib.request.Request(current_url, headers=headers)
    return _NO_REDIRECT_OPENER.open(req, timeout=timeout), None

PORT = int(os.environ.get('PORT', 8080))
BACKEND_PUBLIC_URL = os.environ.get('BACKEND_PUBLIC_URL', '').rstrip('/')
ALLOWED_ORIGINS = {
    origin.strip().rstrip('/')
    for origin in os.environ.get(
        'ALLOWED_ORIGINS',
        'http://localhost:8081,http://localhost:19006,http://127.0.0.1:8081'
    ).split(',')
    if origin.strip()
}


def backend_url(path):
    """Return an absolute public backend URL when deployment configured one."""
    return f"{BACKEND_PUBLIC_URL}{path}" if BACKEND_PUBLIC_URL else path


# ---------------------------------------------------------------------------
# Rate limiting (Blocco 6, Fase 1)
# ---------------------------------------------------------------------------
# The backend is a stdlib http.server with no built-in protection: without
# limits a single client can hammer the proxy, HLS and FFmpeg endpoints
# (DoS, open-proxy abuse, CPU exhaustion). The limiter below is in-memory
# and stdlib-only (sliding window per client IP, per endpoint category).
# Limits are generous on purpose: a single user zapping channels or
# watching HLS (one segment every ~6 s) stays far below them. See
# docs/WORK_LOG_FASE1.md (Blocco 6).

def _parse_env_bool(value, default=True):
    """Parse an on/off env var: '1'/'true'/'yes'/'on' mean True,
    '0'/'false'/'no'/'off' mean False, anything else (or empty) is default."""
    if value is None:
        return default
    text = str(value).strip().lower()
    if text in ('1', 'true', 'yes', 'on'):
        return True
    if text in ('0', 'false', 'no', 'off'):
        return False
    return default


def _parse_rate_limit_int(value, default):
    """Parse a rate-limit env var: positive integers only. Anything else
    (missing, non-numeric, <= 0) falls back to the default, so a typo can
    never disable the limit or block every request."""
    try:
        parsed = int(str(value).strip())
    except (TypeError, ValueError, AttributeError):
        return default
    return parsed if parsed > 0 else default


RATE_LIMIT_ENABLED = _parse_env_bool(
    os.environ.get('STREAMIX_RATE_LIMIT_ENABLED', '1'), default=True)
RATE_LIMIT_WINDOW = _parse_rate_limit_int(
    os.environ.get('STREAMIX_RATE_LIMIT_WINDOW', '60'), 60)
RATE_LIMIT_STREAM = _parse_rate_limit_int(
    os.environ.get('STREAMIX_RATE_LIMIT_STREAM', '300'), 300)
RATE_LIMIT_COMPUTE = _parse_rate_limit_int(
    os.environ.get('STREAMIX_RATE_LIMIT_COMPUTE', '60'), 60)
RATE_LIMIT_DEFAULT = _parse_rate_limit_int(
    os.environ.get('STREAMIX_RATE_LIMIT_DEFAULT', '600'), 600)
RATE_LIMIT_MAX_CLIENTS = _parse_rate_limit_int(
    os.environ.get('STREAMIX_RATE_LIMIT_MAX_CLIENTS', '10000'), 10000)

# X-Forwarded-For is trusted ONLY behind an explicitly configured reverse
# proxy (e.g. Render): otherwise any client could spoof its IP and evade
# the limiter (or get someone else blocked). Default: the TCP peer IP.
TRUST_PROXY = _parse_env_bool(
    os.environ.get('STREAMIX_TRUST_PROXY', '0'), default=False)

RATE_LIMITS = {
    'stream': RATE_LIMIT_STREAM,
    'compute': RATE_LIMIT_COMPUTE,
    'default': RATE_LIMIT_DEFAULT,
}


class _RateLimiter:
    """Thread-safe sliding-window rate limiter, keyed by (client IP, category).

    Each bucket is a deque of request timestamps (monotonic clock). A
    request is allowed when fewer than `limit` timestamps fall inside the
    window; otherwise it is rejected with the seconds until the oldest
    entry leaves the window (Retry-After). Buckets are pruned lazily on
    access and evicted when the number of tracked buckets exceeds
    `max_buckets`, so memory stays bounded even under an IP-spoofing flood.
    """

    def __init__(self, window, limits, max_buckets):
        self.window = window
        self.limits = dict(limits)
        self.max_buckets = max_buckets
        self._buckets = {}
        self._lock = threading.Lock()

    def _prune(self, key, now):
        bucket = self._buckets.get(key)
        if bucket is None:
            return
        cutoff = now - self.window
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

    def _evict_if_needed(self, now):
        if len(self._buckets) < self.max_buckets:
            return
        # Drop buckets with no request inside the window first.
        expired = [key for key, bucket in self._buckets.items()
                   if not bucket or bucket[-1] <= now - self.window]
        for key in expired:
            del self._buckets[key]
        if len(self._buckets) < self.max_buckets:
            return
        # Still full: drop the least recently active bucket.
        oldest_key = min(
            self._buckets,
            key=lambda k: self._buckets[k][-1] if self._buckets[k] else 0)
        del self._buckets[oldest_key]

    def allow(self, client_ip, category):
        """Return (allowed, retry_after_seconds)."""
        limit = self.limits.get(category, self.limits.get('default'))
        if limit is None:
            return True, 0
        key = (client_ip, category)
        now = time.monotonic()
        with self._lock:
            bucket = self._buckets.get(key)
            if bucket is None:
                self._evict_if_needed(now)
                bucket = collections.deque()
                self._buckets[key] = bucket
            else:
                self._prune(key, now)
            if len(bucket) < limit:
                bucket.append(now)
                return True, 0
            retry_after = int(math.ceil(self.window - (now - bucket[0])))
            return False, max(retry_after, 1)

    def reset(self):
        """Drop all tracked buckets (used by tests)."""
        with self._lock:
            self._buckets.clear()


RATE_LIMITER = _RateLimiter(RATE_LIMIT_WINDOW, RATE_LIMITS,
                            RATE_LIMIT_MAX_CLIENTS)


def _rate_limit_category(path, method):
    """Rate-limit bucket for a request, or None when the request is exempt.

    OPTIONS preflights are cheap and carry no upstream work, so they are
    never counted. / and /healthz (health checks, load-balancer probes)
    and /api/version (static metadata) are exempt as well.
    """
    if method == 'OPTIONS':
        return None
    route = urllib.parse.urlparse(path).path
    if route in ('/', '/healthz', '/api/version', '/version'):
        return None
    if route in ('/api/transcode', '/api/live_transcode',
                 '/api/media_info', '/api/subtitles'):
        return 'compute'
    if route == '/api/proxy' or route.startswith('/api/hls/'):
        return 'stream'
    return 'default'


def _resolve_client_ip(headers, peer_ip, trust_proxy):
    """Client IP for rate limiting. By default the TCP peer address: the
    backend also runs standalone (local dev, Windows) where X-Forwarded-For
    is client-controlled and must not be trusted. Only when TRUST_PROXY is
    set (backend directly behind a trusted reverse proxy such as Render,
    which overwrites the header) is the first X-Forwarded-For entry used,
    and only when it parses as an IP address."""
    if trust_proxy and headers is not None:
        forwarded = headers.get('X-Forwarded-For', '')
        if forwarded:
            first = forwarded.split(',')[0].strip()
            try:
                ipaddress.ip_address(first)
                return first
            except ValueError:
                pass
    return peer_ip


def _validate_external_http_url(url):
    """Best-effort SSRF guard: only HTTP(S) URLs resolving to globally routable IPs."""
    try:
        if not isinstance(url, str) or not url or len(url) > 8192:
            return False, "URL mancante o troppo lungo"
        if any(ord(ch) < 32 or ord(ch) == 127 for ch in url):
            return False, "Caratteri di controllo nell'URL"
        parsed = urllib.parse.urlsplit(url)
        if parsed.scheme.lower() not in ("http", "https"):
            return False, "Schema non consentito"
        if not parsed.hostname or parsed.username is not None or parsed.password is not None:
            return False, "Host non valido o credenziali nell'URL"
        host = parsed.hostname.rstrip(".").lower()
        if not host or host == "localhost" or host.endswith((".localhost", ".local", ".internal")):
            return False, "Nome host locale non consentito"
        try:
            port = parsed.port or (443 if parsed.scheme.lower() == "https" else 80)
        except ValueError:
            return False, "Porta non valida"
        if not (1 <= port <= 65535):
            return False, "Porta non valida"
        try:
            addresses = [ipaddress.ip_address(host)]
        except ValueError:
            try:
                infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
            except OSError:
                return False, "Risoluzione DNS non riuscita"
            addresses = []
            for info in infos:
                try:
                    addresses.append(ipaddress.ip_address(info[4][0].split("%", 1)[0]))
                except ValueError:
                    return False, "Risposta DNS non valida"
        if not addresses:
            return False, "Nessun indirizzo DNS"
        for address in addresses:
            if getattr(address, "ipv4_mapped", None) is not None:
                address = address.ipv4_mapped
            if not address.is_global:
                return False, "Destinazione IP non pubblica"
        return True, "ok"
    except Exception:
        return False, "URL non valido"


def find_ffmpeg():
    """Detect FFmpeg executable in PATH or WinGet installation directory."""
    p = shutil.which("ffmpeg")
    if p:
        return p
    winget_dir = os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\WinGet\Packages")
    if os.path.isdir(winget_dir):
        for root, dirs, files in os.walk(winget_dir):
            if "ffmpeg.exe" in files:
                return os.path.join(root, "ffmpeg.exe")
    for candidate in [
        r"C:\ffmpeg\bin\ffmpeg.exe",
        r"C:\Program Files\ffmpeg\bin\ffmpeg.exe",
    ]:
        if os.path.exists(candidate):
            return candidate
    return None

def find_ffprobe():
    """Detect FFprobe executable in PATH or next to ffmpeg."""
    p = shutil.which("ffprobe")
    if p:
        return p
    ff = find_ffmpeg()
    if ff:
        dir_name = os.path.dirname(ff)
        cand = os.path.join(dir_name, "ffprobe.exe" if sys.platform == "win32" else "ffprobe")
        if os.path.exists(cand):
            return cand
    winget_dir = os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\WinGet\Packages")
    if os.path.isdir(winget_dir):
        for root, dirs, files in os.walk(winget_dir):
            if "ffprobe.exe" in files:
                return os.path.join(root, "ffprobe.exe")
    return None



def rewrite_m3u8(content_text, base_url, proxy_prefix=None):
    """
    Rewrites all segment URLs, sub-playlists, and URI attributes in an M3U8 playlist
    so that every subsequent request goes through the local CORS proxy.
    This fixes relative URL resolution and CORS issues with HLS streams.
    """
    proxy_prefix = proxy_prefix or backend_url('/api/proxy?url=')
    lines = content_text.splitlines()
    rewritten = []
    uri_regex = re.compile(r'URI=([\"\'])(.*?)\1')

    for line in lines:
        s = line.strip()
        if not s:
            rewritten.append(line)
            continue

        if s.startswith('#'):
            if 'URI=' in s:
                def repl(m):
                    q, u = m.group(1), m.group(2)
                    if u.startswith('/api/proxy'):
                        return m.group(0)
                    abs_u = urllib.parse.urljoin(base_url, u)
                    return f'URI={q}{proxy_prefix}{urllib.parse.quote(abs_u, safe="")}{q}'
                rewritten.append(uri_regex.sub(repl, s))
            else:
                rewritten.append(line)
        else:
            if s.startswith('/api/proxy'):
                rewritten.append(s)
            else:
                abs_u = urllib.parse.urljoin(base_url, s)
                rewritten.append(f'{proxy_prefix}{urllib.parse.quote(abs_u, safe="")}')

    return '\n'.join(rewritten)


class ThreadingHTTPServer(ThreadingMixIn, HTTPServer):
    """Handle each request in a new thread for concurrent HLS fragment loading."""
    daemon_threads = True

PUBLIC_DIR = os.path.join(tempfile.gettempdir(), 'streamix-empty-public')


class HLSStreamManager:
    """
    On-the-fly HLS VOD Engine for Movies and Series.
    Generates a full VOD HLS Playlist (#EXT-X-PLAYLIST-TYPE:VOD + #EXT-X-ENDLIST)
    and serves MPEG-TS video segments.
    - Guaranteed Apple AVPlayer native fullscreen on iPhone/iPad with full duration,
      draggable timeline scrubber, and 15s forward/rewind buttons (NO 'LIVE' badge!).
    - Guaranteed universal playback via hls.js on Chrome/Firefox/Android/Desktop.
    - On-demand instant seeking (<150ms) using FFmpeg input-seeking (-ss before -i).
    - Sequential background prefetching for zero-latency consecutive segment delivery.
    """
    def __init__(self):
        self.temp_root = os.path.join(tempfile.gettempdir(), 'iptv_hls_cache')
        os.makedirs(self.temp_root, exist_ok=True)
        self.sessions = {}
        self.stream_info_cache = {}
        self.duration_cache = {}
        # Per-session locks serialize FFmpeg worker restarts during concurrent HLS seeks.
        self.seg_locks = {}
        self.lock = threading.Lock()
        self.worker_idle_timeout = 90
        self.has_nvenc = False
        ff = find_ffmpeg()
        if ff:
            try:
                r = subprocess.run(
                    [ff, '-y', '-f', 'lavfi', '-i', 'testsrc=duration=1:size=1280x720:rate=1', '-c:v', 'h264_nvenc', '-f', 'null', '-'],
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=2.0
                )
                self.has_nvenc = (r.returncode == 0)
            except Exception:
                self.has_nvenc = False
        self._cleaner = threading.Thread(target=self._cleanup_loop, daemon=True)
        self._cleaner.start()
        atexit.register(self.shutdown_all)

    def _get_session_lock(self, sid):
        with self.lock:
            if sid not in self.sessions:
                return None
            lock = self.seg_locks.get(sid)
            if lock is None:
                lock = threading.RLock()
                self.seg_locks[sid] = lock
            return lock

    def _cleanup_loop(self):
        while True:
            time.sleep(15)

            with self.lock:
                session_ids = list(self.sessions.keys())

            for sid in session_ids:
                session_lock = self._get_session_lock(sid)
                if session_lock is None:
                    continue

                with session_lock:
                    idle_proc = None
                    idle_log = None
                    expired = False

                    with self.lock:
                        data = self.sessions.get(sid)
                        if not data:
                            continue

                        now = time.time()

                        if now - data.get('last_seen', now) > 600:
                            expired = True
                        else:
                            proc = data.get('proc')
                            last_request = data.get(
                                'last_request_at', data.get('last_seen', now)
                            )

                            if (
                                proc is not None
                                and proc.poll() is None
                                and now - last_request > self.worker_idle_timeout
                            ):
                                data['proc'] = None
                                idle_proc = proc
                                idle_log = data.get('log_file')
                                data['log_file'] = None

                    if expired:
                        self._kill_session(sid)
                        continue

                    if idle_proc is not None:
                        try:
                            idle_proc.terminate()
                            idle_proc.wait(timeout=2)
                        except Exception:
                            try:
                                idle_proc.kill()
                                idle_proc.wait(timeout=2)
                            except Exception:
                                pass

                        if idle_log:
                            try:
                                idle_log.close()
                            except Exception:
                                pass

                        print(f'[HLS] Worker inattivo arrestato: {sid}')

    def _kill_session(self, sid):
        session_lock = self._get_session_lock(sid)
        if session_lock is None:
            return

        with session_lock:
            with self.lock:
                data = self.sessions.pop(sid, None)
                self.seg_locks.pop(sid, None)

            if not data:
                return

            proc = data.get('proc')
            log_file = data.get('log_file')

            if proc is not None:
                try:
                    if proc.poll() is None:
                        proc.terminate()
                        proc.wait(timeout=2)
                except Exception:
                    try:
                        proc.kill()
                        proc.wait(timeout=2)
                    except Exception:
                        pass

            if log_file:
                try:
                    log_file.close()
                except Exception:
                    pass

            sdir = data.get('dir')
            if sdir and os.path.isdir(sdir):
                shutil.rmtree(sdir, ignore_errors=True)

    def shutdown_all(self):
        with self.lock:
            session_ids = list(self.sessions.keys())

        for sid in session_ids:
            self._kill_session(sid)

    def probe_stream(self, target_url, hint_duration=0):
        """
        Detect duration, video codec, resolution, profile, pixel format,
        frame rate, HDR metadata, audio tracks and subtitle tracks.
        Returns the original five fields plus a video_info dictionary.
        """
        cached = self.stream_info_cache.get(target_url)
        if cached:
            return cached

        url_lower = target_url.lower()
        is_hevc_url = any(
            k in url_lower
            for k in ('hevc', 'h265', '4k', 'uhd', '2160p', 'hdr')
        )

        duration = float(hint_duration) if hint_duration and hint_duration > 0 else 7200.0
        is_hevc = is_hevc_url
        audio_tracks = []
        subtitle_tracks = []
        video_codec = ''
        video_info = {}

        ffprobe_path = find_ffprobe()
        if ffprobe_path:
            try:
                cmd = [
                    ffprobe_path,
                    "-v", "error",
                    "-user_agent", "IPTVSmartersPlayer",
                    "-headers", "Accept: */*\r\n",
                    "-probesize", "2097152",
                    "-analyzeduration", "4000000",
                    "-show_entries",
                    "format=duration,bit_rate:"
                    "stream=index,codec_name,codec_type,width,height,sample_rate,channels,"
                    "profile,pix_fmt,level,bit_rate,avg_frame_rate,"
                    "r_frame_rate,codec_tag_string,color_space,"
                    "color_transfer,color_primaries,sample_aspect_ratio,"
                    "display_aspect_ratio:"
                    "stream_tags=language,title,handler_name",
                    "-of", "json",
                    target_url
                ]

                clean_env = os.environ.copy()
                clean_env.pop('http_proxy', None)
                clean_env.pop('https_proxy', None)

                res = subprocess.run(
                    cmd,
                    capture_output=True,
                    text=True,
                    timeout=8.0,
                    env=clean_env
                )

                if res.stdout:
                    info = json.loads(res.stdout)

                    dur_str = info.get('format', {}).get('duration')
                    if dur_str:
                        d = float(dur_str)
                        if d > 0:
                            duration = d

                    for s in info.get('streams', []):
                        ctype = s.get('codec_type')
                        tags = s.get('tags') or {}
                        lang = tags.get('language', '')
                        title = tags.get('title') or tags.get('handler_name')

                        if ctype == 'video':
                            codec = (s.get('codec_name') or '').lower()
                            video_codec = codec

                            width = int(s.get('width') or 0)
                            height = int(s.get('height') or 0)
                            color_transfer = s.get('color_transfer') or ''

                            video_info = {
                                'width': width,
                                'height': height,
                                'profile': s.get('profile') or '',
                                'pix_fmt': s.get('pix_fmt') or '',
                                'level': s.get('level'),
                                'bit_rate': s.get('bit_rate'),
                                'avg_frame_rate': s.get('avg_frame_rate') or '',
                                'r_frame_rate': s.get('r_frame_rate') or '',
                                'codec_tag': s.get('codec_tag_string') or '',
                                'color_space': s.get('color_space') or '',
                                'color_transfer': color_transfer,
                                'color_primaries': s.get('color_primaries') or '',
                                'sample_aspect_ratio': s.get('sample_aspect_ratio') or '',
                                'display_aspect_ratio': s.get('display_aspect_ratio') or '',
                                'is_4k': width >= 3840 or height >= 2160,
                                'is_hdr': color_transfer.lower() in (
                                    'smpte2084', 'arib-std-b67'
                                )
                            }

                            if codec in ('hevc', 'h265', 'vp9', 'av1', 'mpeg2video', 'vc1'):
                                is_hevc = True
                            elif codec in ('h264', 'avc'):
                                is_hevc = False

                        elif ctype == 'audio':
                            audio_tracks.append({
                                'index': s.get('index'),
                                'stream_index': len(audio_tracks),
                                'codec': s.get('codec_name', ''),
                                'sample_rate': s.get('sample_rate'),
                                'channels': s.get('channels'),
                                'language': lang,
                                'title': title or (
                                    f"Audio {lang.upper()}"
                                    if lang else f"Traccia {len(audio_tracks) + 1}"
                                )
                            })

                        elif ctype == 'subtitle':
                            subtitle_tracks.append({
                                'index': s.get('index'),
                                'stream_index': len(subtitle_tracks),
                                'codec': s.get('codec_name', ''),
                                'language': lang,
                                'title': title or (
                                    f"Sottotitolo {lang.upper()}"
                                    if lang else f"Sottotitolo {len(subtitle_tracks) + 1}"
                                )
                            })

            except Exception as e:
                print(f"[FFprobe] Analisi stream non completata: {e}")

        res_tuple = (
            duration,
            is_hevc,
            audio_tracks,
            subtitle_tracks,
            video_codec,
            video_info
        )

        self.stream_info_cache[target_url] = res_tuple
        self.duration_cache[target_url] = duration

        return res_tuple

    def get_duration(self, target_url, hint_duration=0):
        dur = self.probe_stream(target_url, hint_duration)[0]
        return dur

    def get_vod_master_m3u8(self, target_url, duration, seg_duration=6.0, is_hevc=False, audio_tracks=None, subtitle_tracks=None, force_h264=False, video_codec='', owner_id=None, video_info=None):
        sid = secrets.token_urlsafe(18)
        sdir = os.path.join(self.temp_root, sid)
        os.makedirs(sdir, exist_ok=True)

        num_segments = max(1, int(math.ceil(duration / seg_duration)))
        audio_tracks = audio_tracks or []
        subtitle_tracks = subtitle_tracks or []

        with self.lock:
            if sid not in self.sessions:
                self.sessions[sid] = {
                    'target_url': target_url,
                    'owner_id': owner_id,
                    'duration': duration,
                    'seg_duration': seg_duration,
                    'num_segments': num_segments,
                    'dir': sdir,
                    'last_seen': time.time(),
                    'last_request_at': time.time(),
                    'proc': None,
                    'current_start_seg': 0,
                    'current_audio_track': 0,
                    'is_hevc': is_hevc,
                    'force_h264': force_h264,
                    'video_codec': video_codec,
                    'video_info': video_info or {},
                    'audio_tracks': audio_tracks,
                    'subtitle_tracks': subtitle_tracks
                }
            else:
                self.sessions[sid]['last_seen'] = time.time()
                self.sessions[sid]['last_request_at'] = time.time()
                self.sessions[sid]['duration'] = duration
                self.sessions[sid]['is_hevc'] = is_hevc
                self.sessions[sid]['force_h264'] = force_h264
                if video_codec:
                    self.sessions[sid]['video_codec'] = video_codec
                self.sessions[sid]['video_info'] = video_info or {}
                self.sessions[sid]['audio_tracks'] = audio_tracks
                self.sessions[sid]['subtitle_tracks'] = subtitle_tracks

        # RFC 8216 Compliant Master Multivariant Playlist
        # Enables Apple AVPlayer, Safari, and Android ExoPlayer to expose native Audio & Subtitle menus
        lines = [
            "#EXTM3U",
            "#EXT-X-VERSION:7",
            "#EXT-X-INDEPENDENT-SEGMENTS"
        ]

        # 1. Subtitles Renditions
        has_subs = bool(subtitle_tracks)
        if has_subs:
            for s in subtitle_tracks:
                s_idx = s.get('stream_index', 0)
                s_title = (s.get('title') or f"Sottotitolo {s_idx + 1}").replace('"', '')
                s_lang = s.get('language') or 'und'
                lines.append(
                    f'#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="{s_title}",DEFAULT=NO,AUTOSELECT=YES,FORCED=NO,LANGUAGE="{s_lang}",URI="{backend_url(f"/api/hls/{sid}/subs_{s_idx}.m3u8")}"'
                )

        # Codec declaration: always AVC/AAC for 100% universal browser compatibility
        codecs = 'codecs="avc1.640028,mp4a.40.2"'
        # The worker scales transcoded video to 1920x1080; copied video keeps
        # the source resolution, so declare the probed one when copying.
        resolution = '1920x1080'
        if not self._needs_video_transcode({
            'force_h264': force_h264, 'video_codec': video_codec,
            'is_hevc': is_hevc, 'video_info': video_info or {},
        }):
            w = int((video_info or {}).get('width') or 0)
            h = int((video_info or {}).get('height') or 0)
            if w > 0 and h > 0:
                resolution = f'{w}x{h}'
        stream_inf = [
            '#EXT-X-STREAM-INF:BANDWIDTH=10000000',
            'AVERAGE-BANDWIDTH=6000000',
            f'RESOLUTION={resolution}',
            codecs
        ]
        if has_subs:
            stream_inf.append('SUBTITLES="subs"')

        lines.append(','.join(stream_inf))
        lines.append(backend_url(f"/api/hls/{sid}/index.m3u8"))

        m3u8_bytes = ("\n".join(lines) + "\n").encode('utf-8')
        return sid, m3u8_bytes

    def _needs_video_transcode(self, sess):
        """Decide whether the HLS worker must transcode video to H.264.

        Video copy is used ONLY when the probe positively identified H.264
        video in 8-bit yuv420p -- the only pixel format every browser MSE
        stack decodes -- and no force_h264 request is active. Everything
        else keeps the previous behaviour (transcode): unknown codec
        (probe failed or ffprobe missing), non-H.264 codec, 10-bit or
        4:2:2/4:4:4 pixel formats, and explicit force_h264. A probe hiccup
        therefore never breaks streams that used to play.
        """
        if sess.get('force_h264', False):
            return True
        video_codec = (sess.get('video_codec') or '').lower()
        if video_codec not in ('h264', 'avc'):
            return True
        if sess.get('is_hevc', False):
            return True
        pix_fmt = ((sess.get('video_info') or {}).get('pix_fmt') or '').lower()
        if pix_fmt and pix_fmt != 'yuv420p':
            return True
        return False

    def _get_variant_key(self, sess, audio_track):
        """Return a stable cache/worker key for one audio + video rendition."""
        video_codec = (sess.get('video_codec') or '').lower()
        video_mode = 'h264' if self._needs_video_transcode(sess) else 'copy'
        raw_key = f"audio={int(audio_track)}|video={video_mode}|codec={video_codec}"
        return hashlib.sha256(raw_key.encode('utf-8')).hexdigest()[:12]

    def _get_variant_dir(self, sess, audio_track):
        """Keep init fragments and media segments isolated per rendition."""
        base_dir = sess.get('dir')
        if not base_dir:
            return None
        variant_key = self._get_variant_key(sess, audio_track)
        variant_dir = os.path.join(base_dir, f"variant_{variant_key}")
        os.makedirs(variant_dir, exist_ok=True)
        return variant_dir

    def get_vod_media_m3u8(self, sid, audio_track=0):
        with self.lock:
            sess = self.sessions.get(sid)
            if not sess:
                return None
            sess['last_seen'] = time.time()
            sess['last_request_at'] = time.time()
            duration = sess.get('duration', 7200.0)
            seg_duration = sess.get('seg_duration', 6.0)
            num_segments = sess.get('num_segments', max(1, int(math.ceil(duration / seg_duration))))
            target_url = sess.get('target_url')
            sdir = self._get_variant_dir(sess, audio_track)
            variant_key = self._get_variant_key(sess, audio_track)

        lines = [
            "#EXTM3U",
            "#EXT-X-VERSION:7",
            f"#EXT-X-TARGETDURATION:{int(seg_duration) + 1}",
            "#EXT-X-MEDIA-SEQUENCE:0",
            "#EXT-X-PLAYLIST-TYPE:VOD",
            f'#EXT-X-MAP:URI="{backend_url(f"/api/hls/{sid}/init.mp4?audio_track={audio_track}")}"'
        ]

        for i in range(num_segments):
            if i == num_segments - 1:
                last_dur = duration - (i * seg_duration)
                if last_dur <= 0:
                    last_dur = seg_duration
                lines.append(f"#EXTINF:{last_dur:.6f},")
            else:
                lines.append(f"#EXTINF:{seg_duration:.6f},")
            lines.append(backend_url(f"/api/hls/{sid}/seg_{i:04d}.m4s?audio_track={audio_track}"))

        lines.append("#EXT-X-ENDLIST")
        m3u8_bytes = ("\n".join(lines) + "\n").encode('utf-8')

        if target_url and sdir:
            session_lock = self._get_session_lock(sid)
            if session_lock is None:
                return None

            with session_lock:
                with self.lock:
                    current = self.sessions.get(sid)
                    if current is not sess:
                        return None
                    proc = current.get('proc')
                    current_audio = current.get('current_audio_track', 0)
                    current_variant = current.get('current_variant_key')
                    worker_alive = proc is not None and proc.poll() is None

                if not worker_alive or current_audio != audio_track or current_variant != variant_key:
                    self._ensure_background_worker(
                        sid, target_url, sdir, start_seg=0, audio_track=audio_track
                    )

        return m3u8_bytes

    def get_subs_m3u8(self, sid, track_index=0):
        with self.lock:
            sess = self.sessions.get(sid)
            if not sess:
                return None
            sess['last_seen'] = time.time()
            sess['last_request_at'] = time.time()
            duration = sess.get('duration', 7200.0)
            target_url = sess.get('target_url')

        if not target_url:
            return None

        lines = [
            "#EXTM3U",
            "#EXT-X-VERSION:3",
            f"#EXT-X-TARGETDURATION:{int(duration) + 1}",
            "#EXT-X-MEDIA-SEQUENCE:0",
            "#EXT-X-PLAYLIST-TYPE:VOD",
            f"#EXTINF:{duration:.6f},",
            backend_url(f"/api/subtitles?url={urllib.parse.quote(target_url, safe='')}&track_index={track_index}"),
            "#EXT-X-ENDLIST"
        ]
        return ("\n".join(lines) + "\n").encode('utf-8')

    def _ensure_background_worker(self, sid, target_url, sdir, start_seg=0, audio_track=0):
        session_lock = self._get_session_lock(sid)
        if session_lock is None:
            return

        with session_lock:
            with self.lock:
                sess = self.sessions.get(sid)
                if not sess:
                    return

                proc = sess.get('proc')
                cur_start = sess.get('current_start_seg', 0)
                cur_audio = sess.get('current_audio_track', 0)
                variant_key = self._get_variant_key(sess, audio_track)
                cur_variant = sess.get('current_variant_key')

                if proc and proc.poll() is None and cur_audio == audio_track and cur_variant == variant_key:
                    if 0 <= (start_seg - cur_start) <= 5:
                        return

                old_proc = proc
                old_log = sess.get('log_file')
                sess['proc'] = None
                sess['log_file'] = None

                seg_duration = sess.get('seg_duration', 6.0)
                audio_tracks = list(sess.get('audio_tracks', []))

            # Stop the previous process without holding the global lock.
            if old_proc is not None:
                try:
                    if old_proc.poll() is None:
                        old_proc.terminate()
                        old_proc.wait(timeout=2)
                except Exception:
                    try:
                        old_proc.kill()
                        old_proc.wait(timeout=2)
                    except Exception:
                        pass

            if old_log:
                try:
                    old_log.close()
                except Exception:
                    pass

            ffmpeg_path = find_ffmpeg()
            if not ffmpeg_path:
                return

            clean_env = os.environ.copy()
            clean_env.pop('http_proxy', None)
            clean_env.pop('https_proxy', None)

            target_audio_track = audio_track
            if target_audio_track == 0:
                for a in audio_tracks:
                    l = (a.get('language') or '').lower()
                    t = (a.get('title') or '').lower()
                    if any(k in l or k in t for k in ('ita', 'it', 'italian', 'italiano')):
                        target_audio_track = a.get('stream_index', 0)
                        break

            cmd = [
                ffmpeg_path,
                "-y",
                "-hide_banner",
                "-loglevel", "warning",
            ]
            if target_url.startswith(('http://', 'https://')):
                cmd.extend([
                    "-reconnect", "1",
                    "-reconnect_streamed", "1",
                    "-reconnect_delay_max", "5",
                    "-probesize", "2097152",
                    "-analyzeduration", "5000000",
                    "-fflags", "+genpts+discardcorrupt",
                    "-user_agent", "IPTVSmartersPlayer",
                    "-headers", "Accept: */*\r\n",
                ])

            if start_seg > 0:
                seek_secs = start_seg * seg_duration
                cmd.extend(["-ss", f"{seek_secs:.2f}"])
            cmd.extend(["-i", target_url])

            cmd.extend([
                "-map", "0:v:0?",
                "-map", f"0:a:{target_audio_track}?" if target_audio_track >= 0 else "0:a?",
            ])

            # Transcode only when the source is not already browser-playable
            # H.264 (see _needs_video_transcode). H.264 sources are copied:
            # no re-encode, no scaling, no video bitrate/preset -- audio is
            # still converted to AAC as before.
            need_video_transcode = self._needs_video_transcode(sess)
            if need_video_transcode:
                if getattr(self, 'has_nvenc', False):
                    cmd.extend([
                        "-c:v", "h264_nvenc",
                        "-vf", "setpts=PTS-STARTPTS,scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2",
                        "-pix_fmt", "yuv420p",
                        "-preset", "p1",
                        "-b:v", "6000k",
                        "-maxrate", "8000k",
                        "-bufsize", "12000k",
                        "-g", "180",
                        "-keyint_min", "1",
                        "-forced-idr", "1",
                        "-force_key_frames", "expr:gte(t,n_forced*6)"
                    ])
                else:
                    cmd.extend([
                        "-c:v", "libx264",
                        "-vf", "setpts=PTS-STARTPTS,scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2",
                        "-pix_fmt", "yuv420p",
                        "-preset", "ultrafast",
                        "-tune", "zerolatency",
                        "-threads", "0",
                        "-crf", "22",
                        "-g", "180",
                        "-keyint_min", "1",
                        "-sc_threshold", "0",
                        "-force_key_frames", "expr:gte(t,n_forced*6)"
                    ])
            else:
                cmd.extend(["-c:v", "copy"])

            cmd.extend([
                "-c:a", "aac",
                "-b:a", "192k",
                "-ac", "2",
                "-ar", "48000",
                "-af", "aresample=async=1000,asetpts=PTS-STARTPTS,volume=1.25",
                "-max_muxing_queue_size", "2048",
                "-avoid_negative_ts", "make_zero",
                "-f", "hls",
                "-hls_time", str(int(seg_duration)),
                "-hls_list_size", "0",
                "-hls_segment_type", "fmp4",
                "-hls_fmp4_init_filename", "init.mp4",
                "-hls_flags", "independent_segments+temp_file",
                "-start_number", str(start_seg),
                "-hls_segment_filename", "seg_%04d.m4s",
                f"internal_{audio_track}_{start_seg}.m3u8"
            ])

            log_f = None
            new_proc = None
            try:
                log_p = os.path.join(sdir, "ffmpeg.log")
                log_f = open(log_p, "ab")
                new_proc = subprocess.Popen(
                    cmd,
                    cwd=sdir,
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL,
                    stderr=log_f,
                    env=clean_env
                )

                with self.lock:
                    if self.sessions.get(sid) is not sess:
                        attach = False
                    else:
                        sess['log_file'] = log_f
                        sess['proc'] = new_proc
                        sess['current_start_seg'] = start_seg
                        sess['current_audio_track'] = audio_track
                        sess['current_variant_key'] = variant_key
                        attach = True

                if not attach:
                    try:
                        new_proc.terminate()
                        new_proc.wait(timeout=2)
                    except Exception:
                        try:
                            new_proc.kill()
                            new_proc.wait(timeout=2)
                        except Exception:
                            pass
                    log_f.close()

            except Exception as e:
                if new_proc is not None:
                    try:
                        new_proc.terminate()
                        new_proc.wait(timeout=2)
                    except Exception:
                        try:
                            new_proc.kill()
                            new_proc.wait(timeout=2)
                        except Exception:
                            pass
                if log_f:
                    try:
                        log_f.close()
                    except Exception:
                        pass
                print(f"[Worker Error] {e}")

    def get_or_create_segment(self, sid, seg_name, audio_track=0):
        with self.lock:
            sess = self.sessions.get(sid)
            if not sess:
                return None
            sess['last_seen'] = time.time()
            sess['last_request_at'] = time.time()
            target_url = sess.get('target_url')
            seg_duration = sess.get('seg_duration', 6.0)
            variant_key = self._get_variant_key(sess, audio_track)
            sdir = self._get_variant_dir(sess, audio_track)

        if not sdir:
            return None
        seg_path = os.path.join(sdir, seg_name)

        # A completed segment is immutable for this VOD session and can be served immediately.
        if os.path.isfile(seg_path) and os.path.getsize(seg_path) > 0:
            return seg_path
        if not target_url:
            return None

        session_lock = self._get_session_lock(sid)
        if session_lock is None:
            return None

        if seg_name == 'init.mp4':
            with session_lock:
                with self.lock:
                    if self.sessions.get(sid) is not sess:
                        return None
                if os.path.isfile(seg_path) and os.path.getsize(seg_path) > 0:
                    return seg_path
                with self.lock:
                    proc = sess.get('proc')
                    current_variant = sess.get('current_variant_key')
                    worker_matches = (
                        proc is not None and proc.poll() is None
                        and current_variant == variant_key
                        and sess.get('current_audio_track', 0) == audio_track
                    )
                if not worker_matches:
                    self._ensure_background_worker(sid, target_url, sdir, start_seg=0, audio_track=audio_track)

            deadline = time.time() + 25.0
            while time.time() < deadline:
                if os.path.isfile(seg_path) and os.path.getsize(seg_path) > 0:
                    return seg_path
                time.sleep(0.1)
            return None

        match = re.fullmatch(r'seg_(\d+)\.(?:m4s|ts)', seg_name)
        if not match:
            return None
        seg_idx = int(match.group(1))

        # Decide whether this request belongs to the current sequential worker or
        # represents a seek. A jump of more than five segments (about 30 seconds)
        # restarts FFmpeg at the requested segment instead of waiting for it to
        # process every segment between the old and new positions.
        with session_lock:
            with self.lock:
                if self.sessions.get(sid) is not sess:
                    return None
            if os.path.isfile(seg_path) and os.path.getsize(seg_path) > 0:
                return seg_path
            with self.lock:
                proc = sess.get('proc')
                cur_start = sess.get('current_start_seg', 0)
                cur_audio = sess.get('current_audio_track', 0)
                cur_variant = sess.get('current_variant_key')
                worker_alive = proc is not None and proc.poll() is None

            # A late request for a segment before the active seek position is
            # stale (usually an aborted hls.js request). Do not rewind the worker.
            if seg_idx < cur_start:
                return None

            needs_restart = (
                not worker_alive or
                cur_audio != audio_track or
                cur_variant != variant_key or
                seg_idx > cur_start + 5
            )
            if needs_restart:
                self._ensure_background_worker(
                    sid, target_url, sdir, start_seg=seg_idx, audio_track=audio_track
                )

        # Wait for the requested fragment. If FFmpeg exits, restart once at the
        # exact requested position; do not loop indefinitely on a dead worker.
        for attempt in range(2):
            deadline = time.time() + 25.0
            while time.time() < deadline:
                if os.path.isfile(seg_path) and os.path.getsize(seg_path) > 0:
                    return seg_path
                time.sleep(0.1)
                with self.lock:
                    current_sess = self.sessions.get(sid)
                    if current_sess is not None:
                        current_sess['last_request_at'] = time.time()
                        proc = current_sess.get('proc')
                    else:
                        proc = None
                    worker_alive = proc is not None and proc.poll() is None
                if not worker_alive:
                    break

            if attempt == 0:
                with session_lock:
                    with self.lock:
                        if self.sessions.get(sid) is not sess:
                            return None
                    if os.path.isfile(seg_path) and os.path.getsize(seg_path) > 0:
                        return seg_path
                    self._ensure_background_worker(
                        sid, target_url, sdir, start_seg=seg_idx, audio_track=audio_track
                    )
            else:
                break

        # Log the tail of FFmpeg output to make future failures diagnosable.
        try:
            log_p = os.path.join(sdir, 'ffmpeg.log')
            if os.path.exists(log_p):
                with open(log_p, 'r', encoding='utf-8', errors='ignore') as log_file:
                    err_txt = log_file.read()[-500:]
                if err_txt:
                    print(f'[HLS seg_{seg_idx} timeout] {err_txt}')
        except Exception:
            pass
        return None

HLS_STREAM_MGR = HLSStreamManager()


class IPTVRequestHandler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=PUBLIC_DIR, **kwargs)

    def _origin_allowed(self):
        origin = self.headers.get('Origin', '').rstrip('/')
        return not origin or origin in ALLOWED_ORIGINS

    def _client_ip(self):
        return _resolve_client_ip(self.headers, self.client_address[0],
                                  TRUST_PROXY)

    def _check_rate_limit(self):
        """Enforce the per-IP rate limit. Returns True when the request may
        proceed; otherwise sends 429 with Retry-After and a JSON body and
        returns False. Exempt routes never reach the limiter."""
        if not RATE_LIMIT_ENABLED:
            return True
        category = _rate_limit_category(self.path, self.command)
        if category is None:
            return True
        allowed, retry_after = RATE_LIMITER.allow(self._client_ip(), category)
        if allowed:
            return True
        body = json.dumps({
            'error': 'Troppe richieste',
            'detail': 'Limite di richieste superato, riprova tra poco.',
            'retry_after': retry_after,
        }, ensure_ascii=False).encode('utf-8')
        self.send_response(429)
        self.end_cors_headers(content_type='application/json; charset=utf-8')
        self.send_header('Retry-After', str(retry_after))
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)
        return False

    def _send_allow_origin(self):
        """Send Access-Control-Allow-Origin echoing the request Origin, but
        only when it is in ALLOWED_ORIGINS. Otherwise send nothing: a
        wildcard would let any website read proxied/media responses, and
        requests without Origin (native players, curl) do not need it."""
        origin = self.headers.get('Origin', '').rstrip('/')
        if origin in ALLOWED_ORIGINS:
            self.send_header('Access-Control-Allow-Origin', origin)

    def send_header(self, keyword, value):
        if keyword.lower() == 'access-control-allow-origin' and value == '*':
            origin = self.headers.get('Origin', '').rstrip('/')
            if origin in ALLOWED_ORIGINS:
                value = origin
            else:
                # Never emit a wildcard: only an explicitly allowed origin
                # is echoed. Requests without Origin (native players, curl)
                # do not need the header, and a disallowed Origin must not
                # receive '*' (defense in depth: do_GET/do_HEAD/do_OPTIONS
                # already reject disallowed origins with 403).
                return
        super().send_header(keyword, value)

    def end_headers(self):
        # Do NOT send no-store on media streams or proxy/transcode/hls responses (breaks iOS AVPlayer playback)
        path_lower = getattr(self, 'path', '').lower()
        is_media = any(ext in path_lower for ext in ('/api/proxy', '/api/transcode', '/api/live_transcode', '/api/hls', '.ts', '.m3u8', '.mp4', '.mkv', '.avi', '.mov', '.mp3'))
        if not is_media:
            self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
            self.send_header('Pragma', 'no-cache')
            self.send_header('Expires', '0')
        super().end_headers()

    def end_cors_headers(self, content_type="application/json"):
        origin = self.headers.get('Origin', '').rstrip('/')
        if origin in ALLOWED_ORIGINS:
            self.send_header('Access-Control-Allow-Origin', origin)
        self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', '*')
        self.send_header('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type')
        self.send_header('Content-Type', content_type)

    def do_OPTIONS(self):
        if not self._origin_allowed():
            self.send_error(403, 'Origin non autorizzata')
            return
        self.send_response(200)
        self.end_cors_headers()
        self.send_header('Content-Length', '0')
        self.end_headers()

    def do_HEAD(self):
        if not self._origin_allowed():
            self.send_error(403, 'Origin non autorizzata')
            return
        if not self._check_rate_limit():
            return

        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == '/api/hls/master.m3u8' or path.startswith('/api/hls/'):
            self.send_response(200)
            self._send_allow_origin()
            self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')

            if path.endswith('.m3u8'):
                ct = 'application/vnd.apple.mpegurl'
            elif path.endswith('.ts'):
                ct = 'video/mp2t'
            else:
                ct = 'video/mp4'

            self.send_header('Content-Type', ct)
            self.send_header('Accept-Ranges', 'bytes')
            self.end_headers()
            return

        if path == '/api/proxy':
            self.handle_proxy(is_head=True)
            return

        if path == '/api/transcode':
            self.handle_transcode(is_head=True)
            return

        if path == '/api/live_transcode':
            self.handle_live_transcode(is_head=True)
            return

        super().do_HEAD()
    def _deny_unsafe_target(self, target_url, is_head=False):
        allowed, reason = _validate_external_http_url(target_url)
        if allowed:
            return False
        body = ('{"error":"Destinazione non consentita","detail":"%s"}' % reason).encode('utf-8')
        self.send_response(403)
        self.end_cors_headers()
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        if not is_head:
            self.wfile.write(body)
        return True

    def handle_proxy(self, is_head=False):
        # Extract target_url safely from self.path without losing query parameters after '&'
        prefix = '/api/proxy?url='
        if self.path.startswith(prefix):
            target_url = self.path[len(prefix):]
        else:
            parsed = urllib.parse.urlparse(self.path)
            qs = urllib.parse.parse_qs(parsed.query)
            target_url = qs.get('url', [None])[0]

        if not target_url:
            body = b'{"error": "Parametro url mancante"}'
            self.send_response(400)
            self.end_cors_headers()
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            if not is_head:
                self.wfile.write(body)
            return

        # Decode if percent-encoded
        if target_url.startswith('http%3A') or target_url.startswith('https%3A') or '%2F' in target_url:
            target_url = urllib.parse.unquote(target_url)

        # Safely unwrap recursive/nested proxy URLs
        for _ in range(5):
            m = re.match(r'^(?:https?://[^/]+)?/api/proxy\?url=(.+)$', target_url)
            if m:
                target_url = urllib.parse.unquote(m.group(1))
            else:
                break

        if self._deny_unsafe_target(target_url, is_head=is_head):
            return

        # Detect whether this is an API call or a media stream
        lower_url = target_url.lower()
        is_mkv = lower_url.endswith('.mkv') or ('.mkv?' in lower_url) or lower_url.endswith('.avi') or ('.avi?' in lower_url) or lower_url.endswith('.flv') or ('.flv?' in lower_url)
        is_media_stream = any(lower_url.endswith(ext) or (ext + '?') in lower_url for ext in ('.ts', '.m3u8', '.mp4', '.mkv', '.avi', '.mov', '.flv'))
        is_api_request = (
            'player_api.php' in lower_url or
            'get.php' in lower_url or
            'xmltv' in lower_url or
            '/api/' in lower_url or
            ('action=' in lower_url and not is_media_stream)
        )

        # High-speed API Cache lookup for instant category & stream list retrieval
        if is_api_request:
            with API_CACHE_LOCK:
                cached_entry = API_CACHE.get(target_url)
                if cached_entry:
                    c_time, c_status, c_type, c_body = cached_entry
                    if time.time() - c_time < API_CACHE_TTL:
                        self.send_response(c_status)
                        self._send_allow_origin()
                        self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
                        self.send_header('Access-Control-Allow-Headers', '*')
                        self.send_header('Access-Control-Expose-Headers', '*')
                        self.send_header('Content-Type', c_type)
                        accept_enc = self.headers.get('Accept-Encoding', '').lower()
                        if 'gzip' in accept_enc and len(c_body) > 1024:
                            gz_data = gzip.compress(c_body)
                            self.send_header('Content-Encoding', 'gzip')
                            self.send_header('Content-Length', str(len(gz_data)))
                            self.end_headers()
                            if not is_head:
                                self.wfile.write(gz_data)
                        else:
                            self.send_header('Content-Length', str(len(c_body)))
                            self.end_headers()
                            if not is_head:
                                self.wfile.write(c_body)
                        return

        # Real-time remuxing: if remux=1 requested, or if MKV/AVI container, delegate to FFmpeg remuxer
        want_remux = ('remux=1' in self.path or 'remux=true' in self.path)
        if (is_mkv or want_remux) and find_ffmpeg():
            return self.handle_transcode(is_head=is_head, override_url=target_url)

        req_headers = {
            'User-Agent': 'IPTVSmartersPlayer' if not is_api_request else 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            'Accept': '*/*',
            'Connection': 'keep-alive',
        }
        if is_api_request:
            req_headers['Accept-Encoding'] = 'gzip, deflate'
        # Forward Range header for partial content (seeking VOD, TS chunks)
        if 'Range' in self.headers:
            req_headers['Range'] = self.headers['Range']

        # 1. Primary engine: connection-pooled session (supports automatic gzip decompression, SSL bypass, redirects)
        try:
            http_client = GLOBAL_SESSION if GLOBAL_SESSION else requests

            resp, unsafe_reason = _fetch_requests_validated(
                http_client, target_url, req_headers, timeout=20
            )
            if resp is None:
                body = (
                    '{"error":"Destinazione non consentita","detail":"%s"}'
                    % (unsafe_reason or 'Redirect non consentito')
                ).encode('utf-8')
                self.send_response(403)
                self.end_cors_headers()
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                if not is_head:
                    self.wfile.write(body)
                return
            # If IPTV server blocks the initial User-Agent with 403, retry with VLC User-Agent
            if resp.status_code == 403:
                try:
                    resp.close()
                except Exception:
                    pass
                req_headers['User-Agent'] = 'VLC/3.0.20 LibVLC/3.0.20'
                resp, unsafe_reason = _fetch_requests_validated(
                    http_client, target_url, req_headers, timeout=20
                )
                if resp is None:
                    body = (
                        '{"error":"Destinazione non consentita","detail":"%s"}'
                        % (unsafe_reason or 'Redirect non consentito')
                    ).encode('utf-8')
                    self.send_response(403)
                    self.end_cors_headers()
                    self.send_header('Content-Length', str(len(body)))
                    self.end_headers()
                    if not is_head:
                        self.wfile.write(body)
                    return
            actual_url = resp.url or target_url
            status_code = resp.status_code
            content_type = resp.headers.get('Content-Type', 'application/octet-stream')

            is_m3u8 = (
                '.m3u8' in target_url.lower() or
                '.m3u8' in actual_url.lower() or
                'mpegurl' in content_type.lower() or
                'application/x-mpegurl' in content_type.lower() or
                'vnd.apple.mpegurl' in content_type.lower()
            )

            # Check if this is an M3U8 playlist to rewrite
            stream_iter = None
            first_chunk = None

            if is_m3u8 and not is_head and 'video/' not in content_type.lower():
                stream_iter = resp.iter_content(chunk_size=65536)
                try:
                    first_chunk = next(stream_iter)
                except StopIteration:
                    first_chunk = b''
                except Exception:
                    first_chunk = b''

                # Check if the content is binary MPEG-TS (starts with 0x47 sync byte) or actual M3U8 text
                is_ts_binary = bool(first_chunk and (first_chunk.startswith(b'\x47') or b'\x00' in first_chunk[:64]))
                is_real_m3u8 = (
                    not is_ts_binary and
                    bool(first_chunk) and
                    (first_chunk.startswith(b'#EXTM3U') or b'#EXT-X-' in first_chunk[:512] or b'#EXTINF' in first_chunk[:512])
                )

                if is_real_m3u8:
                    chunks = [first_chunk]
                    total_bytes = len(first_chunk)
                    try:
                        for chunk in stream_iter:
                            chunks.append(chunk)
                            total_bytes += len(chunk)
                            if total_bytes > 2 * 1024 * 1024:
                                break
                    except Exception:
                        pass
                    raw_bytes = b''.join(chunks)
                    try:
                        raw_text = raw_bytes.decode('utf-8', errors='replace')
                        rewritten_text = rewrite_m3u8(raw_text, actual_url)
                        rewritten_bytes = rewritten_text.encode('utf-8')

                        self.send_response(200)
                        self._send_allow_origin()
                        self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
                        self.send_header('Access-Control-Allow-Headers', '*')
                        self.send_header('Access-Control-Expose-Headers', '*')
                        self.send_header('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8')
                        self.send_header('Content-Length', str(len(rewritten_bytes)))
                        self.end_headers()
                        self.wfile.write(rewritten_bytes)
                        return
                    except Exception:
                        pass
                elif is_ts_binary:
                    # Upstream returned raw MPEG-TS despite .m3u8 in the URL
                    content_type = 'video/mp2t'
                    is_m3u8 = False

            # For JSON API requests, deliver decompressed content cleanly and cache in memory
            if is_api_request or 'application/json' in content_type.lower():
                body_bytes = resp.content  # requests handles gzip/deflate automatically
                if status_code == 200:
                    _api_cache_put(target_url, (time.time(), status_code, content_type, body_bytes))

                self.send_response(status_code)
                self._send_allow_origin()
                self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
                self.send_header('Access-Control-Allow-Headers', '*')
                self.send_header('Access-Control-Expose-Headers', '*')
                self.send_header('Content-Type', content_type)

                accept_enc = self.headers.get('Accept-Encoding', '').lower()
                if 'gzip' in accept_enc and len(body_bytes) > 1024:
                    gz_data = gzip.compress(body_bytes)
                    self.send_header('Content-Encoding', 'gzip')
                    self.send_header('Content-Length', str(len(gz_data)))
                    self.end_headers()
                    if not is_head:
                        self.wfile.write(gz_data)
                else:
                    self.send_header('Content-Length', str(len(body_bytes)))
                    self.end_headers()
                    if not is_head:
                        self.wfile.write(body_bytes)
                return

            # For regular streams (TS, MP4, MKV)
            # Ensure correct MIME type for video media streams so Safari & mobile browsers won't reject with MediaError Code 4
            if is_media_stream or '/movie/' in lower_url or '/series/' in lower_url or '/live/' in lower_url:
                if is_m3u8:
                    content_type = 'application/vnd.apple.mpegurl'
                elif lower_url.endswith('.ts') or '.ts?' in lower_url or '.ts&' in lower_url:
                    content_type = 'video/mp2t'
                elif not is_api_request:
                    content_type = 'video/mp4'

            # If the upstream returned 200 OK despite client requesting Range (some IPTV CDNs ignore Range headers),
            # synthesize a 206 Partial Content response for Safari/AVPlayer so it does not fail with Code 4!
            client_range = self.headers.get('Range')
            total_content_len = int(resp.headers.get('Content-Length', 0))
            is_synthesized_range = False
            r_start, r_end, bytes_to_send = 0, 0, None

            if status_code == 200 and client_range and client_range.startswith('bytes=') and not is_m3u8:
                try:
                    rng_val = client_range[6:].split('-')
                    r_start = int(rng_val[0]) if rng_val[0] else 0
                    if len(rng_val) > 1 and rng_val[1]:
                        r_end = int(rng_val[1])
                    else:
                        r_end = (total_content_len - 1) if total_content_len > 0 else (r_start + 1048575)
                    if total_content_len > 0:
                        r_end = min(r_end, total_content_len - 1)

                    status_code = 206
                    is_synthesized_range = True
                    bytes_to_send = max(0, r_end - r_start + 1)
                except Exception:
                    is_synthesized_range = False

            self.send_response(status_code)
            self._send_allow_origin()
            self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
            self.send_header('Access-Control-Allow-Headers', '*')
            self.send_header('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type')
            self.send_header('Content-Type', content_type)

            if is_synthesized_range:
                self.send_header('Content-Range', f"bytes {r_start}-{r_end}/{total_content_len if total_content_len > 0 else '*'}")
                self.send_header('Content-Length', str(bytes_to_send))
            else:
                if 'Content-Length' in resp.headers:
                    self.send_header('Content-Length', resp.headers['Content-Length'])
                if 'Content-Range' in resp.headers:
                    self.send_header('Content-Range', resp.headers['Content-Range'])

            if 'Accept-Ranges' in resp.headers:
                self.send_header('Accept-Ranges', resp.headers['Accept-Ranges'])
            else:
                self.send_header('Accept-Ranges', 'bytes')
            self.send_header('Cache-Control', 'public, max-age=3600')
            self.end_headers()

            if is_head:
                return

            if is_synthesized_range and bytes_to_send is not None:
                bytes_left = bytes_to_send
                current_offset = 0
                for chunk in resp.iter_content(chunk_size=65536):
                    if not chunk or bytes_left <= 0:
                        break
                    chunk_len = len(chunk)
                    if current_offset + chunk_len <= r_start:
                        current_offset += chunk_len
                        continue
                    start_in_chunk = max(0, r_start - current_offset)
                    slice_len = min(chunk_len - start_in_chunk, bytes_left)
                    try:
                        self.wfile.write(chunk[start_in_chunk:start_in_chunk + slice_len])
                        bytes_left -= slice_len
                        current_offset += chunk_len
                    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                        break
                return

            if first_chunk:
                try:
                    self.wfile.write(first_chunk)
                    self.wfile.flush()
                except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                    return

            iterator = stream_iter if stream_iter is not None else resp.iter_content(chunk_size=65536)
            for chunk in iterator:
                if not chunk:
                    break
                try:
                    self.wfile.write(chunk)
                    self.wfile.flush()
                except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                    break
            return

        except Exception as req_err:
            # Fallback to urllib if requests fails
            try:
                resp, unsafe_reason = _urllib_open_validated(target_url, req_headers, timeout=30)
                if resp is None:
                    body = (
                        '{"error":"Destinazione non consentita","detail":"%s"}'
                        % (unsafe_reason or 'Redirect non consentito')
                    ).encode('utf-8')
                    self.send_response(403)
                    self.end_cors_headers()
                    self.send_header('Content-Length', str(len(body)))
                    self.end_headers()
                    if not is_head:
                        self.wfile.write(body)
                    return
                actual_url = resp.geturl() or target_url

                status_code = resp.status
                content_type = resp.headers.get('Content-Type', 'application/octet-stream')
                content_length = resp.headers.get('Content-Length')
                content_range = resp.headers.get('Content-Range')
                accept_ranges = resp.headers.get('Accept-Ranges', 'bytes')
                content_encoding = resp.headers.get('Content-Encoding', '').lower()

                is_m3u8 = (
                    '.m3u8' in target_url.lower() or
                    '.m3u8' in actual_url.lower() or
                    'mpegurl' in content_type.lower()
                )

                if is_m3u8 and not is_head and 'video/' not in content_type.lower():
                    first_chunk = resp.read(65536)
                    is_ts_binary = bool(first_chunk and (first_chunk.startswith(b'\x47') or b'\x00' in first_chunk[:64]))
                    is_real_m3u8 = (
                        not is_ts_binary and
                        bool(first_chunk) and
                        (first_chunk.startswith(b'#EXTM3U') or b'#EXT-X-' in first_chunk[:512] or b'#EXTINF' in first_chunk[:512])
                    )
                    if is_real_m3u8:
                        rest = resp.read(2 * 1024 * 1024)
                        raw_data = first_chunk + rest
                        if content_encoding == 'gzip' or raw_data.startswith(b'\x1f\x8b'):
                            try:
                                raw_data = gzip.decompress(raw_data)
                            except Exception:
                                pass
                        text = raw_data.decode('utf-8', errors='replace')
                        rewritten_text = rewrite_m3u8(text, actual_url)
                        rewritten_bytes = rewritten_text.encode('utf-8')
                        self.send_response(200)
                        self._send_allow_origin()
                        self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
                        self.send_header('Access-Control-Allow-Headers', '*')
                        self.send_header('Access-Control-Expose-Headers', '*')
                        self.send_header('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8')
                        self.send_header('Content-Length', str(len(rewritten_bytes)))
                        self.end_headers()
                        self.wfile.write(rewritten_bytes)
                        return

                    # Not real M3U8: stream first_chunk followed by remaining chunks directly
                    if is_ts_binary:
                        content_type = 'video/mp2t'
                    self.send_response(status_code)
                    self._send_allow_origin()
                    self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
                    self.send_header('Access-Control-Allow-Headers', '*')
                    self.send_header('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type')
                    self.send_header('Content-Type', content_type)
                    if content_length:
                        self.send_header('Content-Length', content_length)
                    if content_range:
                        self.send_header('Content-Range', content_range)
                    self.send_header('Accept-Ranges', accept_ranges or 'bytes')
                    self.send_header('Cache-Control', 'public, max-age=3600')
                    self.end_headers()
                    if not is_head:
                        if first_chunk:
                            try:
                                self.wfile.write(first_chunk)
                                self.wfile.flush()
                            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                                return
                        while True:
                            chunk = resp.read(65536)
                            if not chunk:
                                break
                            try:
                                self.wfile.write(chunk)
                                self.wfile.flush()
                            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                                break
                    return

                # If JSON API request, read up to 10MB cleanly
                if is_api_request or 'application/json' in content_type.lower():
                    raw_data = resp.read(10 * 1024 * 1024)
                    if content_encoding == 'gzip' or raw_data.startswith(b'\x1f\x8b'):
                        try:
                            raw_data = gzip.decompress(raw_data)
                        except Exception:
                            pass
                    self.send_response(status_code)
                    self._send_allow_origin()
                    self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
                    self.send_header('Access-Control-Allow-Headers', '*')
                    self.send_header('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type')
                    self.send_header('Content-Type', content_type)
                    self.send_header('Content-Length', str(len(raw_data)))
                    self.end_headers()
                    if not is_head:
                        self.wfile.write(raw_data)
                    return

                # Otherwise media stream: chunked streaming!
                if is_media_stream or '/movie/' in lower_url or '/series/' in lower_url or '/live/' in lower_url:
                    if lower_url.endswith('.ts') or '.ts?' in lower_url or content_type == 'video/mp2t':
                        content_type = 'video/mp2t'
                    elif not is_api_request:
                        content_type = 'video/mp4'

                self.send_response(status_code)
                self._send_allow_origin()
                self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
                self.send_header('Access-Control-Allow-Headers', '*')
                self.send_header('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type')
                self.send_header('Content-Type', content_type)
                if content_length:
                    self.send_header('Content-Length', content_length)
                if content_range:
                    self.send_header('Content-Range', content_range)
                self.send_header('Accept-Ranges', accept_ranges or 'bytes')
                self.send_header('Cache-Control', 'public, max-age=3600')
                self.end_headers()
                if not is_head:
                    while True:
                        chunk = resp.read(65536)
                        if not chunk:
                            break
                        try:
                            self.wfile.write(chunk)
                            self.wfile.flush()
                        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                            break
                return

            except urllib.error.HTTPError as e:
                client_status = 502 if e.code == 407 else e.code
                err_body = {
                    "error": f"Errore server IPTV ({e.code}): {e.reason}",
                    "code": e.code,
                    "upstream_reason": str(e.reason)
                }
                err_bytes = json.dumps(err_body).encode('utf-8')
                self.send_response(client_status)
                self._send_allow_origin()
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(err_bytes)))
                self.end_headers()
                if not is_head:
                    self.wfile.write(err_bytes)
            except urllib.error.URLError as e:
                err_body = {"error": f"Impossibile raggiungere il server IPTV: {str(e.reason)}", "code": 504}
                err_bytes = json.dumps(err_body).encode('utf-8')
                self.send_response(504)
                self._send_allow_origin()
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(err_bytes)))
                self.end_headers()
                if not is_head:
                    self.wfile.write(err_bytes)
            except Exception as e:
                err_body = {"error": f"Errore Proxy: {str(e)}", "code": 500}
                err_bytes = json.dumps(err_body).encode('utf-8')
                self.send_response(500)
                self._send_allow_origin()
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(err_bytes)))
                self.end_headers()
                if not is_head:
                    self.wfile.write(err_bytes)

    def handle_live_transcode(self, is_head=False):
        """Remux a live stream while converting only its audio to AAC for browser MSE."""
        parsed = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(parsed.query)
        target_url = qs.get('url', [None])[0]

        if not target_url:
            self.send_response(400)
            self.end_cors_headers()
            self.end_headers()
            if not is_head:
                self.wfile.write(b'{"error":"Parametro url mancante"}')
            return

        if target_url.startswith(('http%3A', 'https%3A')) or '%2F' in target_url:
            target_url = urllib.parse.unquote(target_url)

        if self._deny_unsafe_target(target_url, is_head=is_head):
            return

        target_parts = urllib.parse.urlparse(target_url)
        if target_parts.scheme not in ('http', 'https') or not target_parts.netloc:
            self.send_response(400)
            self.end_cors_headers()
            self.end_headers()
            if not is_head:
                self.wfile.write(b'{"error":"URL del flusso non valido"}')
            return

        ffmpeg_path = find_ffmpeg()
        if not ffmpeg_path:
            self.send_response(501)
            self.end_cors_headers()
            self.end_headers()
            if not is_head:
                self.wfile.write(b'{"error":"FFmpeg non disponibile sul server"}')
            return

        # Probe the video codec: browser MSE cannot decode HEVC/VP9/AV1/MPEG-2,
        # so those must be transcoded to H.264. H.264 video is copied, as
        # before. A failed probe keeps the old behaviour (video copy) so a
        # probe hiccup never breaks channels that used to play.
        transcode_video = False
        try:
            probe_res = HLS_STREAM_MGR.probe_stream(target_url, 0)
            probe_is_hevc = probe_res[1] if len(probe_res) > 1 else False
            probe_vcodec = (probe_res[4] or '') if len(probe_res) > 4 else ''
            if probe_is_hevc or probe_vcodec.lower() in ('hevc', 'h265', 'vp9', 'av1', 'mpeg2video', 'vc1'):
                transcode_video = True
        except Exception:
            transcode_video = False

        video_args = (
            ['-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency',
             '-vf', 'format=yuv420p']
            if transcode_video else ['-c:v', 'copy']
        )

        if is_head:
            self.send_response(200)
            self.end_cors_headers(content_type='video/mp2t')
            self.send_header('Cache-Control', 'no-cache')
            self.end_headers()
            return

        clean_env = os.environ.copy()
        clean_env.pop('http_proxy', None)
        clean_env.pop('https_proxy', None)

        cmd = [
            ffmpeg_path,
            '-hide_banner', '-loglevel', 'error', '-nostdin',
            '-fflags', '+discardcorrupt',
            '-rw_timeout', '15000000',
            '-reconnect', '1',
            '-reconnect_streamed', '1',
            '-reconnect_delay_max', '3',
            '-user_agent', 'IPTVSmartersPlayer',
            '-headers', 'Accept: */*\r\n',
            '-i', target_url,
            '-map', '0:v:0?',
            '-map', '0:a:0?',
            *video_args,
            '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '48000',
            '-max_interleave_delta', '1000000',
            '-muxdelay', '0', '-muxpreload', '0',
            '-flush_packets', '1',
            '-mpegts_flags', '+resend_headers',
            '-f', 'mpegts', 'pipe:1'
        ]

        proc = None
        try:
            # Read the first output bytes before sending HTTP 200 so startup failures
            # can still be reported as an HTTP error instead of a broken media stream.
            proc = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                env=clean_env,
                bufsize=0
            )
            first_chunk = proc.stdout.read(188 * 64) if proc.stdout else b''
            if not first_chunk:
                self.send_response(502)
                self.end_cors_headers()
                self.end_headers()
                self.wfile.write(b'{"error":"FFmpeg non ha ricevuto dati dal flusso Live"}')
                return

            self.close_connection = True
            self.send_response(200)
            self._send_allow_origin()
            self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
            self.send_header('Access-Control-Allow-Headers', '*')
            self.send_header('Access-Control-Expose-Headers', 'Content-Type')
            self.send_header('Content-Type', 'video/mp2t')
            self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate')
            self.send_header('Connection', 'close')
            self.end_headers()

            self.wfile.write(first_chunk)
            self.wfile.flush()
            while True:
                chunk = proc.stdout.read(65536)
                if not chunk:
                    break
                self.wfile.write(chunk)
                self.wfile.flush()

        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass
        except Exception as exc:
            print(f'[Live Transcode] Streaming error: {exc}')
        finally:
            if proc:
                try:
                    if proc.stdout:
                        proc.stdout.close()
                    if proc.poll() is None:
                        proc.terminate()
                    proc.wait(timeout=2)
                except Exception:
                    try:
                        proc.kill()
                        proc.wait(timeout=2)
                    except Exception:
                        pass

    def handle_tools(self):
        ffmpeg = find_ffmpeg()

        res = {
            "ffmpeg_available": bool(ffmpeg),
            "ffmpeg_path": ffmpeg
        }

        body = json.dumps(res).encode('utf-8')

        self.send_response(200)
        self.end_cors_headers()
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()

        self.wfile.write(body)

    def handle_transcode(self, is_head=False, override_url=None):
        parsed = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(parsed.query)
        target_url = override_url or qs.get('url', [None])[0]
        ss_val = qs.get('ss', [None])[0] or qs.get('start', [None])[0]

        # Fallback for unescaped url parameter
        if not target_url:
            prefix = '/api/transcode?url='
            if self.path.startswith(prefix):
                remainder = self.path[len(prefix):]
                if '&ss=' in remainder:
                    parts = remainder.split('&ss=', 1)
                    target_url = parts[0]
                    ss_val = parts[1]
                else:
                    target_url = remainder

        if not target_url:
            body = b'{"error": "Parametro url mancante"}'
            self.send_response(400)
            self.end_cors_headers()
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            if not is_head:
                self.wfile.write(body)
            return

        if target_url.startswith('http%3A') or target_url.startswith('https%3A') or '%2F' in target_url:
            target_url = urllib.parse.unquote(target_url)

        if self._deny_unsafe_target(target_url, is_head=is_head):
            return

        start_seconds = 0.0
        if ss_val:
            try:
                start_seconds = max(0.0, float(ss_val))
            except (ValueError, TypeError):
                start_seconds = 0.0

        ffmpeg_path = find_ffmpeg()
        if not ffmpeg_path:
            # Fallback to standard proxy if ffmpeg is missing
            self.handle_proxy(is_head=is_head)
            return

        clean_env = os.environ.copy()
        clean_env.pop('http_proxy', None)
        clean_env.pop('https_proxy', None)

        cmd = [
            ffmpeg_path,
            "-hide_banner",
            "-loglevel", "error",
        ]
        if target_url.startswith(('http://', 'https://')):
            cmd.extend([
                "-reconnect", "1",
                "-reconnect_at_eof", "1",
                "-reconnect_streamed", "1",
                "-reconnect_delay_max", "5",
                "-probesize", "2097152",
                "-analyzeduration", "3000000",
                "-fflags", "+nobuffer+fastseek+discardcorrupt",
                "-user_agent", "IPTVSmartersPlayer",
                "-headers", "Accept: */*\r\n",
            ])

        if start_seconds > 0:
            cmd.extend(["-ss", str(start_seconds)])

        is_hevc = any(k in target_url.lower() for k in ('hevc', 'h265', '4k', 'uhd', '2160p', 'hdr'))
        force_h264 = qs.get('h264', [None])[0] == '1' or qs.get('transcode_video', [None])[0] == '1'

        cmd.extend([
            "-i", target_url,
            "-map", "0:v:0",
            "-map", "0:a:0?",
        ])

        if force_h264 or is_hevc:
            if getattr(HLS_STREAM_MGR, 'has_nvenc', False):
                cmd.extend([
                    "-c:v", "h264_nvenc",
                    "-pix_fmt", "yuv420p",
                    "-preset", "p1",
                    "-tune", "ull",
                    "-b:v", "8000k",
                    "-maxrate", "12000k",
                    "-bufsize", "16000k"
                ])
            else:
                cmd.extend([
                    "-c:v", "libx264",
                    "-pix_fmt", "yuv420p",
                    "-preset", "ultrafast",
                    "-tune", "zerolatency",
                    "-threads", "0",
                    "-crf", "22"
                ])
        else:
            cmd.extend([
                "-c:v", "copy"
            ])

        cmd.extend([
            "-c:a", "aac",
            "-b:a", "192k",
            "-ac", "2",
            "-avoid_negative_ts", "make_zero",
            "-f", "mp4",
            "-movflags", "frag_keyframe+empty_moov+default_base_moof",
            "pipe:1"
        ])

        # HTTP Range header support (206 Partial Content) for Safari/AVPlayer and modern browsers
        client_range = self.headers.get('Range')
        is_range_req = bool(client_range and client_range.startswith('bytes='))
        status_code = 206 if is_range_req else 200

        r_start = 0
        r_end = None
        if is_range_req:
            try:
                parts = client_range[6:].strip().split('-')
                if parts[0]:
                    r_start = int(parts[0])
                if len(parts) > 1 and parts[1]:
                    r_end = int(parts[1])
            except Exception:
                r_start = 0
                r_end = None

        self.send_response(status_code)
        self._send_allow_origin()
        self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', '*')
        self.send_header('Access-Control-Expose-Headers', 'Content-Type, Content-Length, Accept-Ranges, Content-Range')
        self.send_header('Content-Type', 'video/mp4')
        self.send_header('Accept-Ranges', 'bytes')

        if is_range_req:
            if r_end is not None:
                bytes_to_send = max(0, r_end - r_start + 1)
                self.send_header('Content-Range', f"bytes {r_start}-{r_end}/*")
                self.send_header('Content-Length', str(bytes_to_send))
            else:
                self.send_header('Content-Range', f"bytes {r_start}-/*")
        self.send_header('Cache-Control', 'no-cache')
        self.end_headers()

        if is_head:
            return

        proc = None
        try:
            proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=clean_env)
            bytes_skipped = 0
            bytes_left = (r_end - r_start + 1) if (is_range_req and r_end is not None) else None

            while True:
                chunk = proc.stdout.read(65536)
                if not chunk:
                    break

                if is_range_req and r_start > 0 and bytes_skipped < r_start:
                    remaining_skip = r_start - bytes_skipped
                    if len(chunk) <= remaining_skip:
                        bytes_skipped += len(chunk)
                        continue
                    else:
                        chunk = chunk[remaining_skip:]
                        bytes_skipped = r_start

                if bytes_left is not None:
                    if len(chunk) >= bytes_left:
                        self.wfile.write(chunk[:bytes_left])
                        break
                    else:
                        self.wfile.write(chunk)
                        bytes_left -= len(chunk)
                else:
                    self.wfile.write(chunk)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass
        except Exception as e:
            print(f"[Transcode] Streaming error: {e}")
        finally:
            if proc:
                try:
                    proc.terminate()
                    proc.wait(timeout=1)
                except Exception:
                    try:
                        proc.kill()
                    except Exception:
                        pass

    def handle_media_info(self):
        parsed = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(parsed.query)
        target_url = qs.get('url', [None])[0]

        if not target_url:
            body = json.dumps({
                "error": "Parametro url mancante"
            }).encode('utf-8')

            self.send_response(400)
            self.end_cors_headers()
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return


        if target_url.startswith(('http%3A', 'https%3A')) or '%2F' in target_url:
            target_url = urllib.parse.unquote(target_url)

        if self._deny_unsafe_target(target_url):
            return

        dur, is_hevc, audio_tracks, subtitle_tracks, video_codec, video_info = HLS_STREAM_MGR.probe_stream(target_url)

        body = json.dumps({
            "duration": dur,
            "is_hevc": is_hevc,
            "video_codec": video_codec,
            "video_info": video_info,
            "audio_tracks": audio_tracks,
            "subtitle_tracks": subtitle_tracks
        }).encode('utf-8')

        self.send_response(200)
        self.end_cors_headers()
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def handle_subtitles(self):
        parsed = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(parsed.query)
        target_url = qs.get('url', [None])[0]
        track_index_raw = qs.get('track_index', ['0'])[0]
        try:
            track_idx = int(track_index_raw)
            if track_idx < 0 or track_idx > 99:
                raise ValueError('track_index fuori intervallo')
        except (ValueError, TypeError):
            body = b'WEBVTT\n\n'
            self.send_response(400)
            self._send_allow_origin()
            self.send_header('Content-Type', 'text/vtt; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if not target_url:
            body = b'WEBVTT\n\n'
            self.send_response(400)
            self._send_allow_origin()
            self.send_header('Content-Type', 'text/vtt; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        if target_url.startswith(('http%3A', 'https%3A')) or '%2F' in target_url:
            target_url = urllib.parse.unquote(target_url)

        if self._deny_unsafe_target(target_url):
            return

        ffmpeg_path = find_ffmpeg()
        if not ffmpeg_path:
            body = b'WEBVTT\n\n'
            self.send_response(200)
            self._send_allow_origin()
            self.send_header('Content-Type', 'text/vtt; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        clean_env = os.environ.copy()
        clean_env.pop('http_proxy', None)
        clean_env.pop('https_proxy', None)

        cmd = [
            ffmpeg_path,
            "-y",
            "-hide_banner",
            "-loglevel", "error",
            "-user_agent", "IPTVSmartersPlayer",
            "-headers", "Accept: */*\r\n",
            "-i", target_url,
            "-map", f"0:s:{track_idx}",
            "-f", "webvtt",
            "-"
        ]
        try:
            res = subprocess.run(cmd, capture_output=True, timeout=12.0, env=clean_env)
            vtt_data = res.stdout if (res.stdout and res.stdout.startswith(b'WEBVTT')) else b'WEBVTT\n\n'
            self.send_response(200)
            self._send_allow_origin()
            self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
            self.send_header('Content-Type', 'text/vtt; charset=utf-8')
            self.send_header('Content-Length', str(len(vtt_data)))
            self.send_header('Cache-Control', 'public, max-age=7200')
            self.end_headers()
            self.wfile.write(vtt_data)
        except Exception:
            body = b'WEBVTT\n\n'
            self.send_response(200)
            self._send_allow_origin()
            self.send_header('Content-Type', 'text/vtt; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    def do_GET(self):
        if not self._origin_allowed():
            self.send_error(403, 'Origin non autorizzata')
            return
        if not self._check_rate_limit():
            return
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        if path in ('/', '/healthz'):
            body = json.dumps({'service': 'streamix-backend', 'status': 'ok'}).encode('utf-8')
            self.send_response(200)
            self.end_cors_headers(content_type='application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        # 0. Real-time HLS Remuxer for VOD & Series: /api/hls/master.m3u8?url=<TARGET_URL>&duration=<SECS>
        if path == '/api/hls/master.m3u8':
            force_h264_req = (
                query.get('h264', ['0'])[0] == '1' or
                query.get('force_h264', ['0'])[0] == '1' or
                '&h264=1' in self.path or
                '?h264=1' in self.path
            )
            target_url = query.get('url', [None])[0]
            duration_val = query.get('duration', [None])[0]
            if not target_url or '&' in target_url:
                prefix = '/api/hls/master.m3u8?url='
                if self.path.startswith(prefix):
                    remainder = self.path[len(prefix):]
                    remainder = re.sub(r'&(?:duration|h264|force_h264)=[^&]*', '', remainder)
                    target_url = remainder
            if target_url:
                if target_url.startswith(('http%3A', 'https%3A')) or '%2F' in target_url:
                    target_url = urllib.parse.unquote(target_url)

                if self._deny_unsafe_target(target_url):
                    return

                if '.m3u8' in target_url.lower():
                    self.send_response(302)
                    self.send_header('Location', backend_url(f'/api/proxy?url={urllib.parse.quote(target_url, safe="")}'))
                    self._send_allow_origin()
                    self.end_headers()
                    return

                hint_dur = 0.0
                if duration_val:
                    try:
                        hint_dur = float(duration_val)
                    except Exception:
                        hint_dur = 0.0

                dur_res = HLS_STREAM_MGR.probe_stream(target_url, hint_dur)
                duration, is_hevc, audio_tracks, subtitle_tracks = dur_res[0], dur_res[1], dur_res[2], dur_res[3]
                v_codec = dur_res[4] if len(dur_res) > 4 else ''
                sid, m3u8_bytes = HLS_STREAM_MGR.get_vod_master_m3u8(
                    target_url, duration, seg_duration=6.0, is_hevc=is_hevc,
                    audio_tracks=audio_tracks, subtitle_tracks=subtitle_tracks,
                    force_h264=force_h264_req, video_codec=v_codec,
                    video_info=dur_res[5] if len(dur_res) > 5 else {}
                )

                self.send_response(200)
                self._send_allow_origin()
                self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
                self.send_header('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8')
                self.send_header('Content-Length', str(len(m3u8_bytes)))
                self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
                self.end_headers()
                self.wfile.write(m3u8_bytes)
                return

        # Serve HLS Media Playlists, Subtitles, and Segment chunks: /api/hls/{sid}/{name}
        if path.startswith('/api/hls/'):
            parts = [p for p in path.split('/') if p]
            if len(parts) >= 4:
                sid = parts[2]
                res_name = parts[3]
                audio_track = 0
                try:
                    audio_track = int(query.get('audio_track', ['0'])[0])
                except Exception:
                    audio_track = 0

                # 1. Media Playlist: /api/hls/{sid}/index.m3u8 or playlist.m3u8
                if res_name in ('index.m3u8', 'playlist.m3u8'):
                    media_bytes = HLS_STREAM_MGR.get_vod_media_m3u8(sid, audio_track=audio_track)
                    if media_bytes:
                        self.send_response(200)
                        self._send_allow_origin()
                        self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
                        self.send_header('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8')
                        self.send_header('Content-Length', str(len(media_bytes)))
                        self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
                        self.end_headers()
                        self.wfile.write(media_bytes)
                        return

                # 2. Subtitle Playlist: /api/hls/{sid}/subs_{idx}.m3u8
                if res_name.startswith('subs_') and res_name.endswith('.m3u8'):
                    try:
                        t_idx = int(res_name.replace('subs_', '').replace('.m3u8', ''))
                    except Exception:
                        t_idx = 0
                    sub_bytes = HLS_STREAM_MGR.get_subs_m3u8(sid, track_index=t_idx)
                    if sub_bytes:
                        self.send_response(200)
                        self._send_allow_origin()
                        self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
                        self.send_header('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8')
                        self.send_header('Content-Length', str(len(sub_bytes)))
                        self.send_header('Cache-Control', 'public, max-age=7200')
                        self.end_headers()
                        self.wfile.write(sub_bytes)
                        return

                # 3. Media Segments / Init Fragment: /api/hls/{sid}/{init.mp4 or seg_XXXX.m4s or .ts}
                seg_path = HLS_STREAM_MGR.get_or_create_segment(sid, res_name, audio_track=audio_track)
                if seg_path and os.path.exists(seg_path):
                    try:
                        file_size = os.path.getsize(seg_path)
                        self.send_response(200)
                        self._send_allow_origin()
                        self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
                        ct = 'video/mp2t' if res_name.endswith('.ts') else 'video/mp4'
                        self.send_header('Content-Type', ct)
                        self.send_header('Content-Length', str(file_size))
                        self.send_header('Accept-Ranges', 'bytes')
                        self.send_header('Cache-Control', 'public, max-age=3600')
                        self.end_headers()
                        with open(seg_path, 'rb') as sf:
                            while True:
                                chunk = sf.read(65536)
                                if not chunk:
                                    break
                                self.wfile.write(chunk)
                        return
                    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                        return
                    except Exception as e:
                        print(f"[HLS Segment Error]: {e}")
                        return
                else:
                    body = b'Segment generation in progress or failed'
                    self.send_response(503)
                    self._send_allow_origin()
                    self.send_header('Content-Type', 'text/plain')
                    self.send_header('Content-Length', str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                    return

            self.send_response(404)
            self._send_allow_origin()
            self.send_header('Content-Length', '0')
            self.end_headers()
            return

        # Live MPEG-TS remux: keep H.264 video and convert AC-3/E-AC-3 audio to AAC.
        if path == '/api/live_transcode':
            self.handle_live_transcode(is_head=False)
            return

        # 1. CORS Proxy Endpoint (for API calls and Streams): /api/proxy?url=<TARGET_URL>
        if path == '/api/proxy':
            self.handle_proxy(is_head=False)
            return

        # 2. On-The-Fly Audio Transcoding (AC3/DTS -> AAC for browser playback): /api/transcode?url=<TARGET_URL>&ss=<SEEK_SECONDS>
        if path == '/api/transcode':
            self.handle_transcode(is_head=False)
            return

        # 3. Media Metadata Probe: /api/media_info?url=<TARGET_URL>
        if path == '/api/media_info':
            self.handle_media_info()
            return

        # 3b. Real-time Subtitle WebVTT Extractor: /api/subtitles?url=<TARGET_URL>&track_index=<IDX>
        if path == '/api/subtitles':
            self.handle_subtitles()
            return



        # 5. Diagnostic System Tools Status: /api/tools
        if path == '/api/tools':
            self.handle_tools()
            return

        # 5c. Live Version & Commit Status: /api/version or /version
        if path in ('/api/version', '/version'):
            version_info = build_version_info()
            version_bytes = json.dumps(version_info, ensure_ascii=False, indent=2).encode('utf-8')
            self.send_response(200)
            self.end_cors_headers(content_type="application/json; charset=utf-8")
            self.send_header('Content-Length', str(len(version_bytes)))
            self.end_headers()
            self.wfile.write(version_bytes)
            return

        # 5d. PWA Manifest & Service Worker
        if path in ('/manifest.json', '/manifest.webmanifest'):
            for m_candidate in [
                os.path.join(PUBLIC_DIR, 'manifest.json'),
                os.path.join(os.path.dirname(os.path.abspath(__file__)), 'expo-app', 'public', 'manifest.json'),
            ]:
                if os.path.exists(m_candidate):
                    with open(m_candidate, 'rb') as mf:
                        manifest_bytes = mf.read()
                    self.send_response(200)
                    self.end_cors_headers(content_type="application/manifest+json; charset=utf-8")
                    self.send_header('Content-Length', str(len(manifest_bytes)))
                    self.end_headers()
                    self.wfile.write(manifest_bytes)
                    return

        if path in ('/sw.js', '/service-worker.js'):
            for sw_candidate in [
                os.path.join(PUBLIC_DIR, 'sw.js'),
                os.path.join(os.path.dirname(os.path.abspath(__file__)), 'expo-app', 'public', 'sw.js'),
            ]:
                if os.path.exists(sw_candidate):
                    with open(sw_candidate, 'rb') as swf:
                        sw_bytes = swf.read()
                    self.send_response(200)
                    self._send_allow_origin()
                    self.send_header('Content-Type', 'application/javascript; charset=utf-8')
                    self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
                    self.send_header('Content-Length', str(len(sw_bytes)))
                    self.end_headers()
                    self.wfile.write(sw_bytes)
                    return

        # Default: Serve static files from /public or /dist
        super().do_GET()



def _safe_request_log(self, fmt, *args):
    if args and isinstance(args[0], str):
        requestline = args[0]
        try:
            method, target, version = requestline.split(' ', 2)
            parsed_target = urllib.parse.urlsplit(target)
            safe_target = parsed_target.path + ('?[query-redacted]' if parsed_target.query else '')
            args = (f'{method} {safe_target} {version}',) + tuple(args[1:])
        except Exception:
            args = ('[request-redacted]',) + tuple(args[1:])
    return SimpleHTTPRequestHandler.log_message(self, fmt, *args)

IPTVRequestHandler.log_message = _safe_request_log


def get_local_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(('8.8.8.8', 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        try:
            return socket.gethostbyname(socket.gethostname())
        except Exception:
            return '127.0.0.1'


def run_server():
    try:
        if hasattr(sys.stdout, 'reconfigure'):
            sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass

    os.makedirs(PUBLIC_DIR, exist_ok=True)
    server_address = ('', PORT)
    try:
        mode_str = "React Native (Expo Web)" if "expo-app" in PUBLIC_DIR else "Vanilla JS (Classico)"
        httpd = ThreadingHTTPServer(server_address, IPTVRequestHandler)
        local_ip = get_local_ip()
        print("=" * 60)
        print(f"[Streamix {APP_VERSION}] Server Attivo! Modo: {mode_str}")
        print(f">> Directory servita: {PUBLIC_DIR}")
        print(f">> Browser PC: http://localhost:{PORT}")
        print(f">> Smartphone / Tablet (stesso Wi-Fi): http://{local_ip}:{PORT}")
        print(f">> Proxy CORS: http://localhost:{PORT}/api/proxy?url=...")
        if INSECURE_TLS:
            print(">> ATTENZIONE: verifica TLS DISATTIVATA (STREAMIX_INSECURE_TLS=1):", flush=True)
            print(">> il proxy accetta qualsiasi certificato (rischio man-in-the-middle).", flush=True)
        if RATE_LIMIT_ENABLED:
            print(f">> Rate limiting: stream {RATE_LIMIT_STREAM}/{RATE_LIMIT_WINDOW}s, "
                  f"compute {RATE_LIMIT_COMPUTE}/{RATE_LIMIT_WINDOW}s, "
                  f"default {RATE_LIMIT_DEFAULT}/{RATE_LIMIT_WINDOW}s per IP", flush=True)
        else:
            print(">> ATTENZIONE: rate limiting DISATTIVATO (STREAMIX_RATE_LIMIT_ENABLED=0).", flush=True)
        print("=" * 60)
        httpd.serve_forever()
    except OSError as e:
        if "address already in use" in str(e).lower() or getattr(e, 'errno', None) in (98, 10048):
            print(f"ERRORE: la porta {PORT} e' gia' occupata.")
            print("Chiudi il processo che sta usando la porta e riavvia start.bat.")
            print("Non viene usata automaticamente la porta 8081, per evitare di aprire una versione diversa o non aggiornata dell'app.")
            return
        else:
            raise e


if __name__ == '__main__':
    run_server()
