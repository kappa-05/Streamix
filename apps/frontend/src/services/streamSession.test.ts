import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createStreamSessionGuard } from './streamSession';

describe('createStreamSessionGuard', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('esegue il callback programmato quando la sessione è ancora corrente', () => {
    const guard = createStreamSessionGuard();
    const fn = vi.fn();
    guard.schedule(fn, 250);
    vi.advanceTimersByTime(249);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('ignora il callback se la sessione cambia prima dello scadere (cambio canale)', () => {
    const guard = createStreamSessionGuard();
    const fn = vi.fn();
    guard.schedule(fn, 250);
    vi.advanceTimersByTime(100);
    guard.bump(); // cambio canale: la sessione del vecchio canale è invalidata
    vi.advanceTimersByTime(1000);
    expect(fn).not.toHaveBeenCalled();
  });

  it('ignora il callback dopo clear()', () => {
    const guard = createStreamSessionGuard();
    const fn = vi.fn();
    guard.schedule(fn, 200);
    guard.clear();
    vi.advanceTimersByTime(1000);
    expect(fn).not.toHaveBeenCalled();
  });

  it('isCurrent distingue il token corrente da quello vecchio', () => {
    const guard = createStreamSessionGuard();
    const first = guard.token;
    expect(guard.isCurrent(first)).toBe(true);
    expect(guard.isCurrent(first + 1)).toBe(false);
    const second = guard.bump();
    expect(second).toBe(first + 1);
    expect(guard.isCurrent(first)).toBe(false);
    expect(guard.isCurrent(second)).toBe(true);
  });

  it('bump invalida tutti i timeout pendenti, i nuovi timeout usano la nuova sessione', () => {
    const guard = createStreamSessionGuard();
    const old1 = vi.fn();
    const old2 = vi.fn();
    const fresh = vi.fn();
    guard.schedule(old1, 200);
    guard.schedule(old2, 300);
    guard.bump();
    guard.schedule(fresh, 200);
    vi.advanceTimersByTime(1000);
    expect(old1).not.toHaveBeenCalled();
    expect(old2).not.toHaveBeenCalled();
    expect(fresh).toHaveBeenCalledTimes(1);
  });

  it('un timeout a 0 ms resta protetto: cambio canale immediato lo cancella', () => {
    const guard = createStreamSessionGuard();
    const fn = vi.fn();
    guard.schedule(fn, 0);
    guard.bump();
    vi.advanceTimersByTime(0);
    expect(fn).not.toHaveBeenCalled();
  });

  it('scenario selezione traccia: token catturato prima di un await, dopo il cambio canale il caricamento va ignorato', async () => {
    const guard = createStreamSessionGuard();
    // handleSelectAudioTrack cattura il token, poi fa await fetch(master).
    const captured = guard.token;
    // Nel frattempo l'utente cambia canale: bump.
    guard.bump();
    // Dopo l'await, la guardia dice che la sessione non è più corrente.
    expect(guard.isCurrent(captured)).toBe(false);
  });

  it('scenario selezione traccia: senza cambio canale il caricamento procede', () => {
    const guard = createStreamSessionGuard();
    const captured = guard.token;
    expect(guard.isCurrent(captured)).toBe(true);
  });

  it('più bump consecutivi mantengono coerente il token corrente', () => {
    const guard = createStreamSessionGuard();
    const tokens = [guard.token, guard.bump(), guard.bump(), guard.bump()];
    expect(new Set(tokens).size).toBe(tokens.length);
    expect(guard.isCurrent(tokens[tokens.length - 1])).toBe(true);
    tokens.slice(0, -1).forEach((t) => expect(guard.isCurrent(t)).toBe(false));
  });
});
