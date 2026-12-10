// Test errori e stati auth (Fase 4, Blocco 9).
// Consolidamento dei flussi dei Blocchi 4-8: mapping errori in italiano
// senza leak tecnici, sessione scaduta/offline rilevata all'avvio,
// logout volontario distinto da SIGNED_OUT inatteso. Solo logica e
// mock del client Supabase: nessun accesso reale, nessuna rete.
import { describe, expect, it, vi, afterEach } from 'vitest';
import type { Session, SupabaseClient, User } from '@supabase/supabase-js';
import {
  STREAMIX_SESSION_EXPIRED_MESSAGE,
  STREAMIX_SESSION_OFFLINE_MESSAGE,
  consumeVoluntaryStreamixSignOut,
  handleStreamixAuthCallback,
  hasStoredStreamixSession,
  isNetworkAuthError,
  mapAuthError,
  signOutStreamix,
} from './streamixAuth';

const makeUser = (overrides: Partial<User> = {}): User =>
  ({
    id: 'user-id-1',
    email: 'utente@example.com',
    user_metadata: { display_name: 'Utente Prova' },
    app_metadata: {},
    aud: 'authenticated',
    created_at: '2026-12-10T00:00:00Z',
    ...overrides,
  }) as User;

const makeSession = (user: User): Session =>
  ({
    access_token: 'tok-test',
    refresh_token: 'ref-test',
    expires_in: 3600,
    token_type: 'bearer',
    user,
  }) as Session;

type MockSessionResult = {
  data: { session: Session | null };
  error: { message: string; code?: string; status?: number } | null;
};

const makeMockClient = (getSessionImpl?: () => Promise<MockSessionResult>) => {
  const auth = {
    getSession: vi.fn(getSessionImpl ?? (async (): Promise<MockSessionResult> => ({ data: { session: null }, error: null }))),
    exchangeCodeForSession: vi.fn(async (): Promise<MockSessionResult> => ({ data: { session: null }, error: null })),
    setSession: vi.fn(async (): Promise<MockSessionResult> => ({ data: { session: null }, error: null })),
    signOut: vi.fn(async (): Promise<{ error: { message: string } | null }> => ({ error: null })),
  };
  const client = { auth } as unknown as SupabaseClient;
  return { client, auth };
};

/** Finge un localStorage con le chiavi date (ambiente test = node). */
const stubLocalStorage = (keys: string[]) => {
  (globalThis as unknown as { localStorage?: unknown }).localStorage = {
    length: keys.length,
    key: (i: number) => keys[i] ?? null,
  };
};

afterEach(() => {
  delete (globalThis as unknown as { localStorage?: unknown }).localStorage;
});

describe('mapAuthError — sessione scaduta', () => {
  it('refresh token non valido → "sessione scaduta"', () => {
    expect(mapAuthError({ message: 'Invalid Refresh Token: Refresh Token Not Found' })).toMatch(/sessione è scaduta/i);
  });

  it('JWT scaduto → "sessione scaduta"', () => {
    expect(mapAuthError({ message: 'JWT expired' })).toMatch(/sessione è scaduta/i);
  });

  it('sessione scaduta esplicita → "sessione scaduta"', () => {
    expect(mapAuthError({ message: 'session expired' })).toMatch(/sessione è scaduta/i);
  });

  it('utente cancellato (sub claim) → "sessione scaduta"', () => {
    expect(mapAuthError({ message: 'User from sub claim in JWT does not exist' })).toMatch(/sessione è scaduta/i);
  });

  it('codice refresh_token_not_found → "sessione scaduta"', () => {
    expect(mapAuthError({ message: 'Auth error', code: 'refresh_token_not_found' })).toMatch(/sessione è scaduta/i);
  });

  it('codice session_expired → "sessione scaduta"', () => {
    expect(mapAuthError({ message: 'Auth error', code: 'session_expired' })).toMatch(/sessione è scaduta/i);
  });

  it('"Token has expired or is invalid" resta il messaggio del link (non sessione)', () => {
    expect(mapAuthError({ message: 'Token has expired or is invalid' })).toMatch(/link di conferma è scaduto/);
  });
});

describe('mapAuthError — rate limit', () => {
  it('status 429 senza messaggio → "Troppi tentativi"', () => {
    expect(mapAuthError({ message: '', status: 429 })).toMatch(/Troppi tentativi/);
  });

  it('codice over_email_send_rate_limit → "Troppi tentativi"', () => {
    expect(mapAuthError({ message: 'Email rate limit exceeded', code: 'over_email_send_rate_limit' })).toMatch(
      /Troppi tentativi/,
    );
  });

  it('codice over_request_rate_limit → "Troppi tentativi"', () => {
    expect(mapAuthError({ message: 'Too many requests', code: 'over_request_rate_limit' })).toMatch(/Troppi tentativi/);
  });

  it('cooldown reinvio ("For security purposes…") → "Troppi tentativi"', () => {
    expect(
      mapAuthError({ message: 'For security purposes, you can only request this once every 60 seconds' }),
    ).toMatch(/Troppi tentativi/);
  });
});

describe('mapAuthError — rete e assenza di leak tecnici', () => {
  it('timeout → "Connessione non disponibile"', () => {
    expect(mapAuthError(new Error('The operation timed out'))).toMatch(/Connessione non disponibile/);
    expect(mapAuthError({ message: 'Request timed out' })).toMatch(/Connessione non disponibile/);
  });

  it('AbortError → "Connessione non disponibile"', () => {
    expect(mapAuthError({ message: 'AbortError: The user aborted a request.' })).toMatch(/Connessione non disponibile/);
  });

  it('nessun messaggio tecnico trapelato in nessun errore mappato', () => {
    const raws: unknown[] = [
      { message: 'Invalid Refresh Token: Refresh Token Not Found', status: 400 },
      { message: 'Email rate limit exceeded', code: 'over_email_send_rate_limit', status: 429 },
      new TypeError('Failed to fetch'),
      { message: 'For security purposes, you can only request this once every 60 seconds' },
      { message: 'User already registered' },
      { message: 'Invalid login credentials' },
      { message: 'Token has expired or is invalid' },
      { message: 'Some unknown AuthApiError exploded', code: 'unexpected_failure', status: 500 },
      { message: '{"error":"weird json"}' },
      new Error('AuthApiError: Database error querying schema'),
    ];
    const banned = [/400/, /401/, /403/, /404/, /429/, /500/, /AuthApiError/i, /TypeError/i, /Failed to fetch/i, /JSON/i, /^\{/];
    for (const raw of raws) {
      const mapped = mapAuthError(raw);
      for (const pattern of banned) {
        expect(mapped).not.toMatch(pattern);
      }
      expect(mapped.length).toBeGreaterThan(0);
    }
  });
});

describe('isNetworkAuthError', () => {
  it('TypeError Failed to fetch → true', () => {
    expect(isNetworkAuthError(new TypeError('Failed to fetch'))).toBe(true);
  });

  it('oggetto semplice PostgREST { message } → true', () => {
    expect(isNetworkAuthError({ message: 'TypeError: Failed to fetch', details: '' })).toBe(true);
  });

  it('JWT expired → false (non è rete)', () => {
    expect(isNetworkAuthError(new Error('JWT expired'))).toBe(false);
  });

  it('Invalid Refresh Token → false (non è rete)', () => {
    expect(isNetworkAuthError({ message: 'Invalid Refresh Token' })).toBe(false);
  });
});

describe('hasStoredStreamixSession', () => {
  it('nessun localStorage → false', () => {
    expect(hasStoredStreamixSession()).toBe(false);
  });

  it('chiave sb-*-auth-token presente → true', () => {
    stubLocalStorage(['sb-pzfvqrydlfthquqqbbts-auth-token', 'altra-chiave']);
    expect(hasStoredStreamixSession()).toBe(true);
  });

  it('solo altre chiavi → false', () => {
    stubLocalStorage(['iptv_v2_fav_123', 'sb-altro']);
    expect(hasStoredStreamixSession()).toBe(false);
  });
});

describe('handleStreamixAuthCallback — sessionStatus', () => {
  it('sessione valida → active', async () => {
    const { client } = makeMockClient(async () => ({ data: { session: makeSession(makeUser()) }, error: null }));
    const r = await handleStreamixAuthCallback(client, 'https://app.example/');
    expect(r.sessionUser?.email).toBe('utente@example.com');
    expect(r.sessionStatus).toBe('active');
  });

  it('nessuna sessione salvata → none, nessun errore', async () => {
    const { client } = makeMockClient();
    const r = await handleStreamixAuthCallback(client, 'https://app.example/');
    expect(r.sessionUser).toBeNull();
    expect(r.sessionStatus).toBe('none');
    expect(r.error).toBeUndefined();
  });

  it('token salvato + refresh rifiutato → expired', async () => {
    stubLocalStorage(['sb-pzfvqrydlfthquqqbbts-auth-token']);
    const { client } = makeMockClient(async () => ({
      data: { session: null },
      error: { message: 'Invalid Refresh Token: Refresh Token Not Found' },
    }));
    const r = await handleStreamixAuthCallback(client, 'https://app.example/');
    expect(r.sessionUser).toBeNull();
    expect(r.sessionStatus).toBe('expired');
  });

  it('token salvato + rete assente → offline', async () => {
    stubLocalStorage(['sb-pzfvqrydlfthquqqbbts-auth-token']);
    const { client } = makeMockClient(async () => {
      throw new TypeError('Failed to fetch');
    });
    const r = await handleStreamixAuthCallback(client, 'https://app.example/');
    expect(r.sessionUser).toBeNull();
    expect(r.sessionStatus).toBe('offline');
  });

  it('token salvato + sessione nulla senza errore → expired', async () => {
    stubLocalStorage(['sb-pzfvqrydlfthquqqbbts-auth-token']);
    const { client } = makeMockClient();
    const r = await handleStreamixAuthCallback(client, 'https://app.example/');
    expect(r.sessionUser).toBeNull();
    expect(r.sessionStatus).toBe('expired');
  });

  it('link scaduto → error in italiano + sessionStatus none (nessuna sessione salvata)', async () => {
    const { client } = makeMockClient();
    const r = await handleStreamixAuthCallback(
      client,
      'https://app.example/?error=access_denied&error_description=Email%20link%20is%20invalid%20or%20has%20expired',
    );
    expect(r.sessionUser).toBeNull();
    expect(r.error).toMatch(/scaduto/);
    expect(r.sessionStatus).toBe('none');
  });
});

describe('logout volontario vs SIGNED_OUT inatteso', () => {
  it('signOut riuscito → flag consumabile una volta sola', async () => {
    const { client } = makeMockClient();
    consumeVoluntaryStreamixSignOut();
    const result = await signOutStreamix(client);
    expect(result.ok).toBe(true);
    expect(consumeVoluntaryStreamixSignOut()).toBe(true);
    expect(consumeVoluntaryStreamixSignOut()).toBe(false);
  });

  it('signOut fallito → flag azzerato (nessun SIGNED_OUT arriverà)', async () => {
    const { client, auth } = makeMockClient();
    auth.signOut.mockResolvedValueOnce({ error: { message: 'Failed to fetch' } });
    consumeVoluntaryStreamixSignOut();
    const result = await signOutStreamix(client);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Connessione/);
    expect(consumeVoluntaryStreamixSignOut()).toBe(false);
  });
});

describe('messaggi di avviso (Blocco 9)', () => {
  it('messaggio sessione scaduta: italiano, senza codici, invita a rientrare', () => {
    expect(STREAMIX_SESSION_EXPIRED_MESSAGE).toMatch(/sessione.*scaduta/i);
    expect(STREAMIX_SESSION_EXPIRED_MESSAGE).toMatch(/Accedi di nuovo/);
    expect(STREAMIX_SESSION_EXPIRED_MESSAGE).not.toMatch(/\d{3}|AuthApiError|token/i);
  });

  it('messaggio offline: italiano, senza codici, dati locali non citati come persi', () => {
    expect(STREAMIX_SESSION_OFFLINE_MESSAGE).toMatch(/Connessione non disponibile/);
    expect(STREAMIX_SESSION_OFFLINE_MESSAGE).not.toMatch(/\d{3}|AuthApiError|Failed to fetch/i);
  });
});
