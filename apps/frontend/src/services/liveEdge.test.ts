import { describe, it, expect } from 'vitest';
import {
  LIVE_BEHIND_THRESHOLD_SECONDS,
  computeLiveBehindSeconds,
  isBehindLive,
  liveEdgeSeekTarget,
  resolveLiveEdge
} from './liveEdge';

describe('resolveLiveEdge', () => {
  it('preferisce liveSyncPosition HLS.js a seekable e buffered', () => {
    expect(
      resolveLiveEdge({ currentTime: 10, hlsLiveSyncPosition: 100, seekableEnd: 102, bufferedEnd: 101 })
    ).toBe(100);
  });

  it('usa la fine seekable quando non c’è liveSyncPosition', () => {
    expect(resolveLiveEdge({ currentTime: 10, seekableEnd: 55 })).toBe(55);
  });

  it('usa la fine buffered (live TS / MSE) quando non c’è altro', () => {
    expect(resolveLiveEdge({ currentTime: 10, bufferedEnd: 40 })).toBe(40);
  });

  it('restituisce null quando nessuna sorgente è misurabile', () => {
    expect(resolveLiveEdge({ currentTime: 10 })).toBe(null);
    expect(
      resolveLiveEdge({ currentTime: 10, hlsLiveSyncPosition: null, seekableEnd: null, bufferedEnd: null })
    ).toBe(null);
  });

  it('ignora valori non finiti (NaN, Infinity)', () => {
    expect(
      resolveLiveEdge({ currentTime: 10, hlsLiveSyncPosition: NaN, seekableEnd: Infinity, bufferedEnd: 30 })
    ).toBe(30);
    expect(resolveLiveEdge({ currentTime: 10, bufferedEnd: NaN })).toBe(null);
  });
});

describe('computeLiveBehindSeconds', () => {
  it('è bordo meno posizione corrente', () => {
    expect(computeLiveBehindSeconds({ currentTime: 90, bufferedEnd: 105 })).toBe(15);
  });

  it('restituisce null quando il bordo non è misurabile', () => {
    expect(computeLiveBehindSeconds({ currentTime: 90 })).toBe(null);
  });

  it('non è mai negativo (posizione oltre il bordo misurato)', () => {
    expect(computeLiveBehindSeconds({ currentTime: 110, bufferedEnd: 105 })).toBe(0);
  });
});

describe('isBehindLive', () => {
  it('soglia predefinita di 10 s', () => {
    expect(LIVE_BEHIND_THRESHOLD_SECONDS).toBe(10);
    expect(isBehindLive(9.9)).toBe(false);
    expect(isBehindLive(10)).toBe(false);
    expect(isBehindLive(10.01)).toBe(true);
    expect(isBehindLive(30)).toBe(true);
  });

  it('null (bordo sconosciuto) non è mai dietro la diretta', () => {
    expect(isBehindLive(null)).toBe(false);
  });

  it('accetta una soglia personalizzata', () => {
    expect(isBehindLive(5, 4)).toBe(true);
    expect(isBehindLive(5, 6)).toBe(false);
  });
});

describe('liveEdgeSeekTarget', () => {
  it('atterra 1 s prima del bordo', () => {
    expect(liveEdgeSeekTarget(30)).toBe(29);
  });

  it('non scende sotto 0', () => {
    expect(liveEdgeSeekTarget(0.5)).toBe(0);
  });
});
