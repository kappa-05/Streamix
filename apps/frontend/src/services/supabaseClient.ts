// Client Supabase — account Streamix opzionale (Fase 4, Blocco 1).
//
// L'account Streamix è OPZIONALE: il player IPTV deve restare utilizzabile
// anche senza di esso, e senza progetto Supabase configurato l'app resta
// IDENTICA a oggi (modalità guest). Per questo la creazione del client è
// protetta da una guardia: se `EXPO_PUBLIC_SUPABASE_URL` o
// `EXPO_PUBLIC_SUPABASE_ANON_KEY` mancano (o l'URL non è valido), NON viene
// creato alcun client, NON parte alcuna chiamata di rete e NON viene
// mostrato alcun errore o banner. La guardia è l'unico punto che decide
// se la Fase 4 è attiva: tutto il codice auth/sync dei blocchi successivi
// deve passare da `getSupabaseClient()` e trattare `null` come "guest".
//
// Sicurezza: qui entra SOLO la chiave pubblica `anon` (destinata al
// client, protetta poi dalle policy RLS lato server). La chiave
// `service_role` NON deve MAI comparire nel frontend, in nessuna
// variabile `EXPO_PUBLIC_*` (vedi anche `.env.example`).
// Non dipende da React o dal DOM: la configurazione è letta da
// `process.env` (su Web Expo le `EXPO_PUBLIC_*` sono incorporate al
// build) e la logica pura è testabile senza client reale.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

/** Perché la configurazione è assente o inutilizzabile. */
export type SupabaseStatusReason =
  | 'ok'
  | 'missing-url'
  | 'missing-anon-key'
  | 'invalid-url';

export interface SupabaseStatus {
  /** true solo quando URL e chiave anon sono presenti e l'URL è valido. */
  configured: boolean;
  reason: SupabaseStatusReason;
}

/**
 * Risolve la configurazione da un oggetto env (funzione pura, testabile).
 * L'URL deve essere un URL http(s) valido; la chiave anon una stringa
 * non vuota. Valori con soli spazi contano come assenti. L'ordine dei
 * controlli è: URL mancante, chiave mancante, URL non valido.
 */
export const resolveSupabaseConfig = (
  env: Record<string, string | undefined>,
): { config: SupabaseConfig | null; reason: SupabaseStatusReason } => {
  const url = env.EXPO_PUBLIC_SUPABASE_URL?.trim() ?? '';
  if (!url) return { config: null, reason: 'missing-url' };

  const anonKey = env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? '';
  if (!anonKey) return { config: null, reason: 'missing-anon-key' };

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { config: null, reason: 'invalid-url' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { config: null, reason: 'invalid-url' };
  }

  return { config: { url, anonKey }, reason: 'ok' };
};

/**
 * Crea un client Supabase da una configurazione già risolta. Restituisce
 * `null` (senza lanciare eccezioni e senza rete) quando la configurazione
 * è assente. La creazione del client è sincrona e pigra: non parte
 * alcuna chiamata di rete finché non si invoca un'operazione (auth,
 * query). Qualsiasi errore imprevisto di `createClient` viene
 * intercettato e trattato come "non configurato": l'app non deve mai
 * rompersi per colpa della configurazione Supabase.
 */
export const createSupabaseClientFromConfig = (
  config: SupabaseConfig | null,
): SupabaseClient | null => {
  if (!config) return null;
  try {
    return createClient(config.url, config.anonKey);
  } catch {
    return null;
  }
};

// Istanza condivisa (lazy): l'app usa sempre lo stesso client per non
// duplicare sessioni e listener auth. La cache è chiaveata sulla
// configurazione effettiva, così un cambio di env ricrea il client.
let cachedClient: SupabaseClient | null = null;
let cachedConfigKey: string | null = null;

/** Solo per i test: azzera la cache del singleton. */
export const resetSupabaseClientCache = (): void => {
  cachedClient = null;
  cachedConfigKey = null;
};

/**
 * Legge la configurazione dall'ambiente corrente. ATTENZIONE: le due
 * variabili vanno lette con accesso DIRETTO a `process.env` (mai
 * passando `process.env` come argomento a un'altra funzione): il
 * bundler Expo incorpora le `EXPO_PUBLIC_*` SOLO sugli accessi diretti
 * `process.env.EXPO_PUBLIC_*` in fase di build; un accesso indiretto
 * (es. `resolveSupabaseConfig(process.env)`) resta una lettura a
 * runtime e sul Web restituisce sempre "mancante", lasciando l'app in
 * guest anche con il progetto configurato (bug trovato nella verifica
 * live del Blocco 4: la sezione Account Streamix non compariva).
 * `resolveSupabaseConfig` resta pura e testabile; questa è l'unica
 * funzione che tocca `process.env`.
 */
const readEnvConfig = (): { config: SupabaseConfig | null; reason: SupabaseStatusReason } =>
  resolveSupabaseConfig({
    EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  });

/** Stato della configurazione letto dall'env corrente. */
export const getSupabaseStatus = (): SupabaseStatus => {
  const { config, reason } = readEnvConfig();
  return { configured: config !== null, reason };
};

/** true quando il progetto Supabase è configurato e utilizzabile. */
export const isSupabaseConfigured = (): boolean => getSupabaseStatus().configured;

/**
 * Il client Supabase condiviso, oppure `null` in modalità guest (nessuna
 * configurazione valida). Chi chiama DEVE gestire `null` come "account
 * Streamix non disponibile, si continua come ospite": mai un crash, mai
 * un errore visibile all'utente per questo motivo.
 */
export const getSupabaseClient = (): SupabaseClient | null => {
  const { config } = readEnvConfig();
  const configKey = config ? `${config.url}\n${config.anonKey}` : null;
  if (configKey !== cachedConfigKey) {
    cachedConfigKey = configKey;
    cachedClient = createSupabaseClientFromConfig(config);
  }
  return cachedClient;
};
