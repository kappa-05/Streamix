// Test login/logout Streamix + sessione persistente (Fase 4, Blocco 5).
// Solo logica e mock del client Supabase: nessun accesso reale,
// nessuna rete, nessuna sessione vera.
import { describe, expect, it, vi } from 'vitest';
import type { AuthChangeEvent, Session, SupabaseClient, User } from '@supabase/supabase-js';
import {
  mapAuthError,
  signInStreamix,
  signOutStreamix,
  subscribeStreamixAuthChanges,
  validateSignInInput,
  type StreamixSessionUser,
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

type AuthHandler = (event: AuthChangeEvent, session: Session | null) => void;

/** Mock del client Supabase: ogni metodo è un vi.fn() sovrascrivibile. */
const makeMockClient = () => {
  const signInWithPassword = vi.fn(
    async (): Promise<{ data: { user: User | null; session: Session | null }; error: { message: string } | null }> => ({
      data: { user: makeUser(), session: makeSession(makeUser()) },
      error: null,
    }),
  );
  const signOut = vi.fn(
    async (): Promise<{ error: { message: string } | null }> => ({ error: null }),
  );
  const unsubscribe = vi.fn();
  let capturedHandler: AuthHandler | null = null;
  const onAuthStateChange = vi.fn((handler: AuthHandler) => {
    capturedHandler = handler;
    return { data: { subscription: { unsubscribe } } };
  });
  const client = { auth: { signInWithPassword, signOut, onAuthStateChange } } as unknown as SupabaseClient;
  const emit = (event: AuthChangeEvent, session: Session | null) => {
    if (!capturedHandler) throw new Error('nessun listener registrato');
    (capturedHandler as AuthHandler)(event, session);
  };
  return { client, auth: { signInWithPassword, signOut, onAuthStateChange }, unsubscribe, emit };
};

describe('validateSignInInput', () => {
  it('accetta email e password non vuote', () => {
    const result = validateSignInInput({ email: 'utente@example.com', password: 'qualsiasi1' });
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual({});
  });

  it('segnala email vuota', () => {
    const result = validateSignInInput({ email: '', password: 'qualsiasi1' });
    expect(result.valid).toBe(false);
    expect(result.errors.email).toContain('indirizzo email');
  });

  it('segnala email malformata', () => {
    const result = validateSignInInput({ email: 'nonemail', password: 'qualsiasi1' });
    expect(result.valid).toBe(false);
    expect(result.errors.email).toContain('non è valido');
  });

  it('segnala password vuota', () => {
    const result = validateSignInInput({ email: 'utente@example.com', password: '' });
    expect(result.valid).toBe(false);
    expect(result.errors.password).toContain('password');
  });

  it('NON impone il minimo di 8 caratteri del Blocco 4 (vale solo per le nuove registrazioni)', () => {
    const result = validateSignInInput({ email: 'utente@example.com', password: 'corta' });
    expect(result.valid).toBe(true);
  });
});

describe('signInStreamix', () => {
  it('accede con credenziali giuste e restituisce l\u2019utente mappato', async () => {
    const { client, auth } = makeMockClient();
    const result = await signInStreamix(client, { email: ' utente@example.com ', password: 'passwordrobusta1' });
    expect(result.ok).toBe(true);
    expect(result.user).toEqual({ id: 'user-id-1', email: 'utente@example.com', displayName: 'Utente Prova' });
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: 'utente@example.com', password: 'passwordrobusta1' });
  });

  it('rifiuta senza client', async () => {
    const result = await signInStreamix(null, { email: 'utente@example.com', password: 'passwordrobusta1' });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('non disponibile');
  });

  it('blocca la validazione prima della rete', async () => {
    const { client, auth } = makeMockClient();
    const result = await signInStreamix(client, { email: 'nonemail', password: '' });
    expect(result.ok).toBe(false);
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it('segnala email non confermata con needsConfirmation', async () => {
    const { client, auth } = makeMockClient();
    auth.signInWithPassword.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: 'Email not confirmed' },
    });
    const result = await signInStreamix(client, { email: 'utente@example.com', password: 'passwordrobusta1' });
    expect(result.ok).toBe(false);
    expect(result.needsConfirmation).toBe(true);
    expect(result.error).toContain('confermare');
  });

  it('traduce credenziali errate in "Credenziali non valide."', async () => {
    const { client, auth } = makeMockClient();
    auth.signInWithPassword.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: 'Invalid login credentials' },
    });
    const result = await signInStreamix(client, { email: 'utente@example.com', password: 'sbagliata1' });
    expect(result.ok).toBe(false);
    expect(result.needsConfirmation).toBe(false);
    expect(result.error).toBe('Credenziali non valide.');
  });

  it('traduce il rate limit in italiano', async () => {
    const { client, auth } = makeMockClient();
    auth.signInWithPassword.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: 'Too many requests' },
    });
    const result = await signInStreamix(client, { email: 'utente@example.com', password: 'passwordrobusta1' });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('Troppi tentativi');
  });

  it('traduce un errore di rete', async () => {
    const { client, auth } = makeMockClient();
    auth.signInWithPassword.mockRejectedValueOnce(new Error('Failed to fetch'));
    const result = await signInStreamix(client, { email: 'utente@example.com', password: 'passwordrobusta1' });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('Connessione');
  });

  it('fallisce se Supabase non restituisce né utente né errore', async () => {
    const { client, auth } = makeMockClient();
    auth.signInWithPassword.mockResolvedValueOnce({ data: { user: null, session: null }, error: null });
    const result = await signInStreamix(client, { email: 'utente@example.com', password: 'passwordrobusta1' });
    expect(result.ok).toBe(false);
  });
});

describe('signOutStreamix', () => {
  it('chiude la sessione', async () => {
    const { client, auth } = makeMockClient();
    const result = await signOutStreamix(client);
    expect(result.ok).toBe(true);
    expect(auth.signOut).toHaveBeenCalledTimes(1);
  });

  it('tratta "session missing" come logout già avvenuto', async () => {
    const { client, auth } = makeMockClient();
    auth.signOut.mockResolvedValueOnce({ error: { message: 'Auth session missing!' } });
    const result = await signOutStreamix(client);
    expect(result.ok).toBe(true);
  });

  it('segnala un errore generico in italiano', async () => {
    const { client, auth } = makeMockClient();
    auth.signOut.mockResolvedValueOnce({ error: { message: 'Failed to fetch' } });
    const result = await signOutStreamix(client);
    expect(result.ok).toBe(false);
    expect(result.error).toContain('Connessione');
  });

  it('senza client non c\u2019è niente da chiudere', async () => {
    const result = await signOutStreamix(null);
    expect(result.ok).toBe(true);
  });
});

describe('subscribeStreamixAuthChanges', () => {
  it('notifica SIGNED_IN con l\u2019utente mappato', async () => {
    const { client, emit } = makeMockClient();
    const seen: Array<{ event: AuthChangeEvent; user: StreamixSessionUser | null }> = [];
    subscribeStreamixAuthChanges(client, (event, user) => seen.push({ event, user }));
    emit('SIGNED_IN', makeSession(makeUser()));
    expect(seen).toEqual([
      { event: 'SIGNED_IN', user: { id: 'user-id-1', email: 'utente@example.com', displayName: 'Utente Prova' } },
    ]);
  });

  it('notifica SIGNED_OUT con utente null', async () => {
    const { client, emit } = makeMockClient();
    const seen: Array<{ event: AuthChangeEvent; user: StreamixSessionUser | null }> = [];
    subscribeStreamixAuthChanges(client, (event, user) => seen.push({ event, user }));
    emit('SIGNED_IN', makeSession(makeUser()));
    emit('SIGNED_OUT', null);
    expect(seen[1]).toEqual({ event: 'SIGNED_OUT', user: null });
  });

  it('notifica TOKEN_REFRESHED con l\u2019utente', async () => {
    const { client, emit } = makeMockClient();
    const seen: Array<{ event: AuthChangeEvent; user: StreamixSessionUser | null }> = [];
    subscribeStreamixAuthChanges(client, (event, user) => seen.push({ event, user }));
    emit('TOKEN_REFRESHED', makeSession(makeUser()));
    expect(seen).toEqual([
      { event: 'TOKEN_REFRESHED', user: { id: 'user-id-1', email: 'utente@example.com', displayName: 'Utente Prova' } },
    ]);
  });

  it('la disiscrizione chiama unsubscribe del client', async () => {
    const { client, unsubscribe } = makeMockClient();
    const off = subscribeStreamixAuthChanges(client, () => {});
    off();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('senza client restituisce una disiscrizione vuota che non lancia', async () => {
    const off = subscribeStreamixAuthChanges(null, () => {
      throw new Error('non deve essere chiamato');
    });
    expect(() => off()).not.toThrow();
  });
});

describe('mapAuthError (casi del login)', () => {
  it('traduce "Invalid login credentials"', () => {
    expect(mapAuthError({ message: 'Invalid login credentials' })).toBe('Credenziali non valide.');
  });

  it('traduce "Email not confirmed"', () => {
    expect(mapAuthError({ message: 'Email not confirmed' })).toContain('confermare');
  });
});
