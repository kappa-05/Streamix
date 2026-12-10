// Registrazione Streamix + conferma email (Fase 4, Blocco 4),
// login/logout + sessione persistente (Fase 4, Blocco 5),
// recupero password + cambio password (Fase 4, Blocco 6),
// profilo + eliminazione account (Fase 4, Blocco 7).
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
//   5. (Blocco 6) `requestStreamixPasswordReset` invia l'email di
//      recupero (redirectTo = origine dell'app); il click sul link
//      riporta all'app con `?code=` (PKCE) oppure con token nel
//      fragment e `type=recovery` (flusso implicito).
//      `handleStreamixAuthCallback` distingue il recovery e restituisce
//      `isRecovery: true`: l'app mostra allora "Imposta la nuova
//      password" (`setStreamixRecoveryPassword`, senza password
//      attuale: il link È l'autenticazione). Da sessione attiva,
//      invece, `updateStreamixPassword` richiede la password attuale
//      (re-login silenzioso) prima di cambiarla.
//      Anti-enumerazione: Supabase risponde successo al reset anche se
//      l'email non è registrata (e non invia nulla); la UI mostra
//      SEMPRE "Se l'account esiste, ti abbiamo inviato un'email",
//      senza rivelare se l'email è registrata.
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
 * true quando un errore sembra un fallimento di rete (funzione pura).
 * Stessi segnali del ramo "rete" di `mapAuthError`: `TypeError:
 * Failed to fetch`, `Network request failed`, timeout/abort. Serve
 * anche al controllo di sessione all'avvio (Blocco 9) per distinguere
 * "offline" da "sessione scaduta" quando la sessione salvata non si
 * ripristina: gli errori PostgREST/Supabase possono essere oggetti
 * semplici (`{ message, ... }`, non `instanceof Error`), quindi si
 * leggono `message` e `details` in entrambi i casi.
 */
export const isNetworkAuthError = (error: unknown): boolean => {
  const message =
    typeof error === 'object' && error !== null && 'message' in error
      ? String((error as { message?: unknown }).message ?? '')
      : error instanceof Error
        ? error.message
        : String(error ?? '');
  const details =
    typeof error === 'object' && error !== null && 'details' in error
      ? String((error as { details?: unknown }).details ?? '')
      : '';
  return /network|failed to fetch|fetch failed|network request failed|offline|timeout|timed out|abort/i.test(
    `${message} ${details}`,
  );
};

/** true quando in localStorage c'è un token di sessione Streamix salvato (solo Web). */
export const hasStoredStreamixSession = (): boolean => {
  try {
    const ls = (globalThis as unknown as { localStorage?: Storage }).localStorage;
    if (!ls) return false;
    for (let i = 0; i < ls.length; i++) {
      const key = ls.key(i);
      if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) return true;
    }
    return false;
  } catch {
    return false;
  }
};

/** Messaggio mostrato quando la sessione salvata non è più valida (Blocco 9). */
export const STREAMIX_SESSION_EXPIRED_MESSAGE =
  'La sessione Streamix è scaduta. Accedi di nuovo per sincronizzare preferiti e cronologia.';

/** Messaggio mostrato quando la sessione salvata non si ripristina per mancanza di rete (Blocco 9). */
export const STREAMIX_SESSION_OFFLINE_MESSAGE =
  'Connessione non disponibile: la sessione Streamix non è stata ripristinata. Controlla la rete e riprova ad accedere.';

/** Avviso non bloccante sullo stato dell'account Streamix (Blocco 9). */
export interface StreamixSessionNotice {
  kind: 'expired' | 'offline' | 'callback-error';
  message: string;
}

/**
 * Flag "logout volontario" (Blocco 9): `signOutStreamix` lo imposta
 * prima di chiudere la sessione; l'ascolto in App lo consuma quando
 * arriva SIGNED_OUT. Così un SIGNED_OUT inatteso (refresh fallito,
 * token revocato) si distingue da un logout voluto dall'utente e
 * l'app può mostrare l'avviso di sessione scaduta invece di tornare
 * in guest in silenzio. Se il logout fallisce, il flag viene
 * azzerato: nessun SIGNED_OUT arriverà.
 */
let voluntarySignOutPending = false;

/** Imposta il flag "logout volontario" (usato da `signOutStreamix`). */
export const markVoluntaryStreamixSignOut = (): void => {
  voluntarySignOutPending = true;
};

/**
 * Legge e azzera il flag "logout volontario": true solo se un
 * `signOutStreamix` è in corso o appena avvenuto.
 */
export const consumeVoluntaryStreamixSignOut = (): boolean => {
  const value = voluntarySignOutPending;
  voluntarySignOutPending = false;
  return value;
};

/**
 * Traduce un errore di Supabase Auth (o di rete) in un messaggio
 * italiano chiaro per l'utente (funzione pura). Il messaggio originale
 * non viene mostrato: resta disponibile in console per il debug solo
 * dove chi chiama lo registra.
 */
export const mapAuthError = (error: unknown): string => {
  const errObj = typeof error === 'object' && error !== null ? (error as Record<string, unknown>) : null;
  const raw = (
    (errObj && 'message' in errObj ? String(errObj.message ?? '') : '') ||
    (error instanceof Error ? error.message : '') ||
    String(error || '')
  ).toLowerCase();
  // GoTrue allega anche `code` (es. `over_email_send_rate_limit`,
  // `refresh_token_not_found`) e `status` HTTP: servono a riconoscere
  // rate limit e sessione scaduta anche quando il `message` è generico.
  const codeRaw = (errObj && 'code' in errObj ? String(errObj.code ?? '') : '').toLowerCase();
  const status =
    errObj && 'status' in errObj && typeof errObj.status === 'number' ? (errObj.status as number) : undefined;

  if (!raw && !codeRaw && status === undefined) return 'Si è verificato un errore. Riprova.';
  if (raw.includes('user already registered') || raw.includes('already registered') || raw.includes('already exists')) {
    return 'Esiste già un account con questa email. Prova ad accedere oppure recupera la password.';
  }
  if (raw.includes('email not confirmed') || raw.includes('email not verified') || codeRaw === 'email_not_confirmed') {
    return 'Devi ancora confermare la tua email: controlla la posta e clicca il link di conferma.';
  }
  if (raw.includes('invalid login credentials') || raw.includes('invalid credentials')) {
    return 'Credenziali non valide.';
  }
  if (raw.includes('password') && (raw.includes('at least') || raw.includes('too short') || raw.includes('weak') || raw.includes('should be'))) {
    return `La password è troppo debole: deve avere almeno ${MIN_SIGNUP_PASSWORD_LENGTH} caratteri.`;
  }
  // Sessione scaduta / token di refresh non più valido (Blocco 9):
  // l'utente deve rientrare. Prima del controllo "link scaduto" qui
  // sotto: "Token has expired or is invalid" è un errore di LINK e
  // deve restare mappato lì (nessuno di questi pattern lo intercetta).
  if (
    raw.includes('invalid refresh token') ||
    raw.includes('refresh token not found') ||
    raw.includes('jwt expired') ||
    raw.includes('session expired') ||
    raw.includes('session not found') ||
    raw.includes('user from sub claim') ||
    codeRaw === 'refresh_token_not_found' ||
    codeRaw === 'session_expired'
  ) {
    return 'La sessione è scaduta. Accedi di nuovo.';
  }
  if (raw.includes('expired') || (raw.includes('invalid') && raw.includes('code'))) {
    return 'Il link di conferma è scaduto o non è più valido. Richiedi una nuova email di conferma.';
  }
  if (raw.includes('email') && (raw.includes('invalid') || raw.includes('format') || raw.includes('not valid'))) {
    return "L'indirizzo email non è valido.";
  }
  if (
    status === 429 ||
    codeRaw.includes('rate_limit') ||
    raw.includes('rate limit') ||
    raw.includes('too many requests') ||
    raw.includes('too many') ||
    raw.includes('for security purposes') ||
    raw.includes('only request this')
  ) {
    return 'Troppi tentativi. Aspetta qualche minuto e riprova.';
  }
  if (isNetworkAuthError(error)) {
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
  // Logout volontario (Blocco 9): l'ascolto SIGNED_OUT in App lo
  // distingue così da una sessione scaduta durante l'uso.
  markVoluntaryStreamixSignOut();
  try {
    const { error } = await client.auth.signOut();
    if (!error) return { ok: true };
    const raw = String(error.message || '').toLowerCase();
    if (raw.includes('session missing') || raw.includes('no session') || raw.includes('auth session missing')) {
      return { ok: true };
    }
    consumeVoluntaryStreamixSignOut();
    return { ok: false, error: mapAuthError(error) };
  } catch (e) {
    consumeVoluntaryStreamixSignOut();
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

// ---------------------------------------------------------------------------
// Recupero password + cambio password (Fase 4, Blocco 6).
// ---------------------------------------------------------------------------

/** Valida l'email per la richiesta di recupero (funzione pura). */
export const validatePasswordResetEmail = (email: string): { valid: boolean; error?: string } => {
  const trimmed = (email || '').trim();
  if (!trimmed) return { valid: false, error: "Inserisci l'indirizzo email." };
  if (!EMAIL_RE.test(trimmed)) return { valid: false, error: "L'indirizzo email non è valido." };
  return { valid: true };
};

export interface NewPasswordInput {
  password: string;
  confirmPassword: string;
}

export interface NewPasswordFieldErrors {
  password?: string;
  confirmPassword?: string;
}

export interface NewPasswordValidation {
  valid: boolean;
  errors: NewPasswordFieldErrors;
}

/**
 * Valida una NUOVA password (funzione pura): minimo 8 caratteri, come
 * la registrazione (Blocco 4), e conferma uguale. Vale sia per il
 * cambio da sessione attiva sia per l'impostazione da link di recovery.
 */
export const validateNewPasswordInput = (input: NewPasswordInput): NewPasswordValidation => {
  const errors: NewPasswordFieldErrors = {};
  const password = input.password || '';
  const confirmPassword = input.confirmPassword || '';
  if (!password) {
    errors.password = 'Inserisci la nuova password.';
  } else if (password.length < MIN_SIGNUP_PASSWORD_LENGTH) {
    errors.password = `La password deve avere almeno ${MIN_SIGNUP_PASSWORD_LENGTH} caratteri.`;
  }
  if (!confirmPassword) {
    errors.confirmPassword = 'Ripeti la nuova password.';
  } else if (password && confirmPassword !== password) {
    errors.confirmPassword = 'Le due password non coincidono.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
};

/**
 * Invia l'email di recupero password.
 *
 * Anti-enumerazione (scelta di sicurezza, documentata): Supabase, con
 * la protezione attiva, risponde successo anche se l'email NON è
 * registrata — e in quel caso non invia nulla. La funzione restituisce
 * quindi ok anche per email sconosciute: chi chiama mostra SEMPRE il
 * messaggio generico "Se l'account esiste, ti abbiamo inviato
 * un'email" senza rivelare se l'email è registrata. Solo gli errori
 * veri (429 rate limit, rete, email malformata) tornano come errore.
 *
 * `redirectTo` è l'URL a cui Supabase rimanda dopo il click sul link
 * (di solito `window.location.origin + '/'`): deve essere tra gli URL
 * consentiti nelle impostazioni Auth del progetto, altrimenti Supabase
 * usa il Site URL di default. Le Redirect URLs / Site URL NON si
 * toccano da qui: sono decisioni di Giuseppe (Fase 7).
 */
export const requestStreamixPasswordReset = async (
  client: SupabaseClient | null,
  email: string,
  redirectTo?: string,
): Promise<{ ok: boolean; error?: string }> => {
  if (!client) {
    return { ok: false, error: 'Account Streamix non disponibile su questo dispositivo.' };
  }
  const validation = validatePasswordResetEmail(email);
  if (!validation.valid) {
    return { ok: false, error: validation.error };
  }
  try {
    const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
      ...(redirectTo ? { redirectTo } : {}),
    });
    if (error) return { ok: false, error: mapAuthError(error) };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: mapAuthError(e) };
  }
};

/** Applica la nuova password alla sessione attiva (updateUser). */
const applyNewPassword = async (
  client: SupabaseClient,
  newPassword: string,
): Promise<{ ok: boolean; error?: string }> => {
  try {
    const { error } = await client.auth.updateUser({ password: newPassword });
    if (error) return { ok: false, error: mapAuthError(error) };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: mapAuthError(e) };
  }
};

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

/**
 * Cambia la password da sessione attiva.
 *
 * Scelta di sicurezza: Supabase `updateUser` in sessione NON richiede
 * la password attuale, ma qui la si richiede comunque e la si verifica
 * con un re-login silenzioso (`signInWithPassword`) prima di cambiare:
 * così chi trova il dispositivo sbloccato non può cambiare la password
 * e bloccare fuori il proprietario. Se la password attuale è sbagliata
 * il cambio non avviene e `updateUser` non viene chiamato.
 * La sessione corrente resta valida dopo il cambio; le altre sessioni
 * (altri dispositivi) restano attive finché il loro refresh token è
 * valido — Supabase non le revoca con il cambio password.
 */
export const updateStreamixPassword = async (
  client: SupabaseClient | null,
  input: ChangePasswordInput,
): Promise<{ ok: boolean; error?: string }> => {
  if (!client) {
    return { ok: false, error: 'Account Streamix non disponibile su questo dispositivo.' };
  }
  const validation = validateNewPasswordInput({ password: input.newPassword, confirmPassword: input.confirmPassword });
  if (!validation.valid) {
    const first = validation.errors.password || validation.errors.confirmPassword;
    return { ok: false, error: first || 'Controlla i campi e riprova.' };
  }
  if (!input.currentPassword) {
    return { ok: false, error: 'Inserisci la password attuale.' };
  }
  const sessionUser = await getStreamixSessionUser(client);
  if (!sessionUser || !sessionUser.email) {
    return { ok: false, error: 'Devi essere loggato per cambiare la password.' };
  }
  try {
    const { error } = await client.auth.signInWithPassword({
      email: sessionUser.email,
      password: input.currentPassword,
    });
    if (error) {
      const raw = String(error.message || '').toLowerCase();
      if (raw.includes('invalid login credentials') || raw.includes('invalid credentials')) {
        return { ok: false, error: 'La password attuale non è corretta.' };
      }
      return { ok: false, error: mapAuthError(error) };
    }
  } catch (e) {
    return { ok: false, error: mapAuthError(e) };
  }
  return applyNewPassword(client, input.newPassword);
};

/**
 * Imposta la nuova password dalla sessione di recovery (dopo il click
 * sul link nella mail). Niente password attuale: il link di recovery
 * È l'autenticazione — la sessione che ne deriva è la prova che
 * l'utente possiede la casella. Serve solo una sessione attiva:
 * chi chiama mostra questa schermata solo dopo un callback di recovery
 * rilevato (`handleStreamixAuthCallback` → `isRecovery: true`).
 * Dopo l'impostazione la sessione diventa una sessione normale e
 * l'utente resta loggato con la nuova password.
 */
export const setStreamixRecoveryPassword = async (
  client: SupabaseClient | null,
  input: NewPasswordInput,
): Promise<{ ok: boolean; error?: string }> => {
  if (!client) {
    return { ok: false, error: 'Account Streamix non disponibile su questo dispositivo.' };
  }
  const validation = validateNewPasswordInput(input);
  if (!validation.valid) {
    const first = validation.errors.password || validation.errors.confirmPassword;
    return { ok: false, error: first || 'Controlla i campi e riprova.' };
  }
  const sessionUser = await getStreamixSessionUser(client);
  if (!sessionUser) {
    return {
      ok: false,
      error: 'Il link per reimpostare la password è scaduto o non è più valido. Richiedine uno nuovo dalla schermata di accesso.',
    };
  }
  return applyNewPassword(client, input.password);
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

/**
 * Valida il nome visualizzato (funzione pura): facoltativo (stringa
 * vuota = nessun nome, la card mostra l'email), max 60 caratteri come
 * alla registrazione (Blocco 4). Gli spazi ai bordi non contano.
 */
export const validateDisplayName = (displayName: string): { valid: boolean; error?: string } => {
  const name = (displayName || '').trim();
  if (name.length > MAX_DISPLAY_NAME_LENGTH) {
    return { valid: false, error: `Il nome può avere al massimo ${MAX_DISPLAY_NAME_LENGTH} caratteri.` };
  }
  return { valid: true };
};

export interface UpdateProfileResult {
  ok: boolean;
  /** Utente aggiornato (metadati nuovi), anche se l'upsert del profilo cloud è fallito. */
  user?: StreamixSessionUser;
  /** Messaggio italiano quando ok è false. */
  error?: string;
}

/**
 * Aggiorna il nome visualizzato del profilo (Blocco 7): lo scrive in
 * `user_metadata` (`auth.updateUser`, così la sessione e l'ascolto
 * `USER_UPDATED` lo vedono subito) E nella riga `profiles` (upsert,
 * così resta coerente dopo il reload). Il nome vuoto cancella il nome
 * (metadati e riga a null, la card mostra l'email).
 *
 * Se l'upsert in `profiles` fallisce dopo che i metadati sono già
 * aggiornati, l'esito è comunque errore ma con `user` valorizzato: la
 * riga verrà riallineata al prossimo accesso da `ensureStreamixProfile`
 * (che copia il nome dai metadati), quindi non serve un recupero
 * manuale.
 */
export const updateStreamixProfile = async (
  client: SupabaseClient | null,
  displayName: string,
): Promise<UpdateProfileResult> => {
  if (!client) {
    return { ok: false, error: 'Account Streamix non disponibile su questo dispositivo.' };
  }
  const validation = validateDisplayName(displayName);
  if (!validation.valid) {
    return { ok: false, error: validation.error || 'Controlla il nome e riprova.' };
  }
  const sessionUser = await getStreamixSessionUser(client);
  if (!sessionUser) {
    return { ok: false, error: 'Devi essere loggato per modificare il profilo.' };
  }
  const name = (displayName || '').trim();
  try {
    const { data, error } = await client.auth.updateUser({ data: { display_name: name || null } });
    if (error) return { ok: false, error: mapAuthError(error) };
    const updatedUser = data.user
      ? sessionUserFromSupabaseUser(data.user)
      : { ...sessionUser, ...(name ? { displayName: name } : { displayName: undefined }) };
    const { error: profileError } = await client
      .from('profiles')
      .upsert(
        {
          id: sessionUser.id,
          display_name: name || null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' },
      );
    if (profileError) {
      return {
        ok: false,
        user: updatedUser,
        error: 'Nome aggiornato nell’account ma non nel profilo cloud. Verrà sincronizzato al prossimo accesso.',
      };
    }
    return { ok: true, user: updatedUser };
  } catch (e) {
    return { ok: false, error: mapAuthError(e) };
  }
};

/** Tabelle cloud con dati dell'utente, nell'ordine di cancellazione. */
export type CloudDataTable = 'favorites' | 'watch_history' | 'profiles';

/** Etichette italiane delle tabelle, per i messaggi di errore. */
const CLOUD_DATA_TABLE_LABELS: Record<CloudDataTable, string> = {
  favorites: 'preferiti',
  watch_history: 'cronologia',
  profiles: 'profilo',
};

export interface DeleteAccountResult {
  ok: boolean;
  /** Tabelle svuotate finora (in caso di errore parziale, quelle già fatte). */
  deletedTables: CloudDataTable[];
  /** true solo se la sessione è stata chiusa dopo la cancellazione. */
  signedOut: boolean;
  /** Tabella la cui cancellazione è fallita, se ce n'è una. */
  failedTable?: CloudDataTable;
  /** Messaggio italiano quando ok è false. */
  error?: string;
}

/**
 * Elimina i dati cloud dell'utente (Blocco 7) e chiude la sessione.
 * Cancella, in ordine, le righe dell'utente in `favorites`,
 * `watch_history` e `profiles` (RLS owner-only, Blocco 3: solo le
 * proprie righe), poi fa signOut. Se la cancellazione di una tabella
 * fallisce, l'operazione SI FERMA e non finge di aver cancellato
 * tutto: l'esito riporta le tabelle già svuotate e quella fallita, e
 * la sessione resta attiva così l'utente può riprovare. Se il signOut
 * fallisce dopo che i dati sono stati eliminati, l'esito è errore con
 * `deletedTables` completo e `signedOut: false`: i dati sono via, ma
 * l'utente deve uscire manualmente.
 *
 * ATTENZIONE — cosa NON cancella: il record `auth.users` (l'account di
 * accesso). Il client supabase-js non può cancellarlo: serve la Admin
 * API con `service_role`, che non deve MAI stare nel frontend. La
 * cancellazione completa richiede la Edge Function
 * `supabase/functions/delete-account` (pronta ma NON distribuita, vedi
 * il file) oppure la cancellazione manuale dalla dashboard. Senza di
 * essa l'utente potrà rientrare con le stesse credenziali, ma troverà
 * un profilo vuoto (una nuova riga `profiles` viene creata al login).
 * I dati IPTV locali (account, preferiti e cronologia su questo
 * dispositivo) NON vengono toccati: restano come sono.
 */
export const deleteStreamixAccount = async (
  client: SupabaseClient | null,
): Promise<DeleteAccountResult> => {
  if (!client) {
    return { ok: false, deletedTables: [], signedOut: false, error: 'Account Streamix non disponibile su questo dispositivo.' };
  }
  const sessionUser = await getStreamixSessionUser(client);
  if (!sessionUser) {
    return { ok: false, deletedTables: [], signedOut: false, error: 'Devi essere loggato per eliminare l’account.' };
  }
  const tables: { table: CloudDataTable; column: string }[] = [
    { table: 'favorites', column: 'user_id' },
    { table: 'watch_history', column: 'user_id' },
    { table: 'profiles', column: 'id' },
  ];
  const deletedTables: CloudDataTable[] = [];
  try {
    for (const { table, column } of tables) {
      const { error } = await client.from(table).delete().eq(column, sessionUser.id);
      if (error) {
        const already = deletedTables.length > 0 ? ' I dati già eliminati in questa operazione restano eliminati.' : '';
        return {
          ok: false,
          deletedTables,
          signedOut: false,
          failedTable: table,
          error: `Eliminazione interrotta (${CLOUD_DATA_TABLE_LABELS[table]}): ${mapAuthError(error)}${already}`,
        };
      }
      deletedTables.push(table);
    }
  } catch (e) {
    return { ok: false, deletedTables, signedOut: false, error: mapAuthError(e) };
  }
  const signOutResult = await signOutStreamix(client);
  if (!signOutResult.ok) {
    return {
      ok: false,
      deletedTables,
      signedOut: false,
      error: `Dati eliminati, ma la disconnessione non è riuscita: ${signOutResult.error || 'riprova a uscire.'}`,
    };
  }
  return { ok: true, deletedTables, signedOut: true };
};

/** Esito del parsing di un URL di callback Auth (funzione pura). */
export interface ParsedAuthCallback {
  /** Codice PKCE (`?code=...`) da scambiare con la sessione. */
  code?: string;
  /** Token del flusso implicito (`#access_token=...`), se presenti. */
  accessToken?: string;
  refreshToken?: string;
  /**
   * Tipo di callback nel fragment o in query (`type=recovery`,
   * `type=signup`, ...). Presente nel flusso implicito; ASSENTE nel
   * flusso PKCE (il link ha solo `?code=`): in quel caso il recovery
   * si riconosce dalla sessione (vedi `isRecoverySessionUser`).
   */
  type?: string;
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
  const type = parsed.searchParams.get('type') || hashParams.get('type');
  if (type) out.type = type;
  return out;
};

/**
 * Decodifica il payload di un JWT senza verificarne la firma: serve
 * solo a leggere claim non sensibili della PROPRIA sessione (vedi
 * `isRecoveryAccessToken`). Non è un controllo di sicurezza: il token
 * arriva da Supabase Auth e la firma è già stata verificata dal
 * server; qui lo si legge solo per decidere quale schermata mostrare.
 */
const decodeJwtPayload = (token: string): Record<string, unknown> | null => {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(
      atob(payload)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join(''),
    );
    const parsed: unknown = JSON.parse(json);
    if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>;
    return null;
  } catch {
    return null;
  }
};

/**
 * true quando l'access token è di una sessione di recovery (link
 * "reimposta password"): GoTrue marca il token con il claim `amr`
 * contenente `recovery` (stringa RFC-8176 oppure oggetto
 * `{ method: 'recovery' }`). Serve a distinguere il callback PKCE di
 * recovery — il cui URL ha solo `?code=`, senza `type` — da quello di
 * conferma email (Blocco 4). L'oggetto `User` di supabase-js NON
 * espone `amr`: il claim sta solo nel JWT, da qui la decodifica.
 * Se il token è assente o il claim manca, restituisce false: il
 * recovery non viene rilevato, ma il login resta valido.
 */
export const isRecoveryAccessToken = (accessToken: string | null | undefined): boolean => {
  if (!accessToken) return false;
  const amr = decodeJwtPayload(accessToken)?.amr;
  if (!Array.isArray(amr)) return false;
  return amr.some((entry) => {
    if (typeof entry === 'string') return entry.toLowerCase() === 'recovery';
    if (entry && typeof entry === 'object' && 'method' in entry) {
      const method = (entry as { method?: unknown }).method;
      return typeof method === 'string' && method.toLowerCase() === 'recovery';
    }
    return false;
  });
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

/** Stato della sessione Streamix rilevato all'avvio (Blocco 9). */
export type StreamixBootSessionStatus =
  /** Sessione attiva ripristinata. */
  | 'active'
  /** Nessuna sessione salvata: guest normale, nessun avviso. */
  | 'none'
  /** Sessione salvata ma non più valida (refresh rifiutato): l'utente deve rientrare. */
  | 'expired'
  /** Sessione salvata ma rete assente: il ripristino non è stato possibile. */
  | 'offline';

export interface AuthCallbackResult {
  /** true se l'URL conteneva un callback Auth o una sessione già attiva. */
  handled: boolean;
  sessionUser: StreamixSessionUser | null;
  /**
   * Stato della sessione all'avvio (Blocco 9): 'active' quando la
   * sessione è stata ripristinata, 'none' quando non c'era nessuna
   * sessione salvata, 'expired' quando c'era una sessione salvata ma
   * non è più valida, 'offline' quando c'era una sessione salvata ma
   * la rete non ha permesso di verificarla. L'app mostra un avviso
   * non bloccante per 'expired' e 'offline', mai per 'none'.
   */
  sessionStatus?: StreamixBootSessionStatus;
  /**
   * true quando il callback è un link di RECOVERY (reimposta password)
   * e c'è una sessione di recovery attiva: l'app mostra "Imposta la
   * nuova password" invece del login generico. Rilevato in due modi:
   * `type=recovery` nell'URL (flusso implicito) oppure claim `amr`
   * `recovery` nell'access token della sessione (flusso PKCE: il link
   * ha solo `?code=`, vedi `isRecoveryAccessToken`). NON viene
   * rilevato da una sessione persistente senza parametri nell'URL: chi
   * ha chiuso la schermata senza impostare la password può cambiarla
   * comunque da Impostazioni ("Cambia password") e non viene
   * disturbato a ogni avvio.
   */
  isRecovery?: boolean;
  /** Messaggio italiano quando il callback segnala un errore. */
  error?: string;
}

/**
 * Gestisce il ritorno dalla conferma email e dal link di recupero
 * password su Web, e il ripristino della sessione all'avvio.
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
 *
 * Recovery (Blocco 6): `type=recovery` nel fragment (flusso implicito)
 * oppure, con PKCE, l'access token della sessione scambiata/rilevata
 * con claim `amr` `recovery` (l'oggetto `User` di supabase-js non
 * espone `amr`: il claim sta solo nel JWT, vedi
 * `isRecoveryAccessToken`). In entrambi i casi il risultato ha
 * `isRecovery: true` e l'app apre "Imposta la nuova password". Se il
 * link di recovery è scaduto, l'errore dice di richiederne uno nuovo
 * dalla schermata di accesso (non di conferma email).
 */
export const handleStreamixAuthCallback = async (
  client: SupabaseClient | null,
  url: string = typeof window !== 'undefined' ? window.location.href : '',
): Promise<AuthCallbackResult> => {
  if (!client) return { handled: false, sessionUser: null };
  // Foto della sessione salvata PRIMA di ogni lettura (Blocco 9):
  // supabase-js, durante il recupero automatico all'avvio, può
  // rimuovere da localStorage un token non più valido prima che
  // `getSession()` ritorni: se la presenza si controllasse dopo, una
  // sessione scaduta sembrerebbe "nessuna sessione" e l'avviso non
  // apparirebbe mai.
  const hadStoredSession = hasStoredStreamixSession();
  const parsed = parseAuthCallbackUrl(url);
  const isRecoveryUrl = parsed.type === 'recovery';
  const hasAuthParams = Boolean(parsed.code || parsed.accessToken || parsed.error || parsed.type);

  const readSessionInfo = async (): Promise<{
    sessionUser: StreamixSessionUser | null;
    accessToken: string | null;
  }> => {
    try {
      const { data, error } = await client.auth.getSession();
      lastSessionError = error ?? null;
      if (error || !data.session?.user) return { sessionUser: null, accessToken: null };
      return {
        sessionUser: sessionUserFromSupabaseUser(data.session.user),
        accessToken: data.session.access_token ?? null,
      };
    } catch (e) {
      lastSessionError = e;
      return { sessionUser: null, accessToken: null };
    }
  };
  // Stato della sessione all'avvio (Blocco 9): serve a distinguere
  // "nessuna sessione" (guest normale, nessun avviso) da "sessione
  // salvata ma non ripristinabile" (avviso non bloccante: scaduta o
  // offline). L'errore dell'ultima lettura di sessione dice il perché.
  let lastSessionError: unknown = null;
  const sessionStatusFor = (user: StreamixSessionUser | null): StreamixBootSessionStatus => {
    if (user) return 'active';
    if (!hadStoredSession) return 'none';
    if (lastSessionError && isNetworkAuthError(lastSessionError)) return 'offline';
    return 'expired';
  };
  // Il recovery si riconosce dall'URL (flusso implicito) oppure dal
  // claim `amr` dell'access token (flusso PKCE), ma solo se l'URL
  // porta parametri Auth: una sessione persistente senza parametri non
  // riapre la schermata.
  const recoveryOf = (accessToken: string | null): boolean =>
    isRecoveryUrl || (hasAuthParams && isRecoveryAccessToken(accessToken));

  let { sessionUser, accessToken } = await readSessionInfo();
  if (sessionUser) {
    if (hasAuthParams) cleanAuthParamsFromUrl();
    return {
      handled: true,
      sessionUser,
      sessionStatus: sessionStatusFor(sessionUser),
      isRecovery: recoveryOf(accessToken) || undefined,
    };
  }

  if (parsed.error) {
    cleanAuthParamsFromUrl();
    return {
      handled: true,
      sessionUser: null,
      sessionStatus: sessionStatusFor(null),
      isRecovery: isRecoveryUrl || undefined,
      error: isRecoveryUrl
        ? 'Il link per reimpostare la password è scaduto o non è più valido. Richiedine uno nuovo dalla schermata di accesso.'
        : mapAuthError({ message: parsed.errorDescription || parsed.error }),
    };
  }

  if (parsed.code) {
    try {
      const { error } = await client.auth.exchangeCodeForSession(parsed.code);
      if (!error) {
        ({ sessionUser, accessToken } = await readSessionInfo());
      } else {
        // Lo scambio può fallire se il client ha già scambiato lo stesso
        // codice in parallelo (rilevamento automatico all'avvio): in
        // quel caso la sessione arriva da sé poco dopo.
        for (let attempt = 0; attempt < 5 && !sessionUser; attempt++) {
          await sleep(300);
          ({ sessionUser, accessToken } = await readSessionInfo());
        }
        if (!sessionUser) {
          cleanAuthParamsFromUrl();
          return {
            handled: true,
            sessionUser: null,
            sessionStatus: sessionStatusFor(null),
            error: mapAuthError(error),
          };
        }
      }
    } catch (e) {
      for (let attempt = 0; attempt < 5 && !sessionUser; attempt++) {
        await sleep(300);
        ({ sessionUser, accessToken } = await readSessionInfo());
      }
      if (!sessionUser) {
        cleanAuthParamsFromUrl();
        return {
          handled: true,
          sessionUser: null,
          sessionStatus: sessionStatusFor(null),
          error: mapAuthError(e),
        };
      }
    }
    if (sessionUser) {
      cleanAuthParamsFromUrl();
      return {
        handled: true,
        sessionUser,
        sessionStatus: sessionStatusFor(sessionUser),
        isRecovery: recoveryOf(accessToken) || undefined,
      };
    }
    cleanAuthParamsFromUrl();
    return {
      handled: true,
      sessionUser: null,
      sessionStatus: sessionStatusFor(null),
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
        return {
          handled: true,
          sessionUser: null,
          sessionStatus: sessionStatusFor(null),
          error: mapAuthError(error),
        };
      }
      ({ sessionUser, accessToken } = await readSessionInfo());
      cleanAuthParamsFromUrl();
      return {
        handled: true,
        sessionUser,
        sessionStatus: sessionStatusFor(sessionUser),
        isRecovery: recoveryOf(accessToken) || undefined,
      };
    } catch (e) {
      cleanAuthParamsFromUrl();
      return {
        handled: true,
        sessionUser: null,
        sessionStatus: sessionStatusFor(null),
        error: mapAuthError(e),
      };
    }
  }

  return {
    handled: hasAuthParams,
    sessionUser: null,
    sessionStatus: sessionStatusFor(null),
    isRecovery: isRecoveryUrl || undefined,
  };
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
