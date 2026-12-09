import { describe, expect, it } from 'vitest';
import {
  accumulatePlaybackQualityStats,
  computeDroppedRatio,
  createInitialPlaybackQualityStats,
  formatDroppedRatio,
  formatPlaybackQualityFrames,
} from './playbackQuality';

describe('computeDroppedRatio', () => {
  it('0 frame totali → null (non NaN, non 0)', () => {
    expect(computeDroppedRatio(0, 0)).toBeNull();
    expect(computeDroppedRatio(5, 0)).toBeNull();
    expect(computeDroppedRatio(5, -10)).toBeNull();
    expect(computeDroppedRatio(5, Number.NaN)).toBeNull();
  });
  it('rapporto corretto', () => {
    expect(computeDroppedRatio(0, 1000)).toBe(0);
    expect(computeDroppedRatio(5, 100)).toBe(0.05);
    expect(computeDroppedRatio(1, 3)).toBeCloseTo(1 / 3, 10);
  });
  it('valori anomali clampati in [0, 1]', () => {
    expect(computeDroppedRatio(-3, 100)).toBe(0);
    expect(computeDroppedRatio(150, 100)).toBe(1);
    expect(computeDroppedRatio(Number.NaN, 100)).toBe(0);
  });
});

describe('accumulatePlaybackQualityStats', () => {
  it('stato iniziale: non supportato, zero campioni, rapporto null', () => {
    const s = createInitialPlaybackQualityStats();
    expect(s.supported).toBe(false);
    expect(s.samples).toBe(0);
    expect(s.droppedVideoFrames).toBe(0);
    expect(s.totalVideoFrames).toBe(0);
    expect(s.droppedRatio).toBeNull();
  });
  it('primo campione → totali del campione, rapporto calcolato', () => {
    const s = accumulatePlaybackQualityStats(createInitialPlaybackQualityStats(), { droppedVideoFrames: 2, totalVideoFrames: 1000 });
    expect(s.supported).toBe(true);
    expect(s.samples).toBe(1);
    expect(s.droppedVideoFrames).toBe(2);
    expect(s.totalVideoFrames).toBe(1000);
    expect(s.droppedRatio).toBe(0.002);
  });
  it('campioni multipli → somma dei delta, rapporto aggregato', () => {
    let s = createInitialPlaybackQualityStats();
    s = accumulatePlaybackQualityStats(s, { droppedVideoFrames: 0, totalVideoFrames: 1000 });
    s = accumulatePlaybackQualityStats(s, { droppedVideoFrames: 2, totalVideoFrames: 2000 });
    s = accumulatePlaybackQualityStats(s, { droppedVideoFrames: 2, totalVideoFrames: 3000 });
    expect(s.samples).toBe(3);
    expect(s.droppedVideoFrames).toBe(2);
    expect(s.totalVideoFrames).toBe(3000);
    expect(s.droppedRatio).toBeCloseTo(2 / 3000, 10);
  });
  it('contatori che ripartono da zero (elemento sostituito) → aggregato riparte dal campione', () => {
    let s = createInitialPlaybackQualityStats();
    s = accumulatePlaybackQualityStats(s, { droppedVideoFrames: 10, totalVideoFrames: 5000 });
    s = accumulatePlaybackQualityStats(s, { droppedVideoFrames: 1, totalVideoFrames: 800 });
    expect(s.samples).toBe(2);
    expect(s.droppedVideoFrames).toBe(1);
    expect(s.totalVideoFrames).toBe(800);
    expect(s.droppedRatio).toBeCloseTo(1 / 800, 10);
  });
  it('campione identico al precedente → delta 0, campioni incrementati', () => {
    let s = accumulatePlaybackQualityStats(createInitialPlaybackQualityStats(), { droppedVideoFrames: 3, totalVideoFrames: 1500 });
    s = accumulatePlaybackQualityStats(s, { droppedVideoFrames: 3, totalVideoFrames: 1500 });
    expect(s.droppedVideoFrames).toBe(3);
    expect(s.totalVideoFrames).toBe(1500);
    expect(s.samples).toBe(2);
  });
  it('valori non numerici o negativi → trattati come 0', () => {
    const s = accumulatePlaybackQualityStats(createInitialPlaybackQualityStats(), { droppedVideoFrames: Number.NaN, totalVideoFrames: -5 });
    expect(s.supported).toBe(true);
    expect(s.droppedVideoFrames).toBe(0);
    expect(s.totalVideoFrames).toBe(0);
    expect(s.droppedRatio).toBeNull();
  });
});

describe('formattazione', () => {
  it('frame persi/totali: "—" se non supportato', () => {
    expect(formatPlaybackQualityFrames(createInitialPlaybackQualityStats())).toBe('—');
    const s = accumulatePlaybackQualityStats(createInitialPlaybackQualityStats(), { droppedVideoFrames: 12, totalVideoFrames: 45000 });
    expect(formatPlaybackQualityFrames(s)).toBe('12 / 45000');
  });
  it('rapporto: "—" se null, percentuale a 2 decimali', () => {
    expect(formatDroppedRatio(null)).toBe('—');
    expect(formatDroppedRatio(0)).toBe('0.00%');
    expect(formatDroppedRatio(0.0003)).toBe('0.03%');
  });
});
