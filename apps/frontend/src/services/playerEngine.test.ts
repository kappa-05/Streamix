import { describe, expect, it } from 'vitest';
import {
  isHlsUrl,
  isLiveStream,
  isTsUrl,
  mapHlsAudioTracks,
  mapHlsQualityLevels,
  resolvePlayerEngine,
} from './playerEngine';

const ALL_SUPPORTED = { hlsSupported: true, mpegtsSupported: true };
const NONE_SUPPORTED = { hlsSupported: false, mpegtsSupported: false };

describe('isHlsUrl', () => {
  it('.m3u8 diretto è HLS', () => {
    expect(isHlsUrl('http://provider.example/live/ch1.m3u8')).toBe(true);
  });
  it('pipeline backend /api/hls/ è HLS anche senza .m3u8', () => {
    expect(isHlsUrl('http://backend.example/api/hls/abc123/index.m3u8')).toBe(true);
    expect(isHlsUrl('http://backend.example/api/hls/master.m3u8?url=x')).toBe(true);
  });
  it('.ts e .mp4 non sono HLS', () => {
    expect(isHlsUrl('http://provider.example/live/ch1.ts')).toBe(false);
    expect(isHlsUrl('http://provider.example/vod/film.mp4')).toBe(false);
  });
  it('maiuscole e query non contano', () => {
    expect(isHlsUrl('http://provider.example/live/CH1.M3U8?token=abc')).toBe(true);
  });
});

describe('isTsUrl', () => {
  it('.ts diretto è TS', () => {
    expect(isTsUrl('http://provider.example/live/ch1.ts')).toBe(true);
  });
  it('live_transcode è TS', () => {
    expect(isTsUrl('http://backend.example/api/live_transcode?url=http://x/ch1.ts')).toBe(true);
  });
  it('estensione ts con URL non-.m3u8 è TS', () => {
    expect(isTsUrl('http://provider.example/live/ch1', 'ts')).toBe(true);
  });
  it('estensione ts con URL .m3u8 non è TS', () => {
    expect(isTsUrl('http://provider.example/live/ch1.m3u8', 'ts')).toBe(false);
  });
  it('.mp4 senza estensione ts non è TS', () => {
    expect(isTsUrl('http://provider.example/vod/film.mp4')).toBe(false);
    expect(isTsUrl('http://provider.example/vod/film.mp4', 'mp4')).toBe(false);
  });
});

describe('resolvePlayerEngine', () => {
  it('.m3u8 con HLS supportato → hls', () => {
    expect(resolvePlayerEngine('http://x/ch1.m3u8', undefined, ALL_SUPPORTED)).toBe('hls');
  });
  it('.m3u8 con HLS non supportato → html5 (HLS nativo)', () => {
    expect(resolvePlayerEngine('http://x/ch1.m3u8', undefined, NONE_SUPPORTED)).toBe('html5');
  });
  it('.ts con mpegts supportato → mpegts', () => {
    expect(resolvePlayerEngine('http://x/ch1.ts', undefined, ALL_SUPPORTED)).toBe('mpegts');
  });
  it('.ts con mpegts non supportato → html5', () => {
    expect(resolvePlayerEngine('http://x/ch1.ts', undefined, NONE_SUPPORTED)).toBe('html5');
  });
  it('pipeline backend /api/hls/ → hls', () => {
    expect(resolvePlayerEngine('http://b/api/hls/sid/index.m3u8', undefined, ALL_SUPPORTED)).toBe('hls');
  });
  it('live_transcode → mpegts', () => {
    expect(resolvePlayerEngine('http://b/api/live_transcode?url=http://x/ch1.ts', undefined, ALL_SUPPORTED)).toBe('mpegts');
  });
  it('.mp4 → html5 anche con tutto supportato', () => {
    expect(resolvePlayerEngine('http://x/film.mp4', 'mp4', ALL_SUPPORTED)).toBe('html5');
  });
  it('.m3u8 con estensione ts: vince HLS', () => {
    expect(resolvePlayerEngine('http://x/ch1.m3u8', 'ts', ALL_SUPPORTED)).toBe('hls');
  });
  it('URL senza estensione ma con estensione ts → mpegts', () => {
    expect(resolvePlayerEngine('http://x/live/ch1', 'ts', ALL_SUPPORTED)).toBe('mpegts');
  });
  it('solo HLS supportato: .ts cade in html5', () => {
    expect(resolvePlayerEngine('http://x/ch1.ts', undefined, { hlsSupported: true, mpegtsSupported: false })).toBe('html5');
  });
  it('solo mpegts supportato: .m3u8 cade in html5', () => {
    expect(resolvePlayerEngine('http://x/ch1.m3u8', undefined, { hlsSupported: false, mpegtsSupported: true })).toBe('html5');
  });
});

describe('isLiveStream', () => {
  it('null → false', () => {
    expect(isLiveStream(null)).toBe(false);
    expect(isLiveStream(undefined)).toBe(false);
  });
  it('tipo live → true', () => {
    expect(isLiveStream({ type: 'live' })).toBe(true);
  });
  it('vod e series → false', () => {
    expect(isLiveStream({ type: 'vod' })).toBe(false);
    expect(isLiveStream({ type: 'series' })).toBe(false);
  });
  it('tipo diverso senza container_extension → true (live senza tipo esplicito)', () => {
    expect(isLiveStream({ type: 'other' })).toBe(true);
    expect(isLiveStream({ type: 'other', rawItem: {} })).toBe(true);
  });
  it('tipo diverso con container_extension → false (VOD/serie)', () => {
    expect(isLiveStream({ type: 'other', rawItem: { container_extension: 'mp4' } })).toBe(false);
  });
});

describe('mapHlsQualityLevels', () => {
  it('livelli con altezza → etichette 1080p/720p', () => {
    const levels = mapHlsQualityLevels([
      { height: 1080, width: 1920, bitrate: 5000000 },
      { height: 720, width: 1280, bitrate: 2500000 },
    ]);
    expect(levels).toEqual([
      { id: 0, label: '1080p', height: 1080, width: 1920, bitrate: 5000000 },
      { id: 1, label: '720p', height: 720, width: 1280, bitrate: 2500000 },
    ]);
  });
  it('livello senza altezza → etichetta in kbps', () => {
    const levels = mapHlsQualityLevels([{ bitrate: 1500000 }]);
    expect(levels[0].label).toBe('1500 kbps');
  });
  it('lista assente → vuota', () => {
    expect(mapHlsQualityLevels(null)).toEqual([]);
    expect(mapHlsQualityLevels(undefined)).toEqual([]);
  });
});

describe('mapHlsAudioTracks', () => {
  it('etichette da nome, lingua o fallback; attiva solo la selezionata', () => {
    const tracks = mapHlsAudioTracks(
      [{ name: 'Italiano', lang: 'ita' }, { lang: 'eng' }, {}],
      1
    );
    expect(tracks).toEqual([
      { id: 0, label: 'Italiano', language: 'ita', active: false, kind: 'audio' },
      { id: 1, label: 'eng', language: 'eng', active: true, kind: 'audio' },
      { id: 2, label: 'Traccia 3', language: '', active: false, kind: 'audio' },
    ]);
  });
  it('lista assente → vuota', () => {
    expect(mapHlsAudioTracks(null, 0)).toEqual([]);
    expect(mapHlsAudioTracks([], 0)).toEqual([]);
  });
});
