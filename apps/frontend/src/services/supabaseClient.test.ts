// Client Supabase — guardia guest (Fase 4, Blocco 1).
// La creazione del client non deve mai fare rete né lanciare eccezioni:
// i test verificano che con configurazione assente/parziale/non valida
// il risultato sia sempre `null` e lo stato dica perché.
import { afterEach, describe, expect, it } from 'vitest';
import {
  createSupabaseClientFromConfig,
  getSupabaseClient,
  getSupabaseStatus,
  isSupabaseConfigured,
  resetSupabaseClientCache,
  resolveSupabaseConfig,
} from './supabaseClient';

const VALID_ENV = {
  EXPO_PUBLIC_SUPABASE_URL: 'https://abcdefghijkl.supabase.co',
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.fake-anon-key',
};

afterEach(() => {
  delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  delete process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  resetSupabaseClientCache();
});

describe('resolveSupabaseConfig', () => {
  it('config completa e valida → configured con reason ok', () => {
    const { config, reason } = resolveSupabaseConfig(VALID_ENV);
    expect(reason).toBe('ok');
    expect(config).toEqual({
      url: 'https://abcdefghijkl.supabase.co',
      anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.fake-anon-key',
    });
  });

  it('URL assente → missing-url', () => {
    const { config, reason } = resolveSupabaseConfig({ EXPO_PUBLIC_SUPABASE_ANON_KEY: 'k' });
    expect(config).toBeNull();
    expect(reason).toBe('missing-url');
  });

  it('chiave anon assente → missing-anon-key', () => {
    const { config, reason } = resolveSupabaseConfig({ EXPO_PUBLIC_SUPABASE_URL: 'https://x.supabase.co' });
    expect(config).toBeNull();
    expect(reason).toBe('missing-anon-key');
  });

  it('entrambe assenti → missing-url (l’URL è controllato per primo)', () => {
    const { config, reason } = resolveSupabaseConfig({});
    expect(config).toBeNull();
    expect(reason).toBe('missing-url');
  });

  it('valori con soli spazi contano come assenti', () => {
    expect(resolveSupabaseConfig({ EXPO_PUBLIC_SUPABASE_URL: '   ', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'k' }).reason).toBe('missing-url');
    expect(resolveSupabaseConfig({ EXPO_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', EXPO_PUBLIC_SUPABASE_ANON_KEY: '  ' }).reason).toBe('missing-anon-key');
  });

  it('URL non valido → invalid-url (testo libero, protocollo non http(s))', () => {
    expect(resolveSupabaseConfig({ ...VALID_ENV, EXPO_PUBLIC_SUPABASE_URL: 'notaurl' }).reason).toBe('invalid-url');
    expect(resolveSupabaseConfig({ ...VALID_ENV, EXPO_PUBLIC_SUPABASE_URL: 'ftp://x.supabase.co' }).reason).toBe('invalid-url');
    expect(resolveSupabaseConfig({ ...VALID_ENV, EXPO_PUBLIC_SUPABASE_URL: 'javascript:alert(1)' }).reason).toBe('invalid-url');
  });

  it('spazi intorno ai valori vengono rimossi', () => {
    const { config } = resolveSupabaseConfig({
      EXPO_PUBLIC_SUPABASE_URL: '  https://x.supabase.co  ',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: '  key123  ',
    });
    expect(config).toEqual({ url: 'https://x.supabase.co', anonKey: 'key123' });
  });
});

describe('createSupabaseClientFromConfig', () => {
  it('config null → null, senza eccezioni e senza rete', () => {
    expect(createSupabaseClientFromConfig(null)).toBeNull();
  });

  it('config valida → client con auth e query, senza chiamate di rete alla creazione', () => {
    const client = createSupabaseClientFromConfig({
      url: VALID_ENV.EXPO_PUBLIC_SUPABASE_URL,
      anonKey: VALID_ENV.EXPO_PUBLIC_SUPABASE_ANON_KEY,
    });
    expect(client).not.toBeNull();
    // La creazione è pigra: esistono solo le API, nessuna richiesta parte qui.
    expect(typeof client!.auth.getSession).toBe('function');
    expect(typeof client!.from).toBe('function');
  });
});

describe('singleton guest (senza configurazione)', () => {
  it('senza env: client null, isSupabaseConfigured false, reason missing-url', () => {
    expect(getSupabaseClient()).toBeNull();
    expect(isSupabaseConfigured()).toBe(false);
    expect(getSupabaseStatus()).toEqual({ configured: false, reason: 'missing-url' });
  });

  it('con solo URL: client null, reason missing-anon-key', () => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://x.supabase.co';
    expect(getSupabaseClient()).toBeNull();
    expect(getSupabaseStatus()).toEqual({ configured: false, reason: 'missing-anon-key' });
  });

  it('con config valida: singleton restituito e stessa istanza a ogni chiamata', () => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = VALID_ENV.EXPO_PUBLIC_SUPABASE_URL;
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = VALID_ENV.EXPO_PUBLIC_SUPABASE_ANON_KEY;
    expect(isSupabaseConfigured()).toBe(true);
    expect(getSupabaseStatus()).toEqual({ configured: true, reason: 'ok' });
    const first = getSupabaseClient();
    const second = getSupabaseClient();
    expect(first).not.toBeNull();
    expect(second).toBe(first);
  });

  it('cambio di configurazione → il singleton viene ricreato', () => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = VALID_ENV.EXPO_PUBLIC_SUPABASE_URL;
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = VALID_ENV.EXPO_PUBLIC_SUPABASE_ANON_KEY;
    const first = getSupabaseClient();
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://altra-progetto.supabase.co';
    const second = getSupabaseClient();
    expect(second).not.toBeNull();
    expect(second).not.toBe(first);
  });
});
