// Test registrazione Streamix + conferma email (Fase 4, Blocco 4).
// Solo logica e mock del client Supabase: nessun accesso reale,
// nessuna rete, nessuna sessione vera.
import { describe, expect, it, vi } from 'vitest';
import type { Session, SupabaseClient, User } from '@supabase/supabase-js';
import {
  MIN_SIGNUP_PASSWORD_LENGTH,
  ensureStreamixProfile,
  getStreamixSessionUser,
  handleStreamixAuthCallback,
  mapAuthError,
  parseAuthCallbackUrl,
  resendStreamixConfirmation,
  signUpStreamix,
  validateSignUpInput,
  type StreamixSessionUser,
} from './streamixAuth';

const VALID_INPUT = {
  email: 'utente@example.com',
  password: 'passwordrobusta1',
  confirmPassword: 'passwordrobusta1',
  displayName: 'Utente Prova',
};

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

/** Mock del client Supabase: ogni metodo è un vi.fn() sovrascrivibile. */
type MockAuthResult = {
  data: { user: User | null; session: Session | null };
  error: { message: string } | null;
};
type MockSessionResult = {
  data: { session: Session | null };
  error: { message: string } | null;
};

const makeSession = (user: User): Session =>
  ({
    access_token: 'tok-test',
    refresh_token: 'ref-test',
    expires_in: 3600,
    token_type: 'bearer',
    user,
  }) as Session;

const makeMockClient = () => {
  const upsert = vi.fn(
    async (): Promise<{ data: unknown; error: { message: string } | null }> => ({ data: null, error: null }),
  );
  const from = vi.fn(() => ({ upsert }));
  const auth = {
    signUp: vi.fn(
      async (): Promise<MockAuthResult> => ({ data: { user: makeUser(), session: null }, error: null }),
    ),
    resend: vi.fn(
      async (): Promise<{ data: unknown; error: { message: string } | null }> => ({ data: {}, error: null }),
    ),
    getSession: vi.fn(async (): Promise<MockSessionResult> => ({ data: { session: null }, error: null })),
    exchangeCodeForSession: vi.fn(
      async (): Promise<MockSessionResult> => ({ data: { session: makeSession(makeUser()) }, error: null }),
    ),
    setSession: vi.fn(
      async (): Promise<MockSessionResult> => ({ data: { session: makeSession(makeUser()) }, error: null }),
    ),
  };
  const client = { auth, from } as unknown as SupabaseClient;
  return { client, auth, from, upsert };
};

describe('validateSignUpInput', () => {
  it('input valido → valid', () => {
    expect(validateSignUpInput(VALID_INPUT).valid).toBe(true);
    expect(validateSignUpInput(VALID_INPUT).errors).toEqual({});
  });

  it('nome visualizzato facoltativo', () => {
    const { displayName, ...rest } = VALID_INPUT;
    expect(validateSignUpInput(rest).valid).toBe(true);
  });

  it('email con spazi viene trimmata e accettata', () => {
    expect(validateSignUpInput({ ...VALID_INPUT, email: '  utente@example.com  ' }).valid).toBe(true);
  });

  it('email vuota → errore email', () => {
    const r = validateSignUpInput({ ...VALID_INPUT, email: '' });
    expect(r.valid).toBe(false);
    expect(r.errors.email).toMatch(/email/i);
  });

  it('email malformata → errore email', () => {
    for (const bad of ['nonemail', 'a@b', 'a@b.', '@example.com', 'a b@example.com']) {
      expect(validateSignUpInput({ ...VALID_INPUT, email: bad }).errors.email).toBeTruthy();
    }
  });

  it(`password più corta di ${MIN_SIGNUP_PASSWORD_LENGTH} caratteri → errore password`, () => {
    const r = validateSignUpInput({ ...VALID_INPUT, password: 'corta1', confirmPassword: 'corta1' });
    expect(r.valid).toBe(false);
    expect(r.errors.password).toContain(String(MIN_SIGNUP_PASSWORD_LENGTH));
  });

  it('password vuota → errore password', () => {
    expect(validateSignUpInput({ ...VALID_INPUT, password: '', confirmPassword: '' }).errors.password).toBeTruthy();
  });

  it('conferma diversa dalla password → errore conferma', () => {
    const r = validateSignUpInput({ ...VALID_INPUT, confirmPassword: 'diversa123' });
    expect(r.valid).toBe(false);
    expect(r.errors.confirmPassword).toMatch(/non coincidono/);
  });

  it('conferma vuota → errore conferma', () => {
    expect(validateSignUpInput({ ...VALID_INPUT, confirmPassword: '' }).errors.confirmPassword).toBeTruthy();
  });

  it('nome oltre 60 caratteri → errore displayName', () => {
    const r = validateSignUpInput({ ...VALID_INPUT, displayName: 'x'.repeat(61) });
    expect(r.valid).toBe(false);
    expect(r.errors.displayName).toMatch(/60/);
  });
});

describe('mapAuthError', () => {
  it('email già registrata', () => {
    expect(mapAuthError({ message: 'User already registered' })).toMatch(/già un account/);
  });

  it('password debole', () => {
    expect(mapAuthError({ message: 'Password should be at least 6 characters' })).toMatch(/troppo debole/);
    expect(mapAuthError({ message: 'Password should be at least 6 characters' })).toContain(
      String(MIN_SIGNUP_PASSWORD_LENGTH),
    );
  });

  it('email non valida', () => {
    expect(mapAuthError({ message: 'Unable to validate email address: invalid format' })).toMatch(/non è valido/);
  });

  it('email non confermata', () => {
    expect(mapAuthError({ message: 'Email not confirmed' })).toMatch(/confermare la tua email/);
  });

  it('rate limit', () => {
    expect(mapAuthError({ message: 'Email rate limit exceeded' })).toMatch(/Troppi tentativi/);
  });

  it('codice scaduto', () => {
    expect(mapAuthError({ message: 'Token has expired or is invalid' })).toMatch(/scaduto/);
  });

  it('errore di rete (Error e stringa)', () => {
    expect(mapAuthError(new TypeError('Failed to fetch'))).toMatch(/Connessione/);
    expect(mapAuthError({ message: 'Network request failed' })).toMatch(/Connessione/);
  });

  it('errore sconosciuto → messaggio generico, mai il testo grezzo', () => {
    expect(mapAuthError({ message: 'Something odd happened 12345' })).toBe('Si è verificato un errore. Riprova.');
    expect(mapAuthError(null)).toBe('Si è verificato un errore. Riprova.');
    expect(mapAuthError(undefined)).toBe('Si è verificato un errore. Riprova.');
  });
});

describe('parseAuthCallbackUrl', () => {
  it('codice PKCE in query', () => {
    const r = parseAuthCallbackUrl('https://app.example/?code=abc123&other=1');
    expect(r.code).toBe('abc123');
    expect(r.error).toBeUndefined();
  });

  it('errore in query con descrizione', () => {
    const r = parseAuthCallbackUrl(
      'https://app.example/?error=access_denied&error_description=Link%20scaduto',
    );
    expect(r.error).toBe('access_denied');
    expect(r.errorDescription).toBe('Link scaduto');
  });

  it('token del flusso implicito nel fragment', () => {
    const r = parseAuthCallbackUrl('https://app.example/#access_token=tok123&refresh_token=ref456&type=signup');
    expect(r.accessToken).toBe('tok123');
    expect(r.refreshToken).toBe('ref456');
  });

  it('URL senza parametri → vuoto', () => {
    expect(parseAuthCallbackUrl('https://app.example/')).toEqual({});
    expect(parseAuthCallbackUrl('https://app.example/#/settings')).toEqual({});
  });

  it('URL malformato → vuoto, senza eccezioni', () => {
    expect(parseAuthCallbackUrl('non un url')).toEqual({});
    expect(parseAuthCallbackUrl('')).toEqual({});
  });
});

describe('signUpStreamix', () => {
  it('successo con conferma attiva → needsConfirmation, sessione nulla', async () => {
    const { client, auth } = makeMockClient();
    const r = await signUpStreamix(client, VALID_INPUT, 'https://app.example/');
    expect(r.ok).toBe(true);
    expect(r.needsConfirmation).toBe(true);
    expect(r.userId).toBe('user-id-1');
    expect(auth.signUp).toHaveBeenCalledWith({
      email: 'utente@example.com',
      password: 'passwordrobusta1',
      options: { data: { display_name: 'Utente Prova' }, emailRedirectTo: 'https://app.example/' },
    });
  });

  it('successo con sessione immediata (conferma disattivata) → needsConfirmation false', async () => {
    const { client, auth } = makeMockClient();
    const user = makeUser();
    auth.signUp.mockResolvedValueOnce({ data: { user, session: makeSession(user) }, error: null });
    const r = await signUpStreamix(client, VALID_INPUT);
    expect(r.ok).toBe(true);
    expect(r.needsConfirmation).toBe(false);
  });

  it('email già registrata (errore 422) → messaggio italiano', async () => {
    const { client, auth } = makeMockClient();
    auth.signUp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: 'User already registered' },
    });
    const r = await signUpStreamix(client, VALID_INPUT);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/già un account/);
  });

  it('email già registrata con identities vuota (enumerazione protetta) → già registrato', async () => {
    const { client, auth } = makeMockClient();
    auth.signUp.mockResolvedValueOnce({
      data: { user: { ...makeUser(), identities: [] }, session: null },
      error: null,
    });
    const r = await signUpStreamix(client, VALID_INPUT);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/già un account/);
  });

  it('password debole dal server → messaggio italiano', async () => {
    const { client, auth } = makeMockClient();
    auth.signUp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: 'Password should be at least 6 characters' },
    });
    const r = await signUpStreamix(client, VALID_INPUT);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/troppo debole/);
  });

  it('errore di rete (eccezione) → messaggio connessione', async () => {
    const { client, auth } = makeMockClient();
    auth.signUp.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const r = await signUpStreamix(client, VALID_INPUT);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Connessione/);
  });

  it('input non valido → niente chiamata a Supabase', async () => {
    const { client, auth } = makeMockClient();
    const r = await signUpStreamix(client, { ...VALID_INPUT, password: 'corta', confirmPassword: 'corta' });
    expect(r.ok).toBe(false);
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it('client null (guest) → errore non disponibile', async () => {
    const r = await signUpStreamix(null, VALID_INPUT);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/non disponibile/);
  });

  it('senza displayName non invia metadati', async () => {
    const { client, auth } = makeMockClient();
    const { displayName, ...rest } = VALID_INPUT;
    await signUpStreamix(client, rest);
    expect(auth.signUp).toHaveBeenCalledWith(
      expect.objectContaining({ options: expect.not.objectContaining({ data: expect.anything() }) }),
    );
  });
});

describe('resendStreamixConfirmation', () => {
  it('successo', async () => {
    const { client, auth } = makeMockClient();
    const r = await resendStreamixConfirmation(client, 'utente@example.com');
    expect(r.ok).toBe(true);
    expect(auth.resend).toHaveBeenCalledWith({ type: 'signup', email: 'utente@example.com' });
  });

  it('email non valida → errore senza chiamata', async () => {
    const { client, auth } = makeMockClient();
    const r = await resendStreamixConfirmation(client, 'nonemail');
    expect(r.ok).toBe(false);
    expect(auth.resend).not.toHaveBeenCalled();
  });

  it('rate limit → messaggio italiano', async () => {
    const { client, auth } = makeMockClient();
    auth.resend.mockResolvedValueOnce({ data: {}, error: { message: 'Email rate limit exceeded' } });
    const r = await resendStreamixConfirmation(client, 'utente@example.com');
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Troppi tentativi/);
  });

  it('client null → errore non disponibile', async () => {
    const r = await resendStreamixConfirmation(null, 'utente@example.com');
    expect(r.ok).toBe(false);
  });
});

describe('getStreamixSessionUser', () => {
  it('sessione attiva → utente con nome dai metadati', async () => {
    const { client, auth } = makeMockClient();
    auth.getSession.mockResolvedValueOnce({
      data: { session: makeSession(makeUser()) },
      error: null,
    });
    const u = await getStreamixSessionUser(client);
    expect(u).toEqual({ id: 'user-id-1', email: 'utente@example.com', displayName: 'Utente Prova' });
  });

  it('nessuna sessione → null', async () => {
    const { client } = makeMockClient();
    expect(await getStreamixSessionUser(client)).toBeNull();
  });

  it('errore di lettura → null (mai eccezioni)', async () => {
    const { client, auth } = makeMockClient();
    auth.getSession.mockResolvedValueOnce({ data: { session: null }, error: { message: 'boom' } });
    expect(await getStreamixSessionUser(client)).toBeNull();
  });
});

describe('ensureStreamixProfile', () => {
  const user: StreamixSessionUser = { id: 'user-id-1', email: 'utente@example.com', displayName: 'Utente Prova' };

  it('upsert con id, display_name e onConflict id', async () => {
    const { client, from, upsert } = makeMockClient();
    const r = await ensureStreamixProfile(client, user);
    expect(r.ok).toBe(true);
    expect(from).toHaveBeenCalledWith('profiles');
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'user-id-1', display_name: 'Utente Prova' }),
      { onConflict: 'id' },
    );
  });

  it('errore upsert → ok false con messaggio italiano', async () => {
    const { client, upsert } = makeMockClient();
    upsert.mockResolvedValueOnce({ data: null, error: { message: 'violates row-level security policy' } });
    const r = await ensureStreamixProfile(client, user);
    expect(r.ok).toBe(false);
    expect(r.error).toBeTruthy();
  });

  it('client null → ok false', async () => {
    expect((await ensureStreamixProfile(null, user)).ok).toBe(false);
  });
});

describe('handleStreamixAuthCallback', () => {
  it('sessione già attiva, nessun parametro → handled, niente scambio', async () => {
    const { client, auth } = makeMockClient();
    auth.getSession.mockResolvedValueOnce({
      data: { session: makeSession(makeUser()) },
      error: null,
    });
    const r = await handleStreamixAuthCallback(client, 'https://app.example/');
    expect(r.handled).toBe(true);
    expect(r.sessionUser?.id).toBe('user-id-1');
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it('sessione già attiva + code in URL → usa la sessione, niente scambio', async () => {
    const { client, auth } = makeMockClient();
    auth.getSession.mockResolvedValueOnce({
      data: { session: makeSession(makeUser()) },
      error: null,
    });
    const r = await handleStreamixAuthCallback(client, 'https://app.example/?code=abc');
    expect(r.handled).toBe(true);
    expect(r.sessionUser?.id).toBe('user-id-1');
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it('code in URL, nessuna sessione → scambia e restituisce la sessione', async () => {
    const { client, auth } = makeMockClient();
    auth.getSession
      .mockResolvedValueOnce({ data: { session: null }, error: null })
      .mockResolvedValueOnce({ data: { session: makeSession(makeUser()) }, error: null });
    const r = await handleStreamixAuthCallback(client, 'https://app.example/?code=abc123');
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('abc123');
    expect(r.handled).toBe(true);
    expect(r.sessionUser?.id).toBe('user-id-1');
  });

  it('scambio fallito ma sessione arrivata da sé (rilevamento parallelo) → ok', async () => {
    const { client, auth } = makeMockClient();
    auth.getSession
      .mockResolvedValueOnce({ data: { session: null }, error: null })
      .mockResolvedValueOnce({ data: { session: makeSession(makeUser()) }, error: null });
    auth.exchangeCodeForSession.mockResolvedValueOnce({
      data: { session: null },
      error: { message: 'code has already been used' },
    });
    const r = await handleStreamixAuthCallback(client, 'https://app.example/?code=abc123');
    expect(r.handled).toBe(true);
    expect(r.sessionUser?.id).toBe('user-id-1');
    expect(r.error).toBeUndefined();
  });

  it('scambio fallito e nessuna sessione → errore italiano', async () => {
    const { client, auth } = makeMockClient();
    auth.exchangeCodeForSession.mockResolvedValueOnce({
      data: { session: null },
      error: { message: 'Token has expired or is invalid' },
    });
    const r = await handleStreamixAuthCallback(client, 'https://app.example/?code=vecchio');
    expect(r.handled).toBe(true);
    expect(r.sessionUser).toBeNull();
    expect(r.error).toMatch(/scaduto/);
  });

  it('errore in URL → handled con messaggio italiano', async () => {
    const { client } = makeMockClient();
    const r = await handleStreamixAuthCallback(
      client,
      'https://app.example/?error=access_denied&error_description=Email%20link%20is%20invalid%20or%20has%20expired',
    );
    expect(r.handled).toBe(true);
    expect(r.sessionUser).toBeNull();
    expect(r.error).toMatch(/scaduto/);
  });

  it('token impliciti nel fragment → setSession e sessione', async () => {
    const { client, auth } = makeMockClient();
    auth.getSession
      .mockResolvedValueOnce({ data: { session: null }, error: null })
      .mockResolvedValueOnce({ data: { session: makeSession(makeUser()) }, error: null });
    const r = await handleStreamixAuthCallback(
      client,
      'https://app.example/#access_token=tok&refresh_token=ref&type=signup',
    );
    expect(auth.setSession).toHaveBeenCalledWith({ access_token: 'tok', refresh_token: 'ref' });
    expect(r.handled).toBe(true);
    expect(r.sessionUser?.id).toBe('user-id-1');
  });

  it('URL senza callback e senza sessione → handled false (guest)', async () => {
    const { client } = makeMockClient();
    const r = await handleStreamixAuthCallback(client, 'https://app.example/#/settings');
    expect(r.handled).toBe(false);
    expect(r.sessionUser).toBeNull();
  });

  it('client null → handled false', async () => {
    const r = await handleStreamixAuthCallback(null, 'https://app.example/?code=abc');
    expect(r.handled).toBe(false);
    expect(r.sessionUser).toBeNull();
  });
});
