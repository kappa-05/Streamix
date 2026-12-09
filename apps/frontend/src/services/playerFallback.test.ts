import { describe, expect, it } from 'vitest';
import {
  addH264Fallback,
  classifyHlsError,
  classifyHtml5Error,
  classifyMpegtsError,
  decideFallbackRecovery,
  extractHlsMediaPlaylistUrl,
  hasH264Forced,
  html5ErrorLabel,
  isBackendHlsMasterUrl,
  isBackendHlsMediaPlaylistUrl,
  needsAudioTranscode,
  toM3u8Url,
  toTsUrl,
  withQueryParam,
  type HlsErrorInput,
} from './playerFallback';

describe('withQueryParam', () => {
  it('aggiunge il parametro a un URL senza query', () => {
    expect(withQueryParam('http://x/stream.m3u8', 'h264', '1')).toBe('http://x/stream.m3u8?h264=1');
  });
  it('accoda con & se la query esiste', () => {
    expect(withQueryParam('http://x/stream.m3u8?url=http%3A%2F%2Fy%2Ff.mp4', 'h264', '1')).toBe(
      'http://x/stream.m3u8?url=http%3A%2F%2Fy%2Ff.mp4&h264=1'
    );
  });
  it('sostituisce il parametro esistente', () => {
    expect(withQueryParam('http://x/s.m3u8?h264=0', 'h264', '1')).toBe('http://x/s.m3u8?h264=1');
  });
  it('URL relativo: funziona con base localhost', () => {
    expect(withQueryParam('/api/hls/master.m3u8?url=http%3A%2F%2Fy%2Ff.mp4', 'h264', '1')).toContain('h264=1');
  });
});

describe('hasH264Forced', () => {
  it('h264=1 e force_h264=1 → true', () => {
    expect(hasH264Forced('http://x/s.m3u8?h264=1')).toBe(true);
    expect(hasH264Forced('http://x/s.m3u8?url=a&force_h264=1')).toBe(true);
  });
  it('h264=0, h264=10 o parametro simile → false', () => {
    expect(hasH264Forced('http://x/s.m3u8?h264=0')).toBe(false);
    expect(hasH264Forced('http://x/s.m3u8?h264=10')).toBe(false);
    expect(hasH264Forced('http://x/s.m3u8?xh264=1')).toBe(false);
    expect(hasH264Forced('http://x/s.m3u8')).toBe(false);
  });
});

describe('addH264Fallback', () => {
  it('aggiunge h264=1 preservando la query', () => {
    expect(addH264Fallback('http://x/s.m3u8?url=a')).toBe('http://x/s.m3u8?url=a&h264=1');
  });
});

describe('toTsUrl / toM3u8Url', () => {
  it('.m3u8 → .ts con query preservata', () => {
    expect(toTsUrl('http://x/ch1.m3u8?token=abc')).toBe('http://x/ch1.ts?token=abc');
  });
  it('.ts → .m3u8 con query preservata', () => {
    expect(toM3u8Url('http://x/ch1.ts?token=abc')).toBe('http://x/ch1.m3u8?token=abc');
  });
  it('URL già nel formato giusto → null', () => {
    expect(toTsUrl('http://x/ch1.ts')).toBeNull();
    expect(toM3u8Url('http://x/ch1.m3u8')).toBeNull();
  });
  it('.ts a metà percorso (non finale) → null', () => {
    expect(toM3u8Url('http://x/ch1.ts/segmento')).toBeNull();
    expect(toTsUrl('http://x/ch1.m3u8/segmento')).toBeNull();
  });
  it('maiuscole → convertito', () => {
    expect(toTsUrl('http://x/CH1.M3U8')).toBe('http://x/CH1.ts');
  });
});

describe('isBackendHlsMasterUrl / isBackendHlsMediaPlaylistUrl', () => {
  it('master riconosciuto, non è media playlist', () => {
    expect(isBackendHlsMasterUrl('http://b/api/hls/master.m3u8?url=x')).toBe(true);
    expect(isBackendHlsMediaPlaylistUrl('http://b/api/hls/master.m3u8?url=x')).toBe(false);
  });
  it('media playlist index e playlist riconosciute', () => {
    expect(isBackendHlsMediaPlaylistUrl('http://b/api/hls/abc123/index.m3u8?audio_track=1')).toBe(true);
    expect(isBackendHlsMediaPlaylistUrl('http://b/api/hls/abc123/playlist.m3u8')).toBe(true);
    expect(isBackendHlsMasterUrl('http://b/api/hls/abc123/index.m3u8')).toBe(false);
  });
  it('altri URL HLS del provider → false', () => {
    expect(isBackendHlsMasterUrl('http://x/live/ch1.m3u8')).toBe(false);
    expect(isBackendHlsMediaPlaylistUrl('http://x/live/ch1.m3u8')).toBe(false);
  });
});

describe('extractHlsMediaPlaylistUrl', () => {
  it('URL assoluto nel master', () => {
    const text = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000\nhttp://b/api/hls/sid1/index.m3u8\n';
    expect(extractHlsMediaPlaylistUrl(text, 'http://b/api/hls/master.m3u8')).toBe('http://b/api/hls/sid1/index.m3u8');
  });
  it('URL relativo risolto contro il master', () => {
    const text = '#EXTM3U\n/api/hls/sid2/playlist.m3u8\n';
    expect(extractHlsMediaPlaylistUrl(text, 'http://b/api/hls/master.m3u8?url=x')).toBe(
      'http://b/api/hls/sid2/playlist.m3u8'
    );
  });
  it('nessuna media playlist → null', () => {
    expect(extractHlsMediaPlaylistUrl('#EXTM3U\nhttp://x/live/ch1.m3u8\n', 'http://b/api/hls/master.m3u8')).toBeNull();
  });
});

describe('needsAudioTranscode', () => {
  it('AC-3, E-AC-3 e Dolby → true', () => {
    expect(needsAudioTranscode('ac3')).toBe(true);
    expect(needsAudioTranscode('AC-3')).toBe(true);
    expect(needsAudioTranscode('eac3')).toBe(true);
    expect(needsAudioTranscode('E-AC-3')).toBe(true);
    expect(needsAudioTranscode('Dolby Digital')).toBe(true);
  });
  it('AAC, MP3 e stringa vuota → false', () => {
    expect(needsAudioTranscode('aac')).toBe(false);
    expect(needsAudioTranscode('mp3')).toBe(false);
    expect(needsAudioTranscode('')).toBe(false);
  });
});

describe('html5ErrorLabel', () => {
  it('codici 1-4 con etichette italiane', () => {
    expect(html5ErrorLabel(1)).toBe('riproduzione interrotta');
    expect(html5ErrorLabel(2)).toBe('errore di rete');
    expect(html5ErrorLabel(3)).toBe('errore di decodifica');
    expect(html5ErrorLabel(4)).toBe('formato non supportato');
  });
  it('codice sconosciuto → etichetta generica', () => {
    expect(html5ErrorLabel(0)).toBe('errore sconosciuto');
    expect(html5ErrorLabel(99)).toBe('errore sconosciuto');
  });
});

const hlsBase: HlsErrorInput = {
  type: 'networkError',
  details: 'fragLoadError',
  isLive: false,
  path: '/api/hls/master.m3u8',
  targetUrl: 'http://b/api/hls/master.m3u8?url=http%3A%2F%2Fx%2Ff.mp4',
  isSwitching: false,
  manifestReloadAttempted: false,
  hlsFallbackAttempted: false,
  mediaRecoveryAttempted: false,
};

describe('classifyHlsError', () => {
  it('errore manifest, prima volta → manifest-reload', () => {
    expect(classifyHlsError({ ...hlsBase, details: 'manifestLoadError' })).toEqual({ kind: 'manifest-reload' });
    expect(classifyHlsError({ ...hlsBase, details: 'manifestLoadTimeout' })).toEqual({ kind: 'manifest-reload' });
  });
  it('errore manifest già tentato → terminale con destroy', () => {
    const action = classifyHlsError({ ...hlsBase, details: 'manifestLoadError', manifestReloadAttempted: true });
    expect(action).toEqual({
      kind: 'terminal',
      message: 'Connessione al flusso interrotta. Riprova la riproduzione.',
      destroyHls: true,
    });
  });
  it('errore frammenti, prima volta → start-load; seconda → terminale con destroy', () => {
    expect(classifyHlsError(hlsBase)).toEqual({ kind: 'start-load' });
    expect(classifyHlsError({ ...hlsBase, hlsFallbackAttempted: true })).toEqual({
      kind: 'terminal',
      message: 'Connessione al flusso interrotta. Riprova la riproduzione.',
      destroyHls: true,
    });
  });
  it('errore media, prima volta → media-recovery; seconda → terminale senza destroy', () => {
    expect(classifyHlsError({ ...hlsBase, type: 'mediaError' })).toEqual({ kind: 'media-recovery' });
    expect(classifyHlsError({ ...hlsBase, type: 'mediaError', mediaRecoveryAttempted: true })).toEqual({
      kind: 'terminal',
      message: 'Formato multimediale non supportato o danneggiato.',
      destroyHls: false,
    });
  });
  it('altro errore, live diretto .m3u8 → ripiego .ts', () => {
    const action = classifyHlsError({
      ...hlsBase,
      type: 'otherError',
      isLive: true,
      path: '/live/ch1.m3u8',
      targetUrl: 'http://x/live/ch1.m3u8?token=abc',
    });
    expect(action).toEqual({ kind: 'live-ts-fallback', url: 'http://x/live/ch1.ts?token=abc' });
  });
  it('altro errore, live via backend HLS → terminale (niente ripiego .ts)', () => {
    const action = classifyHlsError({
      ...hlsBase,
      type: 'otherError',
      isLive: true,
      path: '/api/hls/sid/index.m3u8',
      targetUrl: 'http://b/api/hls/sid/index.m3u8',
    });
    expect(action.kind).toBe('terminal');
  });
  it('altro errore, live in cambio canale → terminale', () => {
    const action = classifyHlsError({
      ...hlsBase,
      type: 'otherError',
      isLive: true,
      path: '/live/ch1.m3u8',
      targetUrl: 'http://x/live/ch1.m3u8',
      isSwitching: true,
    });
    expect(action.kind).toBe('terminal');
  });
  it('altro errore, VOD master backend senza h264 → ripiego h264=1', () => {
    const action = classifyHlsError({ ...hlsBase, type: 'otherError' });
    expect(action).toEqual({
      kind: 'h264-fallback',
      url: 'http://b/api/hls/master.m3u8?url=http%3A%2F%2Fx%2Ff.mp4&h264=1',
    });
  });
  it('altro errore, VOD master backend con h264=1 → terminale', () => {
    const action = classifyHlsError({
      ...hlsBase,
      type: 'otherError',
      targetUrl: 'http://b/api/hls/master.m3u8?url=http%3A%2F%2Fx%2Ff.mp4&h264=1',
    });
    expect(action.kind).toBe('terminal');
  });
  it('altro errore, VOD non-master → terminale', () => {
    const action = classifyHlsError({
      ...hlsBase,
      type: 'otherError',
      path: '/live/film.m3u8',
      targetUrl: 'http://x/live/film.m3u8',
    });
    expect(action).toEqual({
      kind: 'terminal',
      message: 'Impossibile caricare il flusso multimediale.',
      destroyHls: false,
    });
  });
});

describe('classifyMpegtsError', () => {
  const base = {
    isLive: true,
    cleanUrl: 'http://x/live/ch1.ts',
    targetUrl: 'http://x/live/ch1.ts',
    liveTranscodeFallbackAttempted: false,
    liveFormatFallbackAttempted: false,
  };
  it('live, prima volta → transcode', () => {
    expect(classifyMpegtsError(base)).toEqual({ kind: 'transcode-fallback' });
  });
  it('live, transcode già tentato → ripiego .m3u8', () => {
    expect(classifyMpegtsError({ ...base, liveTranscodeFallbackAttempted: true })).toEqual({
      kind: 'format-fallback',
      url: 'http://x/live/ch1.m3u8',
    });
  });
  it('live, entrambi tentati → terminale (messaggio MPEG-TS)', () => {
    const action = classifyMpegtsError({ ...base, liveTranscodeFallbackAttempted: true, liveFormatFallbackAttempted: true });
    expect(action).toEqual({
      kind: 'terminal',
      message: 'Errore durante la lettura del flusso MPEG-TS. Prova a riavviare il canale.',
    });
  });
  it('live già in transcode → terminale (messaggio transcodifica)', () => {
    const action = classifyMpegtsError({
      ...base,
      cleanUrl: 'http://b/api/live_transcode?url=http://x/ch1.ts',
      targetUrl: 'http://b/api/live_transcode?url=http://x/ch1.ts',
      liveTranscodeFallbackAttempted: true,
      liveFormatFallbackAttempted: true,
    });
    expect(action).toEqual({
      kind: 'terminal',
      message: 'Il canale usa un formato che il browser non riesce a riprodurre nemmeno con la transcodifica.',
    });
  });
  it('non-live → terminale diretto', () => {
    expect(classifyMpegtsError({ ...base, isLive: false }).kind).toBe('terminal');
  });
  it('live con URL senza .ts finale → niente ripiego .m3u8, terminale', () => {
    const action = classifyMpegtsError({
      ...base,
      cleanUrl: 'http://x/live/ch1',
      targetUrl: 'http://x/live/ch1',
      liveTranscodeFallbackAttempted: true,
    });
    expect(action.kind).toBe('terminal');
  });
});

describe('classifyHtml5Error', () => {
  it('live .ts → ripiego .m3u8', () => {
    expect(classifyHtml5Error({ isLive: true, activeUrl: 'http://x/ch1.ts', isSwitching: false, h264FallbackAttempted: false })).toEqual({
      kind: 'live-m3u8-fallback',
      url: 'http://x/ch1.m3u8',
    });
  });
  it('live senza .ts → terminale', () => {
    expect(
      classifyHtml5Error({ isLive: true, activeUrl: 'http://x/ch1.mp4', isSwitching: false, h264FallbackAttempted: false }).kind
    ).toBe('terminal');
  });
  it('in cambio canale → terminale', () => {
    expect(
      classifyHtml5Error({ isLive: true, activeUrl: 'http://x/ch1.ts', isSwitching: true, h264FallbackAttempted: false }).kind
    ).toBe('terminal');
  });
  it('VOD diretto (non HLS) → pipeline HLS', () => {
    expect(
      classifyHtml5Error({ isLive: false, activeUrl: 'http://x/film.mp4', isSwitching: false, h264FallbackAttempted: false })
    ).toEqual({ kind: 'hls-pipeline-fallback' });
  });
  it('VOD via HLS senza h264 → ripiego h264=1', () => {
    expect(
      classifyHtml5Error({
        isLive: false,
        activeUrl: 'http://b/api/hls/sid/index.m3u8',
        isSwitching: false,
        h264FallbackAttempted: false,
      })
    ).toEqual({ kind: 'h264-fallback', url: 'http://b/api/hls/sid/index.m3u8?h264=1' });
  });
  it('VOD via HLS con h264=1 → terminale', () => {
    expect(
      classifyHtml5Error({
        isLive: false,
        activeUrl: 'http://b/api/hls/sid/index.m3u8?h264=1',
        isSwitching: false,
        h264FallbackAttempted: false,
      }).kind
    ).toBe('terminal');
  });
  it('VOD via HLS con h264 già tentato → terminale', () => {
    expect(
      classifyHtml5Error({
        isLive: false,
        activeUrl: 'http://b/api/hls/sid/index.m3u8',
        isSwitching: false,
        h264FallbackAttempted: true,
      }).kind
    ).toBe('terminal');
  });
  it('URL vuoto → terminale', () => {
    expect(
      classifyHtml5Error({ isLive: false, activeUrl: '', isSwitching: false, h264FallbackAttempted: false })
    ).toEqual({ kind: 'terminal', message: 'Impossibile riprodurre lo stream multimediale.' });
  });
});

describe('decideFallbackRecovery', () => {
  it('live, prima volta → transcode', () => {
    expect(
      decideFallbackRecovery({ isLive: true, activeUrl: 'http://x/ch1.ts', liveTranscodeFallbackAttempted: false, h264FallbackAttempted: false })
    ).toEqual({ kind: 'transcode' });
  });
  it('live, transcode già tentato → ricarica stesso URL', () => {
    expect(
      decideFallbackRecovery({ isLive: true, activeUrl: 'http://x/ch1.ts', liveTranscodeFallbackAttempted: true, h264FallbackAttempted: false })
    ).toEqual({ kind: 'reload', url: 'http://x/ch1.ts' });
  });
  it('live già in transcode → ricarica stesso URL', () => {
    expect(
      decideFallbackRecovery({
        isLive: true,
        activeUrl: 'http://b/api/live_transcode?url=http://x/ch1.ts',
        liveTranscodeFallbackAttempted: false,
        h264FallbackAttempted: false,
      })
    ).toEqual({ kind: 'reload', url: 'http://b/api/live_transcode?url=http://x/ch1.ts' });
  });
  it('VOD via HLS senza h264 → h264 con URL', () => {
    expect(
      decideFallbackRecovery({
        isLive: false,
        activeUrl: 'http://b/api/hls/sid/index.m3u8',
        liveTranscodeFallbackAttempted: false,
        h264FallbackAttempted: false,
      })
    ).toEqual({ kind: 'h264', url: 'http://b/api/hls/sid/index.m3u8?h264=1' });
  });
  it('VOD via HLS con h264 già tentato → ricarica stesso URL', () => {
    expect(
      decideFallbackRecovery({
        isLive: false,
        activeUrl: 'http://b/api/hls/sid/index.m3u8',
        liveTranscodeFallbackAttempted: false,
        h264FallbackAttempted: true,
      })
    ).toEqual({ kind: 'reload', url: 'http://b/api/hls/sid/index.m3u8' });
  });
  it('VOD via HLS con force_h264=1 → ricarica stesso URL', () => {
    expect(
      decideFallbackRecovery({
        isLive: false,
        activeUrl: 'http://b/api/hls/sid/index.m3u8?force_h264=1',
        liveTranscodeFallbackAttempted: false,
        h264FallbackAttempted: false,
      })
    ).toEqual({ kind: 'reload', url: 'http://b/api/hls/sid/index.m3u8?force_h264=1' });
  });
  it('VOD diretto (non HLS) → pipeline HLS', () => {
    expect(
      decideFallbackRecovery({ isLive: false, activeUrl: 'http://x/film.mp4', liveTranscodeFallbackAttempted: false, h264FallbackAttempted: false })
    ).toEqual({ kind: 'hls-pipeline' });
  });
});
