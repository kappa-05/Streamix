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
