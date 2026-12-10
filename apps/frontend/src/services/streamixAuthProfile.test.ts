// Test profilo + eliminazione account (Fase 4, Blocco 7).
// Solo logica e mock del client Supabase: nessun accesso reale,
// nessuna rete, nessuna sessione vera.
import { describe, expect, it, vi } from 'vitest';
import type { Session, SupabaseClient, User } from '@supabase/supabase-js';
import {
  deleteStreamixAccount,
  updateStreamixProfile,
  validateDisplayName,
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

/** Mock del client Supabase: ogni metodo è un vi.fn() sovrascrivibile. */
const makeMockClient = (sessionUser: User | null = makeUser()) => {
  const upsert = vi.fn(
    async (): Promise<{ data: unknown; error: { message: string } | null }> => ({ data: null, error: null }),
  );
  const deleteEq = vi.fn(
    async (): Promise<{ data: unknown; error: { message: string } | null }> => ({ data: null, error: null }),
  );
  const deleteFn = vi.fn(() => ({ eq: deleteEq }));
  const from = vi.fn(() => ({ upsert, delete: deleteFn }));
  const auth = {
    updateUser: vi.fn(
      async (): Promise<{ data: { user: User | null }; error: { message: string } | null }> => ({
        data: { user: makeUser({ user_metadata: { display_name: 'Nuovo Nome' } }) },
        error: null,
      }),
    ),
    signOut: vi.fn(
      async (): Promise<{ error: { message: string } | null }> => ({ error: null }),
    ),
    getSession: vi.fn(
      async (): Promise<{ data: { session: Session | null }; error: { message: string } | null }> => ({
        data: { session: sessionUser ? makeSession(sessionUser) : null },
        error: null,
      }),
    ),
  };
  const client = { auth, from } as unknown as SupabaseClient;
  return { client, auth, from, upsert, deleteEq, deleteFn };
};

describe('validateDisplayName', () => {
  it('accetta un nome normale', () => {
    expect(validateDisplayName('Giuseppe').valid).toBe(true);
  });

  it('accetta il nome vuoto (facoltativo: la card mostra l’email)', () => {
    expect(validateDisplayName('').valid).toBe(true);
    expect(validateDisplayName('   ').valid).toBe(true);
  });

  it('accetta esattamente 60 caratteri', () => {
    expect(validateDisplayName('a'.repeat(60)).valid).toBe(true);
  });

  it('rifiuta più di 60 caratteri', () => {
    const r = validateDisplayName('a'.repeat(61));
    expect(r.valid).toBe(false);
    expect(r.error).toContain('60 caratteri');
  });

  it('ignora gli spazi ai bordi nel conteggio', () => {
    expect(validateDisplayName(`  ${'a'.repeat(59)}  `).valid).toBe(true);
  });
});

describe('updateStreamixProfile', () => {
  it('aggiorna metadati e riga profiles, restituisce l’utente aggiornato', async () => {
    const { client, auth, from, upsert } = makeMockClient();
    const r = await updateStreamixProfile(client, 'Nuovo Nome');
    expect(r.ok).toBe(true);
    expect(r.user?.displayName).toBe('Nuovo Nome');
    expect(auth.updateUser).toHaveBeenCalledWith({ data: { display_name: 'Nuovo Nome' } });
    expect(from).toHaveBeenCalledWith('profiles');
    expect(upsert).toHaveBeenCalledWith(
      { id: 'user-id-1', display_name: 'Nuovo Nome', updated_at: expect.any(String) },
      { onConflict: 'id' },
    );
  });

  it('taglia gli spazi e accetta il nome vuoto (display_name a null)', async () => {
    const { client, auth, upsert } = makeMockClient();
    const r = await updateStreamixProfile(client, '   ');
    expect(r.ok).toBe(true);
    expect(auth.updateUser).toHaveBeenCalledWith({ data: { display_name: null } });
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({ display_name: null }),
      { onConflict: 'id' },
    );
  });

  it('client null → ok false', async () => {
    const r = await updateStreamixProfile(null, 'Nome');
    expect(r.ok).toBe(false);
  });

  it('nome troppo lungo → errore, updateUser non chiamato', async () => {
    const { client, auth } = makeMockClient();
    const r = await updateStreamixProfile(client, 'a'.repeat(61));
    expect(r.ok).toBe(false);
    expect(r.error).toContain('60 caratteri');
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it('senza sessione → ok false, updateUser non chiamato', async () => {
    const { client, auth } = makeMockClient(null);
    const r = await updateStreamixProfile(client, 'Nome');
    expect(r.ok).toBe(false);
    expect(r.error).toContain('loggato');
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it('errore updateUser → ok false, upsert non chiamato', async () => {
    const { client, auth, upsert } = makeMockClient();
    auth.updateUser.mockResolvedValueOnce({ data: { user: null }, error: { message: 'network request failed' } });
    const r = await updateStreamixProfile(client, 'Nome');
    expect(r.ok).toBe(false);
    expect(r.error).toContain('Connessione');
    expect(upsert).not.toHaveBeenCalled();
  });

  it('errore upsert profiles → ok false ma user valorizzato (riallineamento al prossimo accesso)', async () => {
    const { client, upsert } = makeMockClient();
    upsert.mockResolvedValueOnce({ data: null, error: { message: 'violates row-level security policy' } });
    const r = await updateStreamixProfile(client, 'Nuovo Nome');
    expect(r.ok).toBe(false);
    expect(r.user?.displayName).toBe('Nuovo Nome');
    expect(r.error).toContain('prossimo accesso');
  });
});

describe('deleteStreamixAccount', () => {
  it('cancella favorites, watch_history e profiles in ordine, poi fa signOut', async () => {
    const { client, auth, from, deleteEq } = makeMockClient();
    const r = await deleteStreamixAccount(client);
    expect(r.ok).toBe(true);
    expect(r.deletedTables).toEqual(['favorites', 'watch_history', 'profiles']);
    expect(r.signedOut).toBe(true);
    expect(from).toHaveBeenNthCalledWith(1, 'favorites');
    expect(from).toHaveBeenNthCalledWith(2, 'watch_history');
    expect(from).toHaveBeenNthCalledWith(3, 'profiles');
    expect(deleteEq).toHaveBeenNthCalledWith(1, 'user_id', 'user-id-1');
    expect(deleteEq).toHaveBeenNthCalledWith(2, 'user_id', 'user-id-1');
    expect(deleteEq).toHaveBeenNthCalledWith(3, 'id', 'user-id-1');
    expect(auth.signOut).toHaveBeenCalledTimes(1);
  });

  it('fallimento su favorites → si ferma, nessun’altra cancellazione, nessun signOut', async () => {
    const { client, auth, deleteEq } = makeMockClient();
    deleteEq.mockResolvedValueOnce({ data: null, error: { message: 'permission denied' } });
    const r = await deleteStreamixAccount(client);
    expect(r.ok).toBe(false);
    expect(r.failedTable).toBe('favorites');
    expect(r.deletedTables).toEqual([]);
    expect(r.signedOut).toBe(false);
    expect(deleteEq).toHaveBeenCalledTimes(1);
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('fallimento su watch_history → favorites già eliminato, profiles non toccato, nessun signOut', async () => {
    const { client, auth, deleteEq } = makeMockClient();
    deleteEq
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'network request failed' } });
    const r = await deleteStreamixAccount(client);
    expect(r.ok).toBe(false);
    expect(r.failedTable).toBe('watch_history');
    expect(r.deletedTables).toEqual(['favorites']);
    expect(r.signedOut).toBe(false);
    expect(deleteEq).toHaveBeenCalledTimes(2);
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('fallimento su profiles → prime due tabelle eliminate, nessun signOut', async () => {
    const { client, auth, deleteEq } = makeMockClient();
    deleteEq
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'row-level security' } });
    const r = await deleteStreamixAccount(client);
    expect(r.ok).toBe(false);
    expect(r.failedTable).toBe('profiles');
    expect(r.deletedTables).toEqual(['favorites', 'watch_history']);
    expect(r.signedOut).toBe(false);
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('signOut fallito dopo le cancellazioni → ok false, dati eliminati, signedOut false', async () => {
    const { client, auth } = makeMockClient();
    // "session missing" verrebbe trattato come successo da signOutStreamix:
    // qui serve un errore vero.
    auth.signOut.mockResolvedValueOnce({ error: { message: 'network request failed' } });
    const r = await deleteStreamixAccount(client);
    expect(r.ok).toBe(false);
    expect(r.deletedTables).toEqual(['favorites', 'watch_history', 'profiles']);
    expect(r.signedOut).toBe(false);
    expect(r.error).toContain('disconnessione');
  });

  it('client null → ok false, nessuna cancellazione', async () => {
    const r = await deleteStreamixAccount(null);
    expect(r.ok).toBe(false);
    expect(r.deletedTables).toEqual([]);
  });

  it('senza sessione → ok false, nessuna cancellazione', async () => {
    const { client, auth, deleteEq } = makeMockClient(null);
    const r = await deleteStreamixAccount(client);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('loggato');
    expect(deleteEq).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });
});
