import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, XtreamAPI } from './api';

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
