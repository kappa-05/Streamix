import os
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch


BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

import server  # noqa: E402


class FakeProcess:
    def __init__(self, running=True):
        self.running = running
        self.terminated = False
        self.killed = False

    def poll(self):
        return None if self.running else 1

    def terminate(self):
        self.terminated = True
        self.running = False

    def kill(self):
        self.killed = True
        self.running = False

    def wait(self, timeout=None):
        self.running = False
        return 0


class RecordingPopen:
    def __init__(self):
        self.calls = []
        self.processes = []
        self.lock = threading.Lock()

    def __call__(self, cmd, cwd, **kwargs):
        start = int(cmd[cmd.index('-start_number') + 1])
        with self.lock:
            self.calls.append((start, cwd))
        Path(cwd, 'init.mp4').write_bytes(b'init')
        for index in range(start, start + 48):
            Path(cwd, f'seg_{index:04d}.m4s').write_bytes(b'segment')
        proc = FakeProcess()
        self.processes.append(proc)
        return proc


class HLSConcurrencyTests(unittest.TestCase):
    def setUp(self):
        self.tempdir = tempfile.TemporaryDirectory()
        # Register this first: unittest runs cleanups in reverse order, so the
        # manager closes FFmpeg logs before Windows removes the temporary tree.
        self.addCleanup(self.tempdir.cleanup)
        with patch.object(server, 'find_ffmpeg', return_value=None):
            self.manager = server.HLSStreamManager()
        self.manager.temp_root = self.tempdir.name
        self.popen = RecordingPopen()
        self.popen_patch = patch.object(server.subprocess, 'Popen', self.popen)
        self.ffmpeg_patch = patch.object(server, 'find_ffmpeg', return_value='ffmpeg')
        self.popen_patch.start()
        self.ffmpeg_patch.start()
        self.addCleanup(self.ffmpeg_patch.stop)
        self.addCleanup(self.popen_patch.stop)
        self.addCleanup(self.manager.shutdown_all)
        self._add_session('session')

    def _add_session(self, sid, proc=None, last_seen=None):
        session_dir = os.path.join(self.tempdir.name, sid)
        os.makedirs(session_dir, exist_ok=True)
        self.manager.sessions[sid] = {
            'target_url': 'https://example.invalid/video.mp4',
            'dir': session_dir,
            'duration': 360.0,
            'seg_duration': 6.0,
            'num_segments': 60,
            'audio_tracks': [],
            'proc': proc,
            'log_file': None,
            'current_start_seg': 0,
            'current_audio_track': 0,
            'current_variant_key': None,
            'last_seen': last_seen if last_seen is not None else time.time(),
            'last_request_at': time.time(),
        }

    def _concurrent_requests(self, requests):
        results = [None] * len(requests)
        start = threading.Barrier(len(requests))

        def run(index, segment):
            start.wait(timeout=2)
            results[index] = self.manager.get_or_create_segment('session', segment)

        threads = [threading.Thread(target=run, args=(i, seg)) for i, seg in enumerate(requests)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=3)
            self.assertFalse(thread.is_alive(), 'richiesta segmento bloccata')
        return results

    def test_two_simultaneous_requests_for_same_segment_start_one_worker(self):
        results = self._concurrent_requests(['seg_0000.m4s', 'seg_0000.m4s'])
        self.assertTrue(all(result and os.path.isfile(result) for result in results))
        self.assertEqual(len(self.popen.calls), 1)

    def test_simultaneous_nearby_segments_share_one_worker(self):
        self.manager._ensure_background_worker(
            'session', self.manager.sessions['session']['target_url'],
            self.manager._get_variant_dir(self.manager.sessions['session'], 0),
            start_seg=0,
        )
        results = self._concurrent_requests(['seg_0001.m4s', 'seg_0002.m4s'])
        self.assertTrue(all(result and os.path.isfile(result) for result in results))
        self.assertEqual(len(self.popen.calls), 1)

    def test_concurrent_seeks_are_serialized_without_deadlock(self):
        old_proc = FakeProcess()
        self.manager.sessions['session']['proc'] = old_proc
        self.manager.sessions['session']['current_variant_key'] = self.manager._get_variant_key(
            self.manager.sessions['session'], 0
        )
        results = self._concurrent_requests(['seg_0020.m4s', 'seg_0030.m4s'])
        self.assertTrue(any(result and os.path.isfile(result) for result in results))
        self.assertTrue(old_proc.terminated)
        self.assertEqual(len(self.popen.calls), 1)
        self.assertIn(self.popen.calls[0][0], (20, 30))

    def test_kill_session_stops_worker_closes_log_and_removes_directory(self):
        proc = FakeProcess()
        log_path = Path(self.manager.sessions['session']['dir'], 'ffmpeg.log')
        log_file = log_path.open('ab')
        self.manager.sessions['session']['proc'] = proc
        self.manager.sessions['session']['log_file'] = log_file
        session_dir = self.manager.sessions['session']['dir']

        self.manager._kill_session('session')

        self.assertTrue(proc.terminated)
        self.assertTrue(log_file.closed)
        self.assertNotIn('session', self.manager.sessions)
        self.assertFalse(os.path.exists(session_dir))

    def test_cleanup_removes_expired_session(self):
        expired_proc = FakeProcess()
        self.manager.sessions['session']['proc'] = expired_proc
        self.manager.sessions['session']['last_seen'] = time.time() - 601

        with patch.object(server.time, 'sleep', side_effect=[None, StopIteration]):
            with self.assertRaises(StopIteration):
                self.manager._cleanup_loop()

        self.assertTrue(expired_proc.terminated)
        self.assertNotIn('session', self.manager.sessions)

    def test_dead_worker_is_replaced_for_segment_request(self):
        self.manager.sessions['session']['proc'] = FakeProcess(running=False)
        result = self.manager.get_or_create_segment('session', 'seg_0004.m4s')
        self.assertTrue(result and os.path.isfile(result))
        self.assertEqual(len(self.popen.calls), 1)

    def test_popen_failure_leaves_session_detached(self):
        with patch.object(server.subprocess, 'Popen', side_effect=OSError('start failed')):
            self.manager._ensure_background_worker(
                'session', self.manager.sessions['session']['target_url'],
                self.manager._get_variant_dir(self.manager.sessions['session'], 0),
                start_seg=0,
            )
        self.assertIsNone(self.manager.sessions['session']['proc'])
        self.assertIsNone(self.manager.sessions['session']['log_file'])

    def test_request_after_session_removal_returns_none(self):
        self.manager._kill_session('session')
        self.assertIsNone(self.manager.get_or_create_segment('session', 'seg_0000.m4s'))

    def test_segment_request_during_session_removal_returns_none(self):
        original_get_lock = self.manager._get_session_lock
        request_reached_lock = threading.Event()
        allow_request_to_continue = threading.Event()

        def delayed_get_lock(sid):
            lock = original_get_lock(sid)
            if threading.current_thread().name == 'segment-request':
                request_reached_lock.set()
                allow_request_to_continue.wait(timeout=2)
            return lock

        self.manager._get_session_lock = delayed_get_lock
        result = []
        request = threading.Thread(
            name='segment-request',
            target=lambda: result.append(
                self.manager.get_or_create_segment('session', 'seg_0000.m4s')
            ),
        )
        request.start()
        self.assertTrue(request_reached_lock.wait(timeout=2))

        self.manager._kill_session('session')
        allow_request_to_continue.set()
        request.join(timeout=2)

        self.assertFalse(request.is_alive())
        self.assertEqual(result, [None])
        self.assertEqual(self.popen.calls, [])

    def test_shutdown_stops_all_active_sessions(self):
        first = FakeProcess()
        second = FakeProcess()
        self.manager.sessions['session']['proc'] = first
        self._add_session('other', proc=second)

        self.manager.shutdown_all()

        self.assertTrue(first.terminated)
        self.assertTrue(second.terminated)
        self.assertEqual(self.manager.sessions, {})


if __name__ == '__main__':
    unittest.main()
