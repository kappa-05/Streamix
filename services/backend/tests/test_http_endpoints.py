"""HTTP endpoint tests for the Streamix backend.

These tests start the real backend handler on an ephemeral localhost
port and two tiny local upstream servers. The backend SSRF validator is
patched for the duration of the tests so that it allows only the first
upstream (port A); any other 127.0.0.1 destination -- including the
second upstream (port B) -- is treated as not allowed, exactly like a
private address would be in production.

Run with:  python3 -m unittest discover -s services/backend/tests -v
"""
import contextlib
import http.client
import http.server
import io
import json
import socket
import ssl
import sys
import threading
import time
import unittest
import urllib.parse
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

import server  # noqa: E402


def _free_port():
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.bind(('127.0.0.1', 0))
    port = sock.getsockname()[1]
    sock.close()
    return port


class _UpstreamHandler(http.server.BaseHTTPRequestHandler):
    """Serves /ok.json, redirects and a fake video file. Records hits."""

    protocol_version = 'HTTP/1.1'

    def log_message(self, *args):  # silence test output
        pass

    def _send(self, status, body, content_type='application/json'):
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def do_GET(self):
        self.server.hits[self.path] = self.server.hits.get(self.path, 0) + 1
        if self.path == '/ok.json':
            self._send(200, b'{"ok": true}')
        elif self.path == '/redir-ok':
            self.send_response(302)
            self.send_header('Location', '/ok.json')
            self.send_header('Content-Length', '0')
            self.end_headers()
        elif self.path == '/redir-other':
            other = self.server.other_port
            self.send_response(302)
            self.send_header('Location', f'http://127.0.0.1:{other}/secret.json')
            self.send_header('Content-Length', '0')
            self.end_headers()
        elif self.path == '/video.mp4':
            self._send(200, b'\x00\x00\x00\x00not-a-video', 'video/mp4')
        elif self.path == '/secret.json':
            self._send(200, b'{"secret": true}')
        else:
            self._send(404, b'{"error": "not found"}')


class _FakeResponse:
    def __init__(self, status_code, location=None):
        self.status_code = status_code
        self.headers = {'Location': location} if location else {}
        self.url = 'http://127.0.0.1/fake'
        self.closed = 0

    def close(self):
        self.closed += 1


class _FakeClient:
    """Returns a scripted sequence of responses for _fetch_requests_validated."""

    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def get(self, url, **kwargs):
        self.calls.append(url)
        return self.responses.pop(0)


class _RecordingClient:
    """Like _FakeClient, but also records the kwargs of every get() call."""

    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []
        self.kwargs = []

    def get(self, url, **kwargs):
        self.calls.append(url)
        self.kwargs.append(kwargs)
        return self.responses.pop(0)


class HttpEndpointTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.port_a = _free_port()
        cls.port_b = _free_port()
        cls.backend_port = _free_port()

        cls.upstream_a = http.server.ThreadingHTTPServer(
            ('127.0.0.1', cls.port_a), _UpstreamHandler)
        cls.upstream_a.hits = {}
        cls.upstream_a.other_port = cls.port_b
        cls.upstream_b = http.server.ThreadingHTTPServer(
            ('127.0.0.1', cls.port_b), _UpstreamHandler)
        cls.upstream_b.hits = {}
        cls.upstream_b.other_port = cls.port_a
        cls.backend = server.ThreadingHTTPServer(
            ('127.0.0.1', cls.backend_port), server.IPTVRequestHandler)

        cls._threads = []
        for httpd in (cls.upstream_a, cls.upstream_b, cls.backend):
            thread = threading.Thread(target=httpd.serve_forever, daemon=True)
            thread.start()
            cls._threads.append(thread)

        # Allow only upstream A through the SSRF validator in these tests.
        cls._original_validate = server._validate_external_http_url

        def _test_validate(url):
            try:
                parsed = urllib.parse.urlsplit(url)
            except Exception:
                return False, 'URL non valido'
            if parsed.hostname == '127.0.0.1' and parsed.port == cls.port_a:
                return True, 'ok'
            return cls._original_validate(url)

        server._validate_external_http_url = _test_validate
        # Give the servers a moment to start listening.
        time.sleep(0.2)

    @classmethod
    def tearDownClass(cls):
        server._validate_external_http_url = cls._original_validate
        for httpd in (cls.upstream_a, cls.upstream_b, cls.backend):
            httpd.shutdown()
            httpd.server_close()

    def setUp(self):
        server.API_CACHE.clear()
        self.upstream_b.hits.clear()

    # -- helpers ---------------------------------------------------------
    def _request(self, method, path, headers=None):
        conn = http.client.HTTPConnection('127.0.0.1', self.backend_port, timeout=15)
        try:
            conn.request(method, path, headers=headers or {})
            resp = conn.getresponse()
            body = resp.read()
            return resp.status, dict(resp.getheaders()), body
        finally:
            conn.close()

    def _proxy_url(self, target):
        return '/api/proxy?url=' + urllib.parse.quote(target, safe='')

    # -- basic endpoints -------------------------------------------------
    def test_healthz_ok(self):
        status, _headers, body = self._request('GET', '/healthz')
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), {'service': 'streamix-backend', 'status': 'ok'})

    def test_version_has_content_length(self):
        status, headers, body = self._request('GET', '/api/version')
        self.assertEqual(status, 200)
        self.assertIn('Content-Length', headers)
        self.assertEqual(int(headers['Content-Length']), len(body))
        self.assertEqual(json.loads(body)['version'], '2.7.0')

    def test_options_has_content_length_zero(self):
        status, headers, _body = self._request(
            'OPTIONS', '/api/proxy', {'Origin': 'http://localhost:8081'})
        self.assertEqual(status, 200)
        self.assertEqual(headers.get('Content-Length'), '0')

    # -- CORS: validated origin only, never a wildcard ------------------
    ALLOWED_ORIGIN = 'http://localhost:8081'
    DISALLOWED_ORIGIN = 'https://evil.example'

    def test_allowed_origin_is_echoed_not_wildcard(self):
        status, headers, _body = self._request(
            'GET', '/api/version', {'Origin': self.ALLOWED_ORIGIN})
        self.assertEqual(status, 200)
        self.assertEqual(headers.get('Access-Control-Allow-Origin'), self.ALLOWED_ORIGIN)
        status, headers, _body = self._request(
            'GET', '/api/proxy', {'Origin': self.ALLOWED_ORIGIN})
        self.assertEqual(status, 400)
        self.assertEqual(headers.get('Access-Control-Allow-Origin'), self.ALLOWED_ORIGIN)

    def test_proxy_success_echoes_allowed_origin(self):
        status, headers, body = self._request(
            'GET', self._proxy_url(f'http://127.0.0.1:{self.port_a}/ok.json'),
            {'Origin': self.ALLOWED_ORIGIN})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), {'ok': True})
        self.assertEqual(headers.get('Access-Control-Allow-Origin'), self.ALLOWED_ORIGIN)

    def test_disallowed_origin_gets_403_without_cors_header(self):
        paths = [
            ('GET', '/api/version'),
            ('OPTIONS', '/api/proxy'),
            ('GET', self._proxy_url(f'http://127.0.0.1:{self.port_a}/ok.json')),
        ]
        for method, path in paths:
            status, headers, _body = self._request(
                method, path, {'Origin': self.DISALLOWED_ORIGIN})
            self.assertEqual(status, 403, f'{method} {path}')
            self.assertNotIn('Access-Control-Allow-Origin', headers)

    def test_request_without_origin_works_and_has_no_wildcard(self):
        for path, expected in (('/api/version', 200), ('/api/proxy', 400)):
            status, headers, _body = self._request('GET', path)
            self.assertEqual(status, expected, path)
            self.assertNotIn('Access-Control-Allow-Origin', headers)
        status, headers, body = self._request(
            'GET', self._proxy_url(f'http://127.0.0.1:{self.port_a}/ok.json'))
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), {'ok': True})
        self.assertNotIn('Access-Control-Allow-Origin', headers)

    def test_options_allowed_origin_echoed(self):
        status, headers, _body = self._request(
            'OPTIONS', '/api/proxy', {'Origin': self.ALLOWED_ORIGIN})
        self.assertEqual(status, 200)
        self.assertEqual(headers.get('Access-Control-Allow-Origin'), self.ALLOWED_ORIGIN)

    def test_head_hls_echoes_allowed_origin_not_wildcard(self):
        status, headers, _body = self._request(
            'HEAD', '/api/hls/master.m3u8', {'Origin': self.ALLOWED_ORIGIN})
        self.assertEqual(status, 200)
        self.assertEqual(headers.get('Access-Control-Allow-Origin'), self.ALLOWED_ORIGIN)

    def test_head_hls_without_origin_has_no_wildcard(self):
        status, headers, _body = self._request('HEAD', '/api/hls/master.m3u8')
        self.assertEqual(status, 200)
        self.assertNotIn('Access-Control-Allow-Origin', headers)

    def test_subtitles_error_echoes_allowed_origin(self):
        target = f'http://127.0.0.1:{self.port_a}/video.mp4'
        status, headers, body = self._request(
            'GET', '/api/subtitles?url=' + urllib.parse.quote(target, safe='')
            + '&track_index=abc', {'Origin': self.ALLOWED_ORIGIN})
        self.assertEqual(status, 400)
        self.assertTrue(body.startswith(b'WEBVTT'))
        self.assertEqual(headers.get('Access-Control-Allow-Origin'), self.ALLOWED_ORIGIN)

    def test_proxy_missing_url_returns_400_with_content_length(self):
        status, headers, body = self._request('GET', '/api/proxy')
        self.assertEqual(status, 400)
        self.assertIn('Content-Length', headers)
        self.assertEqual(int(headers['Content-Length']), len(body))

    def test_proxy_direct_private_target_blocked(self):
        status, _headers, _body = self._request(
            'GET', self._proxy_url('http://127.0.0.1:1/secret.json'))
        self.assertEqual(status, 403)

    # -- SSRF redirect validation ---------------------------------------
    def test_proxy_redirect_to_allowed_upstream_succeeds(self):
        status, _headers, body = self._request(
            'GET', self._proxy_url(f'http://127.0.0.1:{self.port_a}/redir-ok'))
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), {'ok': True})

    def test_proxy_redirect_to_other_local_server_blocked_and_not_fetched(self):
        status, _headers, _body = self._request(
            'GET', self._proxy_url(f'http://127.0.0.1:{self.port_a}/redir-other'))
        self.assertEqual(status, 403)
        self.assertEqual(self.upstream_b.hits.get('/secret.json', 0), 0)

    def test_fetch_requests_validated_blocks_unsafe_redirect(self):
        client = _FakeClient([
            _FakeResponse(302, 'http://127.0.0.1:1/secret.json'),
        ])
        resp, reason = server._fetch_requests_validated(
            client, f'http://127.0.0.1:{self.port_a}/redir-other', {})
        self.assertIsNone(resp)
        self.assertIsNotNone(reason)

    def test_urllib_open_validated_follows_allowed_redirect(self):
        resp, reason = server._urllib_open_validated(
            f'http://127.0.0.1:{self.port_a}/redir-ok', {}, timeout=10)
        self.assertIsNone(reason)
        self.assertEqual(resp.status, 200)
        self.assertEqual(json.loads(resp.read()), {'ok': True})

    def test_urllib_open_validated_blocks_other_server(self):
        resp, reason = server._urllib_open_validated(
            f'http://127.0.0.1:{self.port_a}/redir-other', {}, timeout=10)
        self.assertIsNone(resp)
        self.assertIsNotNone(reason)
        self.assertEqual(self.upstream_b.hits.get('/secret.json', 0), 0)

    # -- TLS verification (Blocco 4) --------------------------------------
    def test_parse_insecure_tls_accepts_only_explicit_truthy_values(self):
        self.assertTrue(server._parse_insecure_tls('1'))
        self.assertTrue(server._parse_insecure_tls('true'))
        self.assertTrue(server._parse_insecure_tls('YES'))
        self.assertTrue(server._parse_insecure_tls(' on '))
        self.assertFalse(server._parse_insecure_tls(''))
        self.assertFalse(server._parse_insecure_tls('0'))
        self.assertFalse(server._parse_insecure_tls('false'))
        self.assertFalse(server._parse_insecure_tls(None))

    def test_tls_verify_is_true_by_default(self):
        self.assertFalse(server.INSECURE_TLS)
        self.assertTrue(server._tls_verify())

    def test_fetch_requests_validated_verifies_tls_by_default(self):
        client = _RecordingClient([_FakeResponse(200)])
        resp, reason = server._fetch_requests_validated(
            client, f'http://127.0.0.1:{self.port_a}/ok.json', {})
        self.assertIsNone(reason)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(len(client.kwargs), 1)
        self.assertIs(client.kwargs[0].get('verify'), True)

    def test_fetch_requests_validated_insecure_opt_out(self):
        original = server.INSECURE_TLS
        server.INSECURE_TLS = True
        try:
            self.assertFalse(server._tls_verify())
            client = _RecordingClient([_FakeResponse(200)])
            with contextlib.redirect_stderr(io.StringIO()):
                resp, reason = server._fetch_requests_validated(
                    client, f'http://127.0.0.1:{self.port_a}/ok.json', {})
            self.assertIsNone(reason)
            self.assertEqual(resp.status_code, 200)
            self.assertIs(client.kwargs[0].get('verify'), False)
        finally:
            server.INSECURE_TLS = original

    def test_build_tls_context_verified_by_default(self):
        ctx = server._build_tls_context(False)
        self.assertEqual(ctx.verify_mode, ssl.CERT_REQUIRED)
        self.assertTrue(ctx.check_hostname)

    def test_build_tls_context_unverified_only_with_opt_out(self):
        ctx = server._build_tls_context(True)
        self.assertEqual(ctx.verify_mode, ssl.CERT_NONE)
        self.assertFalse(ctx.check_hostname)

    def test_default_ssl_context_verifies(self):
        self.assertEqual(server.SSL_CONTEXT.verify_mode, ssl.CERT_REQUIRED)
        self.assertTrue(server.SSL_CONTEXT.check_hostname)

    def test_urllib_openers_use_verified_context(self):
        for opener in (server.NO_PROXY_OPENER, server._NO_REDIRECT_OPENER):
            contexts = [
                getattr(handler, '_context', None)
                for handler in opener.handlers
                if hasattr(handler, '_context')
            ]
            self.assertEqual(contexts, [server.SSL_CONTEXT])

    # -- subtitles --------------------------------------------------------
    def test_subtitles_invalid_track_index_returns_400(self):
        target = f'http://127.0.0.1:{self.port_a}/video.mp4'
        for bad in ('abc', '-1', '100', '1.5'):
            status, headers, body = self._request(
                'GET', '/api/subtitles?url=' + urllib.parse.quote(target, safe='')
                + f'&track_index={urllib.parse.quote(bad, safe="")}')
            self.assertEqual(status, 400, f'track_index={bad}')
            self.assertEqual(int(headers['Content-Length']), len(body))
            self.assertTrue(body.startswith(b'WEBVTT'))

    def test_subtitles_valid_track_index_returns_vtt(self):
        target = f'http://127.0.0.1:{self.port_a}/video.mp4'
        status, _headers, body = self._request(
            'GET', '/api/subtitles?url=' + urllib.parse.quote(target, safe='')
            + '&track_index=0')
        self.assertEqual(status, 200)
        self.assertTrue(body.startswith(b'WEBVTT'))

    # -- cache bound ------------------------------------------------------
    def test_api_cache_is_bounded(self):
        for index in range(server.API_CACHE_MAX_ENTRIES + 5):
            server._api_cache_put(
                f'https://example.invalid/api/{index}',
                (float(index), 200, 'application/json', b'{}'))
        self.assertLessEqual(len(server.API_CACHE), server.API_CACHE_MAX_ENTRIES)
        self.assertNotIn('https://example.invalid/api/0', server.API_CACHE)

    # -- HLS --------------------------------------------------------------
    def test_hls_missing_session_returns_503_with_content_length(self):
        status, headers, body = self._request(
            'GET', '/api/hls/doesnotexist/index.m3u8')
        # A missing session is reported as 503 by the existing handler.
        self.assertEqual(status, 503)
        self.assertIn('Content-Length', headers)
        self.assertEqual(int(headers['Content-Length']), len(body))


if __name__ == '__main__':
    unittest.main()
