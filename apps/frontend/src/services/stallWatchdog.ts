/**
 * Watchdog stallo + retry automatico del player (Fase 3, Blocco 4).
 *
 * Due problemi distinti, una sola macchina a stati:
 *
 * 1. STALLO — Un buffering che non si risolve resta fermo sullo spinner
 *    finché l'utente non preme "Riprova": in `usePlayerCore` non esisteva
 *    alcun listener `stalled`/`suspend` e nessun controllo sul tempo di
 *    buffering. Il watchdog osserva l'avanzamento di `currentTime`: se il
 *    video non è in pausa, non sta facendo seek, non è finito e non sta
 *    cambiando canale, ma `currentTime` non avanza per più di
 *    `STALL_THRESHOLD_MS`, scatta il recupero in due livelli:
 *      - livello 1 ("soft"): riavvia il caricamento dei frammenti senza
 *        distruggere il motore (`hls.stopLoad()` + `hls.startLoad()` per
 *        HLS.js — `stopLoad` abortisce la richiesta di frammento in corso
 *        — `unload()` + `load()` + `play()` per mpegts, `load()` + play
 *        per HTML5);
 *      - livello 2 ("fallback"): se dopo un'altra soglia intera lo stallo
 *        persiste, passa al fallback esistente (transcode per i live,
 *        `h264=1` per VOD/serie via HLS, pipeline HLS per i diretti).
 *    Dopo il livello 2 non ci sono altri tentativi automatici: un terzo
 *    stallo lascia fare ai retry interni di HLS.js e, in caso di errore
 *    fatale, al retry automatico qui sotto. Niente loop infiniti.
 *
 * 2. RETRY AUTOMATICO DOPO ERRORE TERMINALE — Prima il primo errore
 *    terminale mostrava subito il messaggio. Ora il primo errore
 *    terminale di una sessione di caricamento ottiene 1 retry automatico
 *    dopo `AUTO_RETRY_DELAY_MS`; solo se anche il retry fallisce con un
 *    errore terminale, l'errore viene mostrato. Il secondo errore
 *    terminale consecutivo non ottiene altri retry automatici.
 *
 * La logica di decisione è pura (niente DOM, niente React) e testabile:
 * lo stato è un oggetto semplice che l'hook tiene in un ref e passa a
 * queste funzioni a ogni evento del video / a ogni tick del timer.
 */

export const STALL_THRESHOLD_MS = 15000;
export const STALL_CHECK_INTERVAL_MS = 5000;
export const AUTO_RETRY_DELAY_MS = 2000;
export const MAX_AUTO_RETRIES = 1;

export type WatchdogAction = 'none' | 'soft-recovery' | 'fallback-recovery';

export interface WatchdogSnapshot {
  /** Timestamp (ms, `Date.now()`) del controllo. */
  now: number;
  /** Il video è in pausa volontaria: niente watchdog. */
  paused: boolean;
  /** Seek in corso: il buffering transitorio non è uno stallo. */
  seeking: boolean;
  /** Riproduzione finita: niente watchdog. */
  ended: boolean;
  /** Cambio canale / ricarica in corso: niente watchdog. */
  switching: boolean;
  /** Posizione corrente del video (secondi). */
  currentTime: number;
}

export interface WatchdogState {
  /** Inizio del periodo di stallo corrente (ms) o null se non in stallo. */
  stallStartedAt: number | null;
  /** Ultimo `currentTime` osservato in avanzamento. */
  lastCurrentTime: number;
  /** Ultimo istante in cui `currentTime` è avanzato (ms) o null. */
  lastProgressAt: number | null;
  /** Tentativi di recupero già eseguiti in questo stallo: 0, 1 (soft), 2 (fallback). */
  recoveries: number;
  /** Istante dell'ultimo recupero eseguito (ms) o null. */
  lastRecoveryAt: number | null;
  /** Periodi di stallo rilevati in questa sessione (contatore diagnostica). */
  stallsDetected: number;
  /** Il periodo di stallo corrente è già stato contato in `stallsDetected`. */
  stallCounted: boolean;
}

export function createWatchdogState(initialCurrentTime: number = 0): WatchdogState {
  return {
    stallStartedAt: null,
    lastCurrentTime: initialCurrentTime,
    lastProgressAt: null,
    recoveries: 0,
    lastRecoveryAt: null,
    stallsDetected: 0,
    stallCounted: false,
  };
}

/** Il video è entrato in buffering (`waiting`): marca l'inizio dello stallo se non già marcato. */
export function watchdogOnWaiting(state: WatchdogState, now: number): void {
  if (state.stallStartedAt === null) {
    state.stallStartedAt = now;
  }
}

/** Il video ha ripreso (`playing`): lo stallo è finito, il conteggio riparte da zero. */
export function watchdogOnPlaying(state: WatchdogState, now: number, currentTime: number): void {
  state.stallStartedAt = null;
  state.stallCounted = false;
  // La ripresa chiude il periodo di stallo: un eventuale stallo successivo
  // ricomincia dal recupero soft, non dal fallback.
  state.recoveries = 0;
  state.lastRecoveryAt = null;
  state.lastCurrentTime = currentTime;
  state.lastProgressAt = now;
}

/** `currentTime` è avanzato: la riproduzione progredisce, niente stallo. */
export function watchdogOnProgress(state: WatchdogState, now: number, currentTime: number): void {
  if (currentTime > state.lastCurrentTime) {
    state.lastCurrentTime = currentTime;
    state.lastProgressAt = now;
    state.stallStartedAt = null;
    state.stallCounted = false;
    state.recoveries = 0;
    state.lastRecoveryAt = null;
  }
}

/**
 * Decide cosa fare a un tick del watchdog. Restituisce l'azione e aggiorna
 * lo stato (inizio stallo, conteggio del periodo, avanzamento osservato).
 *
 * - Pausa / seek / fine / cambio canale: nessuna azione, orologio azzerato.
 * - Avanzamento di `currentTime`: nessuna azione, orologio azzerato.
 * - Stallo oltre soglia, nessun recupero ancora fatto: `soft-recovery`.
 * - Stallo che persiste per un'altra soglia intera dopo il recupero soft:
 *   `fallback-recovery`.
 * - Dopo il recupero fallback (o stallo già contato senza recuperi rimasti):
 *   `none` — nessun altro tentativo automatico su questo stallo.
 */
export function evaluateWatchdog(state: WatchdogState, snap: WatchdogSnapshot): WatchdogAction {
  // Cambio canale / ricarica in corso: non agire, ma non toccare lo
  // stato — la ricarica in corso È il recupero (o il nuovo canale, il
  // cui stato viene azzerato dall'effect di lifecycle). Azzerare qui i
  // recuperi permetterebbe a un nuovo stallo dopo un reload di fallback
  // di ricominciare dal soft e ricaricare in loop senza intervento.
  if (snap.switching) {
    return 'none';
  }
  if (snap.paused || snap.seeking || snap.ended) {
    // Pausa volontaria / seek / fine chiudono il periodo di stallo:
    // alla ripresa l'orologio e i recuperi ripartono da zero.
    state.stallStartedAt = null;
    state.stallCounted = false;
    state.recoveries = 0;
    state.lastRecoveryAt = null;
    return 'none';
  }
  if (snap.currentTime > state.lastCurrentTime) {
    state.lastCurrentTime = snap.currentTime;
    state.lastProgressAt = snap.now;
    state.stallStartedAt = null;
    state.stallCounted = false;
    state.recoveries = 0;
    state.lastRecoveryAt = null;
    return 'none';
  }
  if (state.stallStartedAt === null) {
    state.stallStartedAt = snap.now;
    return 'none';
  }
  const stalledFor = snap.now - state.stallStartedAt;
  if (stalledFor < STALL_THRESHOLD_MS) {
    return 'none';
  }
  // Stallo confermato: conta il periodo una sola volta, anche se poi non
  // restano recuperi da tentare (il contatore dice "quanti stalli", non
  // "quanti recuperi").
  if (!state.stallCounted) {
    state.stallsDetected += 1;
    state.stallCounted = true;
  }
  if (state.recoveries === 0) {
    return 'soft-recovery';
  }
  if (
    state.recoveries === 1 &&
    state.lastRecoveryAt !== null &&
    snap.now - state.lastRecoveryAt >= STALL_THRESHOLD_MS
  ) {
    return 'fallback-recovery';
  }
  return 'none';
}

/**
 * Registra un tentativo di recupero appena eseguito. Il periodo di stallo
 * continua: l'orologio riparte dal recupero, così il livello successivo
 * scatta dopo un'altra soglia intera di stallo persistente.
 */
export function watchdogOnRecovery(state: WatchdogState, now: number): void {
  state.recoveries += 1;
  state.lastRecoveryAt = now;
  state.stallStartedAt = now;
}

/** true se un errore terminale ha ancora diritto al retry automatico (al massimo 1 per sessione di caricamento). */
export function shouldAutoRetryTerminalError(autoRetryUsed: boolean): boolean {
  return !autoRetryUsed;
}
