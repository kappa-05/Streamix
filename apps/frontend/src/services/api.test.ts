import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, XtreamAPI } from './api';
import { backendUrl } from '../config/runtime';

// api.ts usa Platform da react-native: in ambiente node lo mockiamo
// (OS 'web', come nel browser; `window` resta undefined).
vi.mock('react-native', () => ({
  Platform: { OS: 'web' }
}));

const jsonResponse = (body: unknown, ok = true, status = 200) => ({
  ok,
  status,
  json: async () => body
});

const fetchMock = vi.fn();

describe('XtreamAPI.fetchJSON', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('risposta ok: restituisce il JSON e chiama fetch con l\u2019URL dato', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ user_info: { auth: 1 } }));

    const data = await XtreamAPI.fetchJSON<{ user_info: { auth: number } }>(
      'http://example.com/player_api.php',
      false
    );

    expect(data).toEqual({ user_info: { auth: 1 } });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://example.com/player_api.php',
      expect.objectContaining({ headers: { Accept: 'application/json' } })
    );
  });

  it('errore con detail: ApiError con titolo + dettaglio, status e detail popolati', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        { error: 'Destinazione non consentita', detail: 'Destinazione IP non pubblica' },
        false,
        403
      )
    );

    let caught: unknown;
    try {
      await XtreamAPI.fetchJSON('http://example.com/player_api.php', false);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ApiError);
    const apiErr = caught as ApiError;
    expect(apiErr.name).toBe('ApiError');
    expect(apiErr.status).toBe(403);
    expect(apiErr.detail).toBe('Destinazione IP non pubblica');
    expect(apiErr.message).toBe('Destinazione non consentita\nDestinazione IP non pubblica');
  });

  it('errore senza detail: solo il titolo, detail undefined', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ error: 'Errore interno' }, false, 500)
    );

    let caught: unknown;
    try {
      await XtreamAPI.fetchJSON('http://example.com/player_api.php', false);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ApiError);
    const apiErr = caught as ApiError;
    expect(apiErr.message).toBe('Errore interno');
    expect(apiErr.status).toBe(500);
    expect(apiErr.detail).toBeUndefined();
  });

  it('titolo letto anche dal campo message quando manca error', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ message: 'Servizio non disponibile' }, false, 503)
    );

    await expect(
      XtreamAPI.fetchJSON('http://example.com/player_api.php', false)
    ).rejects.toMatchObject({ message: 'Servizio non disponibile', status: 503 });
  });

  it('corpo d\u2019errore non JSON: errore generico con lo status', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => {
        throw new Error('not json');
      }
    });

    await expect(
      XtreamAPI.fetchJSON('http://example.com/player_api.php', false)
    ).rejects.toMatchObject({ message: 'Errore HTTP 500', status: 500 });
  });

  it('detail con credenziali nell\u2019URL: mascherato, mai esposto', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          error: 'Rifiutato',
          detail: 'Vedi http://user:secret123@example.com/x per i dettagli'
        },
        false,
        403
      )
    );

    let caught: unknown;
    try {
      await XtreamAPI.fetchJSON('http://example.com/player_api.php', false);
    } catch (err) {
      caught = err;
    }
    const apiErr = caught as ApiError;
    expect(apiErr.detail).toBe('Vedi http://…@example.com/x per i dettagli');
    expect(apiErr.message).not.toContain('secret123');
  });

  it('detail lunghissimo: troncato a 300 caratteri', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ error: 'Rifiutato', detail: 'x'.repeat(400) }, false, 403)
    );

    let caught: unknown;
    try {
      await XtreamAPI.fetchJSON('http://example.com/player_api.php', false);
    } catch (err) {
      caught = err;
    }
    const apiErr = caught as ApiError;
    expect(apiErr.detail).toHaveLength(301); // 300 caratteri + '…'
    expect(apiErr.detail?.endsWith('…')).toBe(true);
  });

  it('timeout: richiesta che non risponde mai -> errore di timeout', async () => {
    fetchMock.mockImplementation((_url: string, opts: { signal?: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        opts.signal?.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      })
    );

    await expect(
      XtreamAPI.fetchJSON('http://example.com/lento', false, 50)
    ).rejects.toThrow('Timeout richiesta (0.05s). Il server non risponde.');
  });

  it('errore di rete non-abort: propagato così com\u2019è', async () => {
    fetchMock.mockRejectedValue(new Error('Network down'));

    await expect(
      XtreamAPI.fetchJSON('http://example.com/player_api.php', false)
    ).rejects.toThrow('Network down');
  });
});

describe('XtreamAPI.normalizeHost', () => {
  it('aggiunge http:// se manca lo schema', () => {
    expect(XtreamAPI.normalizeHost('example.com')).toBe('http://example.com');
  });

  it('toglie player_api.php e slash finali', () => {
    expect(XtreamAPI.normalizeHost('https://example.com/player_api.php')).toBe(
      'https://example.com'
    );
    expect(XtreamAPI.normalizeHost('http://example.com:8080/')).toBe(
      'http://example.com:8080'
    );
  });

  it('host vuoto: stringa vuota', () => {
    expect(XtreamAPI.normalizeHost('')).toBe('');
    expect(XtreamAPI.normalizeHost('   ')).toBe('');
  });
});

describe('XtreamAPI.fetchJSON con retry (Blocco 7)', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const retryOpts = { retryOnTransient: true, retryDelayMs: 10 };

  // fetch che non risponde mai, ma rifiuta all'abort (come il timeout reale).
  const neverResolving = (_url: string, opts: { signal?: AbortSignal }) =>
    new Promise((_resolve, reject) => {
      opts.signal?.addEventListener('abort', () => {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });

  it('retry: errore di rete al primo tentativo, successo al secondo', async () => {
    fetchMock
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));

    const data = await XtreamAPI.fetchJSON(
      'http://example.com/player_api.php',
      false,
      15000,
      retryOpts
    );

    expect(data).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retry: timeout al primo tentativo, successo al secondo', async () => {
    fetchMock
      .mockImplementationOnce(neverResolving)
      .mockResolvedValueOnce(jsonResponse({ ok: true }));

    const data = await XtreamAPI.fetchJSON(
      'http://example.com/lento',
      false,
      50,
      retryOpts
    );

    expect(data).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('nessun retry su 403 con risposta del backend', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ error: 'Destinazione non consentita' }, false, 403)
    );

    await expect(
      XtreamAPI.fetchJSON('http://example.com/player_api.php', false, 15000, retryOpts)
    ).rejects.toMatchObject({ status: 403 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('nessun retry su 500 con risposta del backend', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: 'Errore interno' }, false, 500));

    await expect(
      XtreamAPI.fetchJSON('http://example.com/player_api.php', false, 15000, retryOpts)
    ).rejects.toMatchObject({ status: 500 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retry esaurito: due errori di rete -> lancia, esattamente 2 chiamate', async () => {
    fetchMock.mockRejectedValue(new Error('Network down'));

    await expect(
      XtreamAPI.fetchJSON('http://example.com/player_api.php', false, 15000, retryOpts)
    ).rejects.toThrow('Network down');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('senza opt-in: errore di rete non ritentato (1 sola chiamata)', async () => {
    fetchMock.mockRejectedValue(new Error('Network down'));

    await expect(
      XtreamAPI.fetchJSON('http://example.com/player_api.php', false)
    ).rejects.toThrow('Network down');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('XtreamAPI.checkBackendHealth (Blocco 7)', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('backend su: 200 -> true, chiama /api/version', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ app: 'IPTV Player V2' }));

    await expect(XtreamAPI.checkBackendHealth()).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      backendUrl('/api/version'),
      expect.objectContaining({ signal: expect.anything() })
    );
  });

  it('backend con errore HTTP: 500 -> false', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: 'Errore' }, false, 500));

    await expect(XtreamAPI.checkBackendHealth()).resolves.toBe(false);
  });

  it('backend irraggiungibile: errore di rete -> false', async () => {
    fetchMock.mockRejectedValue(new Error('Network down'));

    await expect(XtreamAPI.checkBackendHealth()).resolves.toBe(false);
  });

  it('backend che non risponde: timeout -> false, senza retry', async () => {
    fetchMock.mockImplementation((_url: string, opts: { signal?: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        opts.signal?.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      })
    );

    await expect(XtreamAPI.checkBackendHealth(50)).resolves.toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('XtreamAPI.getHlsUrl / buildStreamUrl (Blocco 2 Fase 3)', () => {
  const account = {
    id: 'acc1',
    host: 'http://provider.example.com',
    username: 'user',
    password: 'pass',
    useProxy: true
  } as any;

  const paramsOf = (url: string) => new URL(url).searchParams;

  it('getHlsUrl senza force: niente h264=1, durata presente', () => {
    const url = XtreamAPI.getHlsUrl('http://media.example.com/film.mp4', { duration_secs: 3600 });
    const p = paramsOf(url);
    expect(url).toContain('/api/hls/master.m3u8');
    expect(p.get('h264')).toBeNull();
    expect(p.get('duration')).toBe('3600');
    expect(p.get('url')).toBe('http://media.example.com/film.mp4');
  });

  it('getHlsUrl con forceH264=true: h264=1 presente (fallback dopo errore)', () => {
    const url = XtreamAPI.getHlsUrl('http://media.example.com/film.mp4', { duration_secs: 60 }, true);
    expect(paramsOf(url).get('h264')).toBe('1');
  });

  it('VOD Xtream: passa dalla pipeline HLS senza h264=1', () => {
    const url = XtreamAPI.buildStreamUrl(account, { stream_id: 42, container_extension: 'mp4', duration_secs: 3600 }, 'vod');
    const p = paramsOf(url);
    expect(url).toContain('/api/hls/master.m3u8');
    expect(p.get('h264')).toBeNull();
    expect(p.get('url')).toBe('http://provider.example.com/movie/user/pass/42.mp4');
  });

  it('Serie Xtream: passa dalla pipeline HLS senza h264=1', () => {
    const url = XtreamAPI.buildStreamUrl(account, { stream_id: 7, container_extension: 'mkv', duration_secs: 1800 }, 'series');
    const p = paramsOf(url);
    expect(url).toContain('/api/hls/master.m3u8');
    expect(p.get('h264')).toBeNull();
    expect(p.get('url')).toBe('http://provider.example.com/series/user/pass/7.mkv');
  });

  it('VOD con direct_source (M3U): pipeline HLS senza h264=1', () => {
    const url = XtreamAPI.buildStreamUrl(account, { direct_source: 'http://media.example.com/film.mp4', duration_secs: 1200 }, 'vod');
    const p = paramsOf(url);
    expect(url).toContain('/api/hls/master.m3u8');
    expect(p.get('h264')).toBeNull();
    expect(p.get('url')).toBe('http://media.example.com/film.mp4');
  });

  it('Live invariato: via proxy, niente pipeline HLS e niente h264=1', () => {
    const url = XtreamAPI.buildStreamUrl(account, { stream_id: 99 }, 'live');
    expect(url).toContain('/api/proxy');
    expect(url).not.toContain('/api/hls/');
    expect(paramsOf(url).get('h264')).toBeNull();
  });
});

describe('XtreamAPI.unwrapProxyUrl (Blocco 2 Fase 3)', () => {
  it('toglie un avvolgimento /api/proxy?url=', () => {
    expect(
      XtreamAPI.unwrapProxyUrl('/api/proxy?url=http%3A%2F%2Fmedia.example.com%2Ffilm.mp4')
    ).toBe('http://media.example.com/film.mp4');
  });

  it('toglie avvolgimenti annidati e lascia intatto un URL grezzo', () => {
    const nested = '/api/proxy?url=' + encodeURIComponent('http://localhost:8080/api/proxy?url=' + encodeURIComponent('http://media.example.com/film.mp4'));
    expect(XtreamAPI.unwrapProxyUrl(nested)).toBe('http://media.example.com/film.mp4');
    expect(XtreamAPI.unwrapProxyUrl('http://media.example.com/film.mp4')).toBe('http://media.example.com/film.mp4');
  });

  it('VOD con direct_source avvolto nel proxy: HLS con URL originale, senza h264=1', () => {
    const account = { id: 'acc1', host: 'http://provider.example.com', username: 'user', password: 'pass', useProxy: true } as any;
    const url = XtreamAPI.buildStreamUrl(
      account,
      { direct_source: '/api/proxy?url=http%3A%2F%2Fmedia.example.com%2Ffilm.mp4', duration_secs: 900 },
      'vod'
    );
    const p = new URL(url).searchParams;
    expect(url).toContain('/api/hls/master.m3u8');
    expect(p.get('url')).toBe('http://media.example.com/film.mp4');
    expect(p.get('h264')).toBeNull();
  });
});
