import { describe, it, expect } from 'vitest';
import {
  STALL_THRESHOLD_MS,
  AUTO_RETRY_DELAY_MS,
  MAX_AUTO_RETRIES,
  createWatchdogState,
  evaluateWatchdog,
  watchdogOnPlaying,
  watchdogOnProgress,
  watchdogOnRecovery,
  watchdogOnWaiting,
  shouldAutoRetryTerminalError,
  type WatchdogSnapshot,
} from './stallWatchdog';

const baseSnap = (overrides: Partial<WatchdogSnapshot> = {}): WatchdogSnapshot => ({
  now: 0,
  paused: false,
  seeking: false,
  ended: false,
  switching: false,
  currentTime: 10,
  ...overrides,
});

describe('stallWatchdog', () => {
  it('nessuno stallo mentre currentTime avanza', () => {
    const state = createWatchdogState(10);
    expect(evaluateWatchdog(state, baseSnap({ now: 0, currentTime: 10 }))).toBe('none');
    expect(evaluateWatchdog(state, baseSnap({ now: 5000, currentTime: 15 }))).toBe('none');
    expect(evaluateWatchdog(state, baseSnap({ now: 10000, currentTime: 20 }))).toBe('none');
    expect(state.stallsDetected).toBe(0);
    expect(state.stallStartedAt).toBeNull();
  });

  it('stallo oltre soglia -> soft-recovery (e conta il periodo una sola volta)', () => {
    const state = createWatchdogState(10);
    watchdogOnWaiting(state, 1000);
    // Sotto soglia: niente.
    expect(evaluateWatchdog(state, baseSnap({ now: 1000 + STALL_THRESHOLD_MS - 1, currentTime: 10 }))).toBe('none');
    expect(state.stallsDetected).toBe(0);
    // A soglia: recupero soft + conteggio.
    expect(evaluateWatchdog(state, baseSnap({ now: 1000 + STALL_THRESHOLD_MS, currentTime: 10 }))).toBe('soft-recovery');
    expect(state.stallsDetected).toBe(1);
    // Tick successivi prima del recupero registrato: ancora soft, senza ricontare.
    expect(evaluateWatchdog(state, baseSnap({ now: 1000 + STALL_THRESHOLD_MS + 5000, currentTime: 10 }))).toBe('soft-recovery');
    expect(state.stallsDetected).toBe(1);
  });

  it('dopo il recupero soft, stallo persistente -> fallback-recovery dopo un\'altra soglia', () => {
    const state = createWatchdogState(10);
    watchdogOnWaiting(state, 0);
    expect(evaluateWatchdog(state, baseSnap({ now: STALL_THRESHOLD_MS, currentTime: 10 }))).toBe('soft-recovery');
    watchdogOnRecovery(state, STALL_THRESHOLD_MS);
    // Subito dopo il recupero: niente (orologio ripartito).
    expect(evaluateWatchdog(state, baseSnap({ now: STALL_THRESHOLD_MS + 1000, currentTime: 10 }))).toBe('none');
    // Sotto la seconda soglia: niente.
    expect(evaluateWatchdog(state, baseSnap({ now: 2 * STALL_THRESHOLD_MS - 1, currentTime: 10 }))).toBe('none');
    // A soglia dal recupero: fallback.
    expect(evaluateWatchdog(state, baseSnap({ now: 2 * STALL_THRESHOLD_MS, currentTime: 10 }))).toBe('fallback-recovery');
    // Stesso periodo di stallo: contato una sola volta.
    expect(state.stallsDetected).toBe(1);
  });

  it('dopo il recupero fallback, stallo persistente -> nessuna azione (niente loop)', () => {
    const state = createWatchdogState(10);
    watchdogOnWaiting(state, 0);
    evaluateWatchdog(state, baseSnap({ now: STALL_THRESHOLD_MS, currentTime: 10 }));
    watchdogOnRecovery(state, STALL_THRESHOLD_MS);
    evaluateWatchdog(state, baseSnap({ now: 2 * STALL_THRESHOLD_MS, currentTime: 10 }));
    watchdogOnRecovery(state, 2 * STALL_THRESHOLD_MS);
    expect(evaluateWatchdog(state, baseSnap({ now: 3 * STALL_THRESHOLD_MS, currentTime: 10 }))).toBe('none');
    expect(evaluateWatchdog(state, baseSnap({ now: 10 * STALL_THRESHOLD_MS, currentTime: 10 }))).toBe('none');
    expect(state.stallsDetected).toBe(1);
  });

  it('pausa volontaria: nessuna azione e orologio azzerato', () => {
    const state = createWatchdogState(10);
    watchdogOnWaiting(state, 0);
    // In pausa per oltre la soglia: niente.
    expect(evaluateWatchdog(state, baseSnap({ now: 2 * STALL_THRESHOLD_MS, currentTime: 10, paused: true }))).toBe('none');
    expect(state.stallsDetected).toBe(0);
    // Alla ripresa lo stallo riparte da zero: servono altri 15 s interi.
    expect(evaluateWatchdog(state, baseSnap({ now: 2 * STALL_THRESHOLD_MS + 1000, currentTime: 10 }))).toBe('none');
    expect(evaluateWatchdog(state, baseSnap({ now: 2 * STALL_THRESHOLD_MS + 1000 + STALL_THRESHOLD_MS - 1, currentTime: 10 }))).toBe('none');
    expect(evaluateWatchdog(state, baseSnap({ now: 2 * STALL_THRESHOLD_MS + 1000 + STALL_THRESHOLD_MS, currentTime: 10 }))).toBe('soft-recovery');
  });

  it('seek, fine e cambio canale: nessuna azione', () => {
    const state = createWatchdogState(10);
    watchdogOnWaiting(state, 0);
    expect(evaluateWatchdog(state, baseSnap({ now: 5 * STALL_THRESHOLD_MS, currentTime: 10, seeking: true }))).toBe('none');
    expect(evaluateWatchdog(state, baseSnap({ now: 5 * STALL_THRESHOLD_MS, currentTime: 10, ended: true }))).toBe('none');
    expect(evaluateWatchdog(state, baseSnap({ now: 5 * STALL_THRESHOLD_MS, currentTime: 10, switching: true }))).toBe('none');
    expect(state.stallsDetected).toBe(0);
    expect(state.stallStartedAt).toBeNull();
  });

  it('ripresa (playing) azzera lo stallo e i recuperi', () => {
    const state = createWatchdogState(10);
    watchdogOnWaiting(state, 0);
    expect(evaluateWatchdog(state, baseSnap({ now: STALL_THRESHOLD_MS, currentTime: 10 }))).toBe('soft-recovery');
    watchdogOnRecovery(state, STALL_THRESHOLD_MS);
    // Il video riprende: lo stallo è finito e i recuperi si azzerano.
    watchdogOnPlaying(state, STALL_THRESHOLD_MS + 1000, 11);
    expect(state.stallStartedAt).toBeNull();
    expect(state.recoveries).toBe(0);
    // Un nuovo stallo dopo la ripresa ricomincia dal recupero soft (e conta un nuovo periodo).
    watchdogOnWaiting(state, STALL_THRESHOLD_MS + 2000);
    expect(evaluateWatchdog(state, baseSnap({ now: 2 * STALL_THRESHOLD_MS + 2000, currentTime: 11 }))).toBe('soft-recovery');
    expect(state.stallsDetected).toBe(2);
  });

  it('cambio canale in corso: nessuna azione e stato preservato (niente loop di reload)', () => {
    const state = createWatchdogState(10);
    watchdogOnWaiting(state, 0);
    expect(evaluateWatchdog(state, baseSnap({ now: STALL_THRESHOLD_MS, currentTime: 10 }))).toBe('soft-recovery');
    watchdogOnRecovery(state, STALL_THRESHOLD_MS);
    // Tick durante il reload di fallback: niente azione, ma i recuperi
    // restano 1, così il prossimo stallo va al fallback e non ricomincia
    // dal soft (altrimenti ricaricherebbe in loop da solo).
    expect(evaluateWatchdog(state, baseSnap({ now: STALL_THRESHOLD_MS + 1000, currentTime: 10, switching: true }))).toBe('none');
    expect(state.recoveries).toBe(1);
    expect(state.stallsDetected).toBe(1);
    // Stallo che persiste dopo il reload: scala al fallback, non al soft.
    expect(evaluateWatchdog(state, baseSnap({ now: 2 * STALL_THRESHOLD_MS, currentTime: 10 }))).toBe('fallback-recovery');
  });

  it('avanzamento di currentTime azzera lo stallo', () => {
    const state = createWatchdogState(10);
    watchdogOnWaiting(state, 0);
    expect(evaluateWatchdog(state, baseSnap({ now: STALL_THRESHOLD_MS - 1000, currentTime: 10 }))).toBe('none');
    watchdogOnProgress(state, STALL_THRESHOLD_MS, 12);
    expect(state.stallStartedAt).toBeNull();
    // Dopo l'avanzamento servono altri 15 s interi di fermo.
    expect(evaluateWatchdog(state, baseSnap({ now: STALL_THRESHOLD_MS + 1000, currentTime: 12 }))).toBe('none');
    expect(evaluateWatchdog(state, baseSnap({ now: 2 * STALL_THRESHOLD_MS, currentTime: 12 }))).toBe('none');
    expect(evaluateWatchdog(state, baseSnap({ now: 2 * STALL_THRESHOLD_MS + 1000, currentTime: 12 }))).toBe('soft-recovery');
  });

  it('lo stallo viene rilevato anche senza evento waiting (solo currentTime fermo)', () => {
    const state = createWatchdogState(10);
    // Primo tick: marca l'inizio dello stallo.
    expect(evaluateWatchdog(state, baseSnap({ now: 0, currentTime: 10 }))).toBe('none');
    expect(state.stallStartedAt).toBe(0);
    expect(evaluateWatchdog(state, baseSnap({ now: STALL_THRESHOLD_MS, currentTime: 10 }))).toBe('soft-recovery');
  });

  it('retry automatico dopo errore terminale: al massimo 1', () => {
    expect(MAX_AUTO_RETRIES).toBe(1);
    expect(AUTO_RETRY_DELAY_MS).toBe(2000);
    // Primo errore terminale: retry consentito.
    expect(shouldAutoRetryTerminalError(false)).toBe(true);
    // Secondo errore terminale consecutivo (retry già usato): niente.
    expect(shouldAutoRetryTerminalError(true)).toBe(false);
  });
});
