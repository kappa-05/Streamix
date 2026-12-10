// Test recupero password + cambio password (Fase 4, Blocco 6).
// Solo logica e mock del client Supabase: nessun accesso reale,
// nessuna rete, nessuna sessione vera.
import { describe, expect, it, vi } from 'vitest';
import type { Session, SupabaseClient, User } from '@supabase/supabase-js';
import {
  handleStreamixAuthCallback,
  isRecoveryAccessToken,
  parseAuthCallbackUrl,
  requestStreamixPasswordReset,
  setStreamixRecoveryPassword,
  updateStreamixPassword,
  validateNewPasswordInput,
  validatePasswordResetEmail,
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

const makeSession = (user: User, accessToken = 'tok-test'): Session =>
  ({
    access_token: accessToken,
    refresh_token: 'ref-test',
    expires_in: 3600,
    token_type: 'bearer',
    user,
  }) as Session;

/** JWT fittizio (firma non verificata: i test leggono solo il payload). */
const makeJwt = (payload: Record<string, unknown>): string => {
  const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
  return `${b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64(JSON.stringify(payload))}.firma`;
};
const RECOVERY_TOKEN = makeJwt({ sub: 'user-id-1', amr: [{ method: 'recovery', timestamp: 1700000000 }] });
const RECOVERY_TOKEN_STRING_AMR = makeJwt({ sub: 'user-id-1', amr: ['recovery'] });
const PASSWORD_TOKEN = makeJwt({ sub: 'user-id-1', amr: [{ method: 'password', timestamp: 1700000000 }] });

/** Mock del client Supabase: ogni metodo è un vi.fn() sovrascrivibile. */
const makeMockClient = () => {
  const auth = {
    resetPasswordForEmail: vi.fn(
      async (): Promise<{ data: unknown; error: { message: string } | null }> => ({ data: {}, error: null }),
    ),
    signInWithPassword: vi.fn(
      async (): Promise<{ data: { user: User | null; session: Session | null }; error: { message: string } | null }> => ({
        data: { user: makeUser(), session: makeSession(makeUser()) },
        error: null,
      }),
    ),
    updateUser: vi.fn(
      async (): Promise<{ data: { user: User | null }; error: { message: string } | null }> => ({
        data: { user: makeUser() },
        error: null,
      }),
    ),
    getSession: vi.fn(
      async (): Promise<{ data: { session: Session | null }; error: { message: string } | null }> => ({
        data: { session: null },
        error: null,
      }),
    ),
    exchangeCodeForSession: vi.fn(
      async (): Promise<{ data: { session: Session | null }; error: { message: string } | null }> => ({
        data: { session: makeSession(makeUser()) },
        error: null,
      }),
    ),
    setSession: vi.fn(
      async (): Promise<{ data: { session: Session | null }; error: { message: string } | null }> => ({
        data: { session: makeSession(makeUser()) },
        error: null,
      }),
    ),
  };
  const client = { auth } as unknown as SupabaseClient;
  return { client, auth };
};

describe('validatePasswordResetEmail', () => {
  it('accetta un email valida', () => {
    expect(validatePasswordResetEmail('utente@example.com').valid).toBe(true);
  });

  it('segnala email vuota', () => {
    const r = validatePasswordResetEmail('');
    expect(r.valid).toBe(false);
    expect(r.error).toContain("indirizzo email");
  });

  it('segnala email malformata', () => {
    const r = validatePasswordResetEmail('nonemail');
    expect(r.valid).toBe(false);
    expect(r.error).toContain('non è valido');
  });

  it('ignora gli spazi intorno', () => {
    expect(validatePasswordResetEmail('  utente@example.com  ').valid).toBe(true);
  });
});

describe('validateNewPasswordInput', () => {
  it('accetta password di 8 caratteri con conferma uguale', () => {
    const r = validateNewPasswordInput({ password: 'nuova123', confirmPassword: 'nuova123' });
    expect(r.valid).toBe(true);
    expect(r.errors).toEqual({});
  });

  it('segnala password vuota', () => {
    const r = validateNewPasswordInput({ password: '', confirmPassword: '' });
    expect(r.valid).toBe(false);
    expect(r.errors.password).toContain('nuova password');
  });

  it('rifiuta password più corta di 8 caratteri', () => {
    const r = validateNewPasswordInput({ password: 'corta1', confirmPassword: 'corta1' });
    expect(r.valid).toBe(false);
    expect(r.errors.password).toContain('8 caratteri');
  });

  it('segnala conferma vuota', () => {
    const r = validateNewPasswordInput({ password: 'nuova123', confirmPassword: '' });
    expect(r.valid).toBe(false);
    expect(r.errors.confirmPassword).toContain('Ripeti');
  });

  it('segnala conferma diversa', () => {
    const r = validateNewPasswordInput({ password: 'nuova123', confirmPassword: 'diversa1' });
    expect(r.valid).toBe(false);
    expect(r.errors.confirmPassword).toContain('non coincidono');
  });
});

describe('requestStreamixPasswordReset', () => {
  it('richiede il reset con email e redirectTo', async () => {
    const { client, auth } = makeMockClient();
    const r = await requestStreamixPasswordReset(client, ' utente@example.com ', 'https://app.example/');
    expect(r.ok).toBe(true);
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('utente@example.com', {
      redirectTo: 'https://app.example/',
    });
  });

  it('funziona anche senza redirectTo', async () => {
    const { client, auth } = makeMockClient();
    const r = await requestStreamixPasswordReset(client, 'utente@example.com');
    expect(r.ok).toBe(true);
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('utente@example.com', {});
  });

  it('rifiuta senza client', async () => {
    const r = await requestStreamixPasswordReset(null, 'utente@example.com');
    expect(r.ok).toBe(false);
    expect(r.error).toContain('non disponibile');
  });

  it('blocca la validazione prima della rete', async () => {
    const { client, auth } = makeMockClient();
    const r = await requestStreamixPasswordReset(client, 'nonemail');
    expect(r.ok).toBe(false);
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it('restituisce ok anche se l’email non esiste (anti-enumerazione: la UI mostra il messaggio generico)', async () => {
    // Supabase risponde successo per email sconosciute e non invia
    // nulla: la funzione non può (e non deve) distinguere i casi.
    const { client } = makeMockClient();
    const r = await requestStreamixPasswordReset(client, 'sconosciuta@example.com');
    expect(r.ok).toBe(true);
    expect(r.error).toBeUndefined();
  });

  it('mappa il 429 in "Troppi tentativi"', async () => {
    const { client, auth } = makeMockClient();
    auth.resetPasswordForEmail.mockResolvedValueOnce({
      data: {},
      error: { message: 'email rate limit exceeded' },
    });
    const r = await requestStreamixPasswordReset(client, 'utente@example.com');
    expect(r.ok).toBe(false);
    expect(r.error).toContain('Troppi tentativi');
  });

  it('mappa l’errore di rete', async () => {
    const { client, auth } = makeMockClient();
    auth.resetPasswordForEmail.mockRejectedValueOnce(new Error('Failed to fetch'));
    const r = await requestStreamixPasswordReset(client, 'utente@example.com');
    expect(r.ok).toBe(false);
    expect(r.error).toContain('Connessione');
  });
});

describe('updateStreamixPassword', () => {
  it('cambia la password dopo aver verificato la password attuale', async () => {
    const { client, auth } = makeMockClient();
    auth.getSession.mockResolvedValueOnce({
      data: { session: makeSession(makeUser()) },
      error: null,
    });
    const r = await updateStreamixPassword(client, {
      currentPassword: 'vecchia123',
      newPassword: 'nuova1234',
      confirmPassword: 'nuova1234',
    });
    expect(r.ok).toBe(true);
    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'utente@example.com',
      password: 'vecchia123',
    });
    expect(auth.updateUser).toHaveBeenCalledWith({ password: 'nuova1234' });
  });

  it('rifiuta senza client', async () => {
    const r = await updateStreamixPassword(null, {
      currentPassword: 'vecchia123',
      newPassword: 'nuova1234',
      confirmPassword: 'nuova1234',
    });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('non disponibile');
  });

  it('blocca la validazione prima della rete (nuova password corta)', async () => {
    const { client, auth } = makeMockClient();
    const r = await updateStreamixPassword(client, {
      currentPassword: 'vecchia123',
      newPassword: 'corta',
      confirmPassword: 'corta',
    });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('8 caratteri');
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it('blocca la validazione prima della rete (conferma diversa)', async () => {
    const { client, auth } = makeMockClient();
    const r = await updateStreamixPassword(client, {
      currentPassword: 'vecchia123',
      newPassword: 'nuova1234',
      confirmPassword: 'diversa12',
    });
    expect(r.ok).toBe(false);
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it('richiede la password attuale', async () => {
    const { client, auth } = makeMockClient();
    const r = await updateStreamixPassword(client, {
      currentPassword: '',
      newPassword: 'nuova1234',
      confirmPassword: 'nuova1234',
    });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('password attuale');
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it('segnala password attuale sbagliata SENZA chiamare updateUser', async () => {
    const { client, auth } = makeMockClient();
    auth.getSession.mockResolvedValueOnce({
      data: { session: makeSession(makeUser()) },
      error: null,
    });
    auth.signInWithPassword.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: 'Invalid login credentials' },
    });
    const r = await updateStreamixPassword(client, {
      currentPassword: 'sbagliata',
      newPassword: 'nuova1234',
      confirmPassword: 'nuova1234',
    });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('password attuale non è corretta');
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it('richiede una sessione attiva', async () => {
    const { client, auth } = makeMockClient();
    auth.getSession.mockResolvedValueOnce({ data: { session: null }, error: null });
    const r = await updateStreamixPassword(client, {
      currentPassword: 'vecchia123',
      newPassword: 'nuova1234',
      confirmPassword: 'nuova1234',
    });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('loggato');
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it('propaga l’errore di updateUser', async () => {
    const { client, auth } = makeMockClient();
    auth.getSession.mockResolvedValueOnce({
      data: { session: makeSession(makeUser()) },
      error: null,
    });
    auth.updateUser.mockResolvedValueOnce({
      data: { user: null },
      error: { message: 'Password should be at least 6 characters' },
    });
    const r = await updateStreamixPassword(client, {
      currentPassword: 'vecchia123',
      newPassword: 'nuova1234',
      confirmPassword: 'nuova1234',
    });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('troppo debole');
  });
});

describe('setStreamixRecoveryPassword', () => {
  it('imposta la password dalla sessione di recovery senza password attuale', async () => {
    const { client, auth } = makeMockClient();
    auth.getSession.mockResolvedValueOnce({
      data: { session: makeSession(makeUser()) },
      error: null,
    });
    const r = await setStreamixRecoveryPassword(client, {
      password: 'nuova1234',
      confirmPassword: 'nuova1234',
    });
    expect(r.ok).toBe(true);
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
    expect(auth.updateUser).toHaveBeenCalledWith({ password: 'nuova1234' });
  });

  it('rifiuta senza client', async () => {
    const r = await setStreamixRecoveryPassword(null, {
      password: 'nuova1234',
      confirmPassword: 'nuova1234',
    });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('non disponibile');
  });

  it('blocca la validazione prima della rete', async () => {
    const { client, auth } = makeMockClient();
    const r = await setStreamixRecoveryPassword(client, { password: 'corta', confirmPassword: 'corta' });
    expect(r.ok).toBe(false);
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it('senza sessione segnala link scaduto', async () => {
    const { client, auth } = makeMockClient();
    auth.getSession.mockResolvedValueOnce({ data: { session: null }, error: null });
    const r = await setStreamixRecoveryPassword(client, {
      password: 'nuova1234',
      confirmPassword: 'nuova1234',
    });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('scaduto');
    expect(auth.updateUser).not.toHaveBeenCalled();
  });
});

describe('parseAuthCallbackUrl — recovery', () => {
  it('legge type=recovery dal fragment (flusso implicito)', () => {
    const r = parseAuthCallbackUrl('https://app.example/#access_token=tok&refresh_token=ref&type=recovery');
    expect(r.type).toBe('recovery');
    expect(r.accessToken).toBe('tok');
    expect(r.refreshToken).toBe('ref');
  });

  it('legge type dalla query', () => {
    const r = parseAuthCallbackUrl('https://app.example/?type=recovery&code=abc123');
    expect(r.type).toBe('recovery');
    expect(r.code).toBe('abc123');
  });

  it('il flusso PKCE non ha type (solo code)', () => {
    const r = parseAuthCallbackUrl('https://app.example/?code=abc123');
    expect(r.type).toBeUndefined();
    expect(r.code).toBe('abc123');
  });

  it('legge type=signup come prima', () => {
    const r = parseAuthCallbackUrl('https://app.example/#access_token=tok&refresh_token=ref&type=signup');
    expect(r.type).toBe('signup');
  });
});

describe('isRecoveryAccessToken', () => {
  it('true con amr [{ method: "recovery" }] nel JWT', () => {
    expect(isRecoveryAccessToken(RECOVERY_TOKEN)).toBe(true);
  });

  it('true con amr stringa ["recovery"] (formato RFC-8176)', () => {
    expect(isRecoveryAccessToken(RECOVERY_TOKEN_STRING_AMR)).toBe(true);
  });

  it('false con amr method password', () => {
    expect(isRecoveryAccessToken(PASSWORD_TOKEN)).toBe(false);
  });

  it('false senza claim amr', () => {
    expect(isRecoveryAccessToken(makeJwt({ sub: 'user-id-1' }))).toBe(false);
  });

  it('false con token nullo, vuoto o malformato', () => {
    expect(isRecoveryAccessToken(null)).toBe(false);
    expect(isRecoveryAccessToken(undefined)).toBe(false);
    expect(isRecoveryAccessToken('')).toBe(false);
    expect(isRecoveryAccessToken('non-un-jwt')).toBe(false);
    expect(isRecoveryAccessToken('a.b.c')).toBe(false);
  });

  it('insensibile alle maiuscole nel method', () => {
    expect(isRecoveryAccessToken(makeJwt({ amr: [{ method: 'Recovery' }] }))).toBe(true);
  });
});

describe('handleStreamixAuthCallback — recovery', () => {
  it('sessione già attiva + #type=recovery → isRecovery true, niente scambio', async () => {
    const { client, auth } = makeMockClient();
    auth.getSession.mockResolvedValueOnce({
      data: { session: makeSession(makeUser()) },
      error: null,
    });
    const r = await handleStreamixAuthCallback(client, 'https://app.example/#type=recovery');
    expect(r.handled).toBe(true);
    expect(r.isRecovery).toBe(true);
    expect(r.sessionUser?.id).toBe('user-id-1');
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it('sessione persistente senza parametri, anche con token recovery → NON riapre la schermata', async () => {
    const { client, auth } = makeMockClient();
    auth.getSession.mockResolvedValueOnce({
      data: { session: makeSession(makeUser(), RECOVERY_TOKEN) },
      error: null,
    });
    const r = await handleStreamixAuthCallback(client, 'https://app.example/');
    expect(r.handled).toBe(true);
    expect(r.isRecovery).toBeUndefined();
    expect(r.sessionUser?.id).toBe('user-id-1');
  });

  it('code PKCE + sessione scambiata con token recovery → isRecovery true', async () => {
    const { client, auth } = makeMockClient();
    auth.getSession
      .mockResolvedValueOnce({ data: { session: null }, error: null })
      .mockResolvedValueOnce({ data: { session: makeSession(makeUser(), RECOVERY_TOKEN) }, error: null });
    const r = await handleStreamixAuthCallback(client, 'https://app.example/?code=abc123');
    expect(r.handled).toBe(true);
    expect(r.isRecovery).toBe(true);
    expect(r.sessionUser?.id).toBe('user-id-1');
  });

  it('code PKCE + sessione normale → isRecovery assente', async () => {
    const { client, auth } = makeMockClient();
    auth.getSession
      .mockResolvedValueOnce({ data: { session: null }, error: null })
      .mockResolvedValueOnce({ data: { session: makeSession(makeUser()) }, error: null });
    const r = await handleStreamixAuthCallback(client, 'https://app.example/?code=abc123');
    expect(r.handled).toBe(true);
    expect(r.isRecovery).toBeUndefined();
    expect(r.sessionUser?.id).toBe('user-id-1');
  });

  it('token impliciti con type=recovery → setSession e isRecovery true', async () => {
    const { client, auth } = makeMockClient();
    auth.getSession
      .mockResolvedValueOnce({ data: { session: null }, error: null })
      .mockResolvedValueOnce({ data: { session: makeSession(makeUser()) }, error: null });
    const r = await handleStreamixAuthCallback(
      client,
      'https://app.example/#access_token=tok&refresh_token=ref&type=recovery',
    );
    expect(auth.setSession).toHaveBeenCalledWith({ access_token: 'tok', refresh_token: 'ref' });
    expect(r.handled).toBe(true);
    expect(r.isRecovery).toBe(true);
    expect(r.sessionUser?.id).toBe('user-id-1');
  });

  it('token impliciti con type=signup → isRecovery assente', async () => {
    const { client, auth } = makeMockClient();
    auth.getSession
      .mockResolvedValueOnce({ data: { session: null }, error: null })
      .mockResolvedValueOnce({ data: { session: makeSession(makeUser()) }, error: null });
    const r = await handleStreamixAuthCallback(
      client,
      'https://app.example/#access_token=tok&refresh_token=ref&type=signup',
    );
    expect(r.handled).toBe(true);
    expect(r.isRecovery).toBeUndefined();
  });

  it('errore in URL con type=recovery → messaggio di link di recupero scaduto', async () => {
    const { client } = makeMockClient();
    const r = await handleStreamixAuthCallback(
      client,
      'https://app.example/?error=access_denied&error_description=Email%20link%20is%20invalid%20or%20has%20expired&type=recovery',
    );
    expect(r.handled).toBe(true);
    expect(r.sessionUser).toBeNull();
    expect(r.error).toMatch(/reimpostare la password/);
  });
});
