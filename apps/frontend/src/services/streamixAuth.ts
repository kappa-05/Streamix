// Registrazione Streamix + conferma email (Fase 4, Blocco 4),
// login/logout + sessione persistente (Fase 4, Blocco 5).
//
// L'account Streamix è OPZIONALE e SEPARATO dal login IPTV (che resta
// in `LoginModal.tsx` con il suo boot gate): senza account Streamix
// l'app funziona identica a oggi (guest). Questo servizio sta sopra
// `supabaseClient` (Blocco 1) e NON crea mai client da sé: chi chiama
// passa il client e gestisce `null` come "account non disponibile".
//
// Flusso (conferma email ATTIVA nel progetto, default Supabase):
//   1. `signUpStreamix` crea l'utente e Supabase invia l'email di
//      conferma; l'utente NON è loggato finché non conferma
//      (sessione nulla, `needsConfirmation: true`).
//   2. L'utente clicca il link nella mail: Supabase reindirizza
//      all'origine dell'app con `?code=...` (flusso PKCE, default di
//      supabase-js). `handleStreamixAuthCallback` scambia il codice con
//      la sessione (o trova la sessione già rilevata dal client) e
//      ripulisce l'URL.
//   3. Alla prima sessione, `ensureStreamixProfile` crea/aggiorna la
//      riga in `profiles` (id = auth.uid(), RLS owner-only, Blocco 3).
//      Il nome visualizzato viaggia nei metadati utente (`user_metadata`)
//      alla registrazione, così sopravvive alla conferma email.
//   4. (Blocco 5) `signInStreamix` accede con email + password
//      (password grant); `signOutStreamix` chiude solo la sessione
//      Streamix; `subscribeStreamixAuthChanges` notifica login, logout
//      e refresh del token così che l'app aggiorni `streamixUser`
//      ovunque senza ricaricare.
//
// Persistenza della sessione (supabase-js, default sul Web):
// `persistSession: true` salva la sessione in `localStorage`, chiave
// `sb-<project-ref>-auth-token` (access_token + refresh_token + user);
// `autoRefreshToken: true` rinnova l'access token (durata 3600 s)
// prima della scadenza usando il refresh token, senza intervento
// dell'utente; finché il refresh token è valido la sessione sopravvive
// a ricarica e riavvio del browser. Il refresh token è a lunga durata
// (configurabile nel progetto). `detectSessionInUrl: true` rileva la
// sessione dal callback di conferma. Niente di tutto questo tocca i
// dati IPTV locali (account, preferiti, cronologia): il logout Streamix
// cancella solo la sessione Streamix.
// La password resta solo in Supabase Auth: MAI in tabelle, MAI in sync,
// MAI nei log. La chiave `service_role` non serve e non compare qui.
//
// Regole di validazione (scelte del Blocco 4, documentate):
// - email in formato valido;
// - password di almeno 8 caratteri (più dei 6 minimi di Supabase);
// - conferma password uguale alla password;
// - nome visualizzato facoltativo, max 60 caratteri.
// Le funzioni pure (validazione, mappatura errori, parsing del
// callback) sono testabili in Vitest senza client reale; le funzioni
// che chiamano Supabase accettano il client come parametro e nei test
// ricevono un mock (nessun accesso reale nei test unit).

import type { AuthChangeEvent, Session, SupabaseClient, User } from '@supabase/supabase-js';
import { getSupabaseClient } from './supabaseClient';

/** Lunghezza minima della password scelta per Streamix. */
export const MIN_SIGNUP_PASSWORD_LENGTH = 8;

/** Lunghezza massima del nome visualizzato. */
export const MAX_DISPLAY_NAME_LENGTH = 60;

export interface SignUpInput {
  email: string;
  password: string;
  confirmPassword: string;
  /** Nome visualizzato, facoltativo. */
  displayName?: string;
}

export interface SignUpFieldErrors {
  email?: string;
  password?: string;
  confirmPassword?: string;
  displayName?: string;
}

export interface SignUpValidation {
  valid: boolean;
  errors: SignUpFieldErrors;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Valida i campi di registrazione lato client (funzione pura). Non
 * tocca la rete: gli errori di Supabase (es. email già registrata)
 * arrivano dopo, da `signUpStreamix`, e sono mappati da
 * `mapAuthError`.
 */
export const validateSignUpInput = (input: SignUpInput): SignUpValidation => {
  const errors: SignUpFieldErrors = {};
  const email = (input.email || '').trim();
  const password = input.password || '';
  const confirmPassword = input.confirmPassword || '';
  const displayName = (input.displayName || '').trim();

  if (!email) {
    errors.email = "Inserisci l'indirizzo email.";
  } else if (!EMAIL_RE.test(email)) {
    errors.email = "L'indirizzo email non è valido.";
  }
  if (!password) {
    errors.password = 'Inserisci la password.';
  } else if (password.length < MIN_SIGNUP_PASSWORD_LENGTH) {
    errors.password = `La password deve avere almeno ${MIN_SIGNUP_PASSWORD_LENGTH} caratteri.`;
  }
  if (!confirmPassword) {
    errors.confirmPassword = 'Ripeti la password.';
  } else if (password && confirmPassword !== password) {
    errors.confirmPassword = 'Le due password non coincidono.';
  }
  if (displayName.length > MAX_DISPLAY_NAME_LENGTH) {
    errors.displayName = `Il nome può avere al massimo ${MAX_DISPLAY_NAME_LENGTH} caratteri.`;
  }

  return { valid: Object.keys(errors).length === 0, errors };
};

/**
 * Traduce un errore di Supabase Auth (o di rete) in un messaggio
 * italiano chiaro per l'utente (funzione pura). Il messaggio originale
 * non viene mostrato: resta disponibile in console per il debug solo
 * dove chi chiama lo registra.
 */
export const mapAuthError = (error: unknown): string => {
  const raw = (
    (typeof error === 'object' && error !== null && 'message' in error
      ? String((error as { message: unknown }).message)
      : '') || (error instanceof Error ? error.message : '') || String(error || '')
  ).toLowerCase();

  if (!raw) return 'Si è verificato un errore. Riprova.';
  if (raw.includes('user already registered') || raw.includes('already registered') || raw.includes('already exists')) {
    return 'Esiste già un account con questa email. Prova ad accedere oppure recupera la password.';
  }
  if (raw.includes('email not confirmed') || raw.includes('email not verified')) {
    return 'Devi ancora confermare la tua email: controlla la posta e clicca il link di conferma.';
  }
  if (raw.includes('invalid login credentials') || raw.includes('invalid credentials')) {
    return 'Credenziali non valide.';
  }
  if (raw.includes('password') && (raw.includes('at least') || raw.includes('too short') || raw.includes('weak') || raw.includes('should be'))) {
    return `La password è troppo debole: deve avere almeno ${MIN_SIGNUP_PASSWORD_LENGTH} caratteri.`;
  }
  if (raw.includes('expired') || (raw.includes('invalid') && raw.includes('code'))) {
    return 'Il link di conferma è scaduto o non è più valido. Richiedi una nuova email di conferma.';
  }
  if (raw.includes('email') && (raw.includes('invalid') || raw.includes('format') || raw.includes('not valid'))) {
    return "L'indirizzo email non è valido.";
  }
  if (raw.includes('rate limit') || raw.includes('too many requests') || raw.includes('too many')) {
    return 'Troppi tentativi. Aspetta qualche minuto e riprova.';
  }
  if (
    raw.includes('network') ||
    raw.includes('failed to fetch') ||
    raw.includes('fetch failed') ||
    raw.includes('network request failed') ||
    raw.includes('offline')
  ) {
    return 'Connessione non disponibile. Controlla la rete e riprova.';
  }
  return 'Si è verificato un errore. Riprova.';
};

/** Utente Streamix con sessione attiva, come lo vede l'app. */
export interface StreamixSessionUser {
  id: string;
  email: string;
  displayName?: string;
}

export const sessionUserFromSupabaseUser = (user: User): StreamixSessionUser => {
  const displayName =
    typeof user.user_metadata?.display_name === 'string'
      ? (user.user_metadata.display_name as string).trim()
      : undefined;
  return {
    id: user.id,
    email: user.email ?? '',
    ...(displayName ? { displayName } : {}),
  };
};

export interface SignUpResult {
  ok: boolean;
  /** true quando l'account è creato ma la conferma email è ancora in attesa: nessuna sessione. */
  needsConfirmation: boolean;
  userId?: string;
  /** Messaggio italiano quando ok è false. */
  error?: string;
}

/**
 * Registra un account Streamix. Con la conferma email attiva il
 * risultato è `needsConfirmation: true` e sessione nulla: l'utente
 * NON è loggato finché non clicca il link nella mail.
 *
 * `redirectTo` è l'URL a cui Supabase rimanda dopo il click sul link
 * (di solito `window.location.origin + '/'`): deve essere tra gli URL
 * consentiti nelle impostazioni Auth del progetto, altrimenti Supabase
 * usa il Site URL di default. Se omesso, Supabase usa il Site URL.
 *
 * Rileva anche il caso "email già registrata" quando Supabase, per
 * non far enumerare gli account, restituisce successo con `identities`
 * vuota invece dell'errore 422.
 */
export const signUpStreamix = async (
  client: SupabaseClient | null,
  input: SignUpInput,
  redirectTo?: string,
): Promise<SignUpResult> => {
  if (!client) {
    return { ok: false, needsConfirmation: false, error: 'Account Streamix non disponibile su questo dispositivo.' };
  }
  const validation = validateSignUpInput(input);
  if (!validation.valid) {
    const first = validation.errors.email || validation.errors.password || validation.errors.confirmPassword || validation.errors.displayName;
    return { ok: false, needsConfirmation: false, error: first || 'Controlla i campi e riprova.' };
  }

  const email = input.email.trim();
  const displayName = (input.displayName || '').trim();
  try {
    const { data, error } = await client.auth.signUp({
      email,
      password: input.password,
      options: {
        ...(displayName ? { data: { display_name: displayName } } : {}),
        ...(redirectTo ? { emailRedirectTo: redirectTo } : {}),
      },
    });
    if (error) {
      return { ok: false, needsConfirmation: false, error: mapAuthError(error) };
    }
    // Enumerazione protetta: email già registrata, successo finto con
    // identities vuota. Trattarla come "già registrato", non come ok.
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return {
        ok: false,
        needsConfirmation: false,
        error: 'Esiste già un account con questa email. Prova ad accedere oppure recupera la password.',
      };
    }
    if (data.session) {
      // Conferma email disattivata nel progetto (non è il default):
      // l'utente è già loggato.
      return { ok: true, needsConfirmation: false, userId: data.user?.id };
    }
    return { ok: true, needsConfirmation: true, userId: data.user?.id };
  } catch (e) {
    return { ok: false, needsConfirmation: false, error: mapAuthError(e) };
  }
};

/** Reinvia l'email di conferma a un account già registrato ma non confermato. */
export const resendStreamixConfirmation = async (
  client: SupabaseClient | null,
  email: string,
): Promise<{ ok: boolean; error?: string }> => {
  if (!client) {
    return { ok: false, error: 'Account Streamix non disponibile su questo dispositivo.' };
  }
  const trimmed = (email || '').trim();
  if (!trimmed || !EMAIL_RE.test(trimmed)) {
    return { ok: false, error: "L'indirizzo email non è valido." };
  }
  try {
    const { error } = await client.auth.resend({ type: 'signup', email: trimmed });
    if (error) return { ok: false, error: mapAuthError(error) };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: mapAuthError(e) };
  }
};

/** true quando un errore indica un account esistente ma non confermato. */
const isEmailNotConfirmedError = (error: unknown): boolean => {
  const raw =
    (typeof error === 'object' && error !== null && 'message' in error
      ? String((error as { message: unknown }).message)
      : '') || (error instanceof Error ? error.message : '') || String(error || '');
  return /email not confirmed|email not verified/i.test(raw);
};

// ---------------------------------------------------------------------------
// Login / logout Streamix + sessione persistente (Fase 4, Blocco 5).
// ---------------------------------------------------------------------------

export interface SignInInput {
  email: string;
  password: string;
}

export interface SignInFieldErrors {
  email?: string;
  password?: string;
}

export interface SignInValidation {
  valid: boolean;
  errors: SignInFieldErrors;
}

/**
 * Valida i campi di login lato client (funzione pura). La password qui
 * non ha un minimo di lunghezza: un account esistente potrebbe averla
 * più corta dei futuri 8 caratteri (la regola dei Blocco 4 vale per le
 * NUOVE registrazioni) e il controllo vero lo fa Supabase.
 */
export const validateSignInInput = (input: SignInInput): SignInValidation => {
  const errors: SignInFieldErrors = {};
  const email = (input.email || '').trim();
  const password = input.password || '';

  if (!email) {
    errors.email = "Inserisci l'indirizzo email.";
  } else if (!EMAIL_RE.test(email)) {
    errors.email = "L'indirizzo email non è valido.";
  }
  if (!password) {
    errors.password = 'Inserisci la password.';
  }

  return { valid: Object.keys(errors).length === 0, errors };
};

export interface SignInResult {
  ok: boolean;
  user?: StreamixSessionUser;
  /** true quando l'account esiste ma l'email non è ancora confermata. */
  needsConfirmation?: boolean;
  /** Messaggio italiano quando ok è false. */
  error?: string;
}

/**
 * Accede con email + password (password grant di Supabase Auth).
 * Con la conferma email attiva, un account non confermato viene
 * rifiutato con `needsConfirmation: true` e il messaggio invita a
 * controllare la posta (la verifica live del Blocco 4 lo ha provato
 * via API: 400 `email_not_confirmed`). In caso di successo la
 * sessione viene persistita da supabase-js (vedi nota in testa al
 * file) e l'ascolto di `subscribeStreamixAuthChanges` notifica
 * l'app con l'evento SIGNED_IN.
 */
export const signInStreamix = async (
  client: SupabaseClient | null,
  input: SignInInput,
): Promise<SignInResult> => {
  if (!client) {
    return { ok: false, error: 'Account Streamix non disponibile su questo dispositivo.' };
  }
  const validation = validateSignInInput(input);
  if (!validation.valid) {
    const first = validation.errors.email || validation.errors.password;
    return { ok: false, error: first || 'Controlla i campi e riprova.' };
  }

  const email = input.email.trim();
  try {
    const { data, error } = await client.auth.signInWithPassword({ email, password: input.password });
    if (error) {
      return { ok: false, needsConfirmation: isEmailNotConfirmedError(error), error: mapAuthError(error) };
    }
    if (!data.user) {
      return { ok: false, error: 'Si è verificato un errore. Riprova.' };
    }
    return { ok: true, user: sessionUserFromSupabaseUser(data.user) };
  } catch (e) {
    return { ok: false, needsConfirmation: isEmailNotConfirmedError(e), error: mapAuthError(e) };
  }
};

/**
 * Chiude la sessione Streamix (e SOLO quella): account IPTV,
 * preferiti e cronologia locali restano intatti, e l'app torna in
 * guest. Se non c'è sessione (errore "session missing") il logout è
 * già avvenuto: viene trattato come successo, non come errore.
 */
export const signOutStreamix = async (
  client: SupabaseClient | null,
): Promise<{ ok: boolean; error?: string }> => {
  if (!client) return { ok: true };
  try {
    const { error } = await client.auth.signOut();
    if (!error) return { ok: true };
    const raw = String(error.message || '').toLowerCase();
    if (raw.includes('session missing') || raw.includes('no session') || raw.includes('auth session missing')) {
      return { ok: true };
    }
    return { ok: false, error: mapAuthError(error) };
  } catch (e) {
    return { ok: false, error: mapAuthError(e) };
  }
};

/** Firma del callback di cambio sessione (login, logout, refresh). */
export type StreamixAuthChangeHandler = (
  event: AuthChangeEvent,
  user: StreamixSessionUser | null,
) => void;

/**
 * Ascolta i cambi di sessione Auth (SIGNED_IN, SIGNED_OUT,
 * TOKEN_REFRESHED, INITIAL_SESSION) e li traduce in
 * `StreamixSessionUser | null`. Restituisce la funzione per
 * disiscriversi. L'app la usa per aggiornare `streamixUser` ovunque
 * senza ricaricare (login da Impostazioni, logout, refresh del
 * token). Con client null restituisce una disiscrizione vuota.
 */
export const subscribeStreamixAuthChanges = (
  client: SupabaseClient | null,
  onChange: StreamixAuthChangeHandler,
): (() => void) => {
  if (!client) return () => {};
  const { data } = client.auth.onAuthStateChange((_event, session) => {
    onChange(_event, session?.user ? sessionUserFromSupabaseUser(session.user) : null);
  });
  return () => {
    try {
      data.subscription.unsubscribe();
    } catch {
      // Disiscrizione già avvenuta: non deve mai bloccare l'app.
    }
  };
};

/** Legge la sessione corrente (null se guest o sessione scaduta). */
export const getStreamixSessionUser = async (
  client: SupabaseClient | null,
): Promise<StreamixSessionUser | null> => {
  if (!client) return null;
  try {
    const { data, error } = await client.auth.getSession();
    if (error || !data.session?.user) return null;
    return sessionUserFromSupabaseUser(data.session.user);
  } catch {
    return null;
  }
};

/**
 * Crea/aggiorna la riga in `profiles` (id = auth.uid()). Va chiamata
 * alla prima sessione rilevata (dopo la conferma) e a ogni avvio con
 * sessione attiva: l'upsert su id la rende idempotente. RLS owner-only
 * (Blocco 3): solo il proprietario può inserire/aggiornare la propria
 * riga. Il nome passato esplicitamente vince sui metadati utente.
 */
export const ensureStreamixProfile = async (
  client: SupabaseClient | null,
  user: StreamixSessionUser,
): Promise<{ ok: boolean; error?: string }> => {
  if (!client) {
    return { ok: false, error: 'Account Streamix non disponibile su questo dispositivo.' };
  }
  try {
    const { error } = await client
      .from('profiles')
      .upsert(
        {
          id: user.id,
          display_name: user.displayName ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' },
      );
    if (error) return { ok: false, error: mapAuthError(error) };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: mapAuthError(e) };
  }
};

/** Esito del parsing di un URL di callback Auth (funzione pura). */
export interface ParsedAuthCallback {
  /** Codice PKCE (`?code=...`) da scambiare con la sessione. */
  code?: string;
  /** Token del flusso implicito (`#access_token=...`), se presenti. */
  accessToken?: string;
  refreshToken?: string;
  /** Errore segnalato da Supabase nell'URL (`error` + `error_description`). */
  error?: string;
  errorDescription?: string;
}

/**
 * Legge un URL di ritorno dalla conferma email (funzione pura):
 * codice PKCE in query, token del flusso implicito nel fragment,
 * oppure errore. Non tocca la rete e non modifica l'URL.
 */
export const parseAuthCallbackUrl = (url: string): ParsedAuthCallback => {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return {};
  }
  const out: ParsedAuthCallback = {};
  const code = parsed.searchParams.get('code');
  if (code) out.code = code;
  const error = parsed.searchParams.get('error') || new URLSearchParams(parsed.hash.slice(1)).get('error');
  if (error) out.error = error;
  const errorDescription =
    parsed.searchParams.get('error_description') ||
    new URLSearchParams(parsed.hash.slice(1)).get('error_description');
  if (errorDescription) out.errorDescription = errorDescription;
  const hashParams = new URLSearchParams(parsed.hash.slice(1));
  const accessToken = hashParams.get('access_token');
  const refreshToken = hashParams.get('refresh_token');
  if (accessToken) out.accessToken = accessToken;
  if (refreshToken) out.refreshToken = refreshToken;
  return out;
};

/** Rimuove i parametri Auth dall'URL corrente (code/error/token) senza ricaricare. */
const cleanAuthParamsFromUrl = (): void => {
  if (typeof window === 'undefined' || typeof window.history?.replaceState !== 'function') return;
  try {
    const url = new URL(window.location.href);
    let changed = false;
    for (const key of ['code', 'error', 'error_code', 'error_description']) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        changed = true;
      }
    }
    const hashParams = new URLSearchParams(url.hash.slice(1));
    for (const key of ['access_token', 'refresh_token', 'token_type', 'expires_in', 'type']) {
      if (hashParams.has(key)) {
        hashParams.delete(key);
        changed = true;
      }
    }
    if (changed) {
      const hash = hashParams.toString();
      url.hash = hash ? `#${hash}` : '';
      window.history.replaceState(null, '', url.toString());
    }
  } catch {
    // La pulizia dell'URL è cosmetica: non deve mai bloccare il login.
  }
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export interface AuthCallbackResult {
  /** true se l'URL conteneva un callback Auth o una sessione già attiva. */
  handled: boolean;
  sessionUser: StreamixSessionUser | null;
  /** Messaggio italiano quando il callback segnala un errore. */
  error?: string;
}

/**
 * Gestisce il ritorno dalla conferma email su Web e il ripristino
 * della sessione all'avvio.
 *
 * Ordine: (1) se una sessione esiste già (il client Supabase la
 * rileva da solo all'avvio, compreso lo scambio automatico del codice
 * PKCE) la si usa; (2) se l'URL ha `?code=` e non c'è sessione, lo si
 * scambia con `exchangeCodeForSession` — se lo scambio fallisce perché
 * il client lo ha già fatto in parallelo, si riprova a leggere la
 * sessione qualche volta prima di dichiarare errore; (3) se l'URL ha
 * token nel fragment (flusso implicito) li si imposta con `setSession`;
 * (4) se l'URL segnala un errore, lo si traduce in italiano.
 * Alla fine i parametri Auth vengono rimossi dall'URL (niente code
 * riusabile in cronologia). Senza callback e senza sessione restituisce
 * `handled: false` e l'app resta in guest: nessun errore, nessun
 * cambiamento visibile.
 */
export const handleStreamixAuthCallback = async (
  client: SupabaseClient | null,
  url: string = typeof window !== 'undefined' ? window.location.href : '',
): Promise<AuthCallbackResult> => {
  if (!client) return { handled: false, sessionUser: null };
  const parsed = parseAuthCallbackUrl(url);
  const hasAuthParams = Boolean(parsed.code || parsed.accessToken || parsed.error);

  const readSession = async (): Promise<StreamixSessionUser | null> => {
    try {
      const { data, error } = await client.auth.getSession();
      if (error || !data.session?.user) return null;
      return sessionUserFromSupabaseUser(data.session.user);
    } catch {
      return null;
    }
  };

  let sessionUser = await readSession();
  if (sessionUser) {
    if (hasAuthParams) cleanAuthParamsFromUrl();
    return { handled: true, sessionUser };
  }

  if (parsed.error) {
    cleanAuthParamsFromUrl();
    return {
      handled: true,
      sessionUser: null,
      error: mapAuthError({ message: parsed.errorDescription || parsed.error }),
    };
  }

  if (parsed.code) {
    try {
      const { error } = await client.auth.exchangeCodeForSession(parsed.code);
      if (!error) {
        sessionUser = await readSession();
      } else {
        // Lo scambio può fallire se il client ha già scambiato lo stesso
        // codice in parallelo (rilevamento automatico all'avvio): in
        // quel caso la sessione arriva da sé poco dopo.
        for (let attempt = 0; attempt < 5 && !sessionUser; attempt++) {
          await sleep(300);
          sessionUser = await readSession();
        }
        if (!sessionUser) {
          cleanAuthParamsFromUrl();
          return { handled: true, sessionUser: null, error: mapAuthError(error) };
        }
      }
    } catch (e) {
      for (let attempt = 0; attempt < 5 && !sessionUser; attempt++) {
        await sleep(300);
        sessionUser = await readSession();
      }
      if (!sessionUser) {
        cleanAuthParamsFromUrl();
        return { handled: true, sessionUser: null, error: mapAuthError(e) };
      }
    }
    if (sessionUser) {
      cleanAuthParamsFromUrl();
      return { handled: true, sessionUser };
    }
    cleanAuthParamsFromUrl();
    return {
      handled: true,
      sessionUser: null,
      error: 'Il link di conferma è scaduto o non è più valido. Richiedi una nuova email di conferma.',
    };
  }

  if (parsed.accessToken && parsed.refreshToken) {
    try {
      const { error } = await client.auth.setSession({
        access_token: parsed.accessToken,
        refresh_token: parsed.refreshToken,
      });
      if (error) {
        cleanAuthParamsFromUrl();
        return { handled: true, sessionUser: null, error: mapAuthError(error) };
      }
      sessionUser = await readSession();
      cleanAuthParamsFromUrl();
      return { handled: true, sessionUser };
    } catch (e) {
      cleanAuthParamsFromUrl();
      return { handled: true, sessionUser: null, error: mapAuthError(e) };
    }
  }

  return { handled: hasAuthParams, sessionUser: null };
};

/** Scorciatoia usata dall'app: client condiviso (null in guest). */
export const getStreamixClient = (): SupabaseClient | null => getSupabaseClient();

/** URL di ritorno dopo il click sul link di conferma (origine corrente dell'app). */
export const getEmailRedirectTo = (): string | undefined => {
  if (typeof window === 'undefined') return undefined;
  try {
    return `${window.location.origin}/`;
  } catch {
    return undefined;
  }
};

/** Tipo della sessione Supabase (riesportato per chi usa il servizio). */
export type { Session };
