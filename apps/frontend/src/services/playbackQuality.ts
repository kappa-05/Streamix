// Qualità di riproduzione video — frame persi/totali (Fase 3, Blocco 8).
//
// `HTMLVideoElement.getVideoPlaybackQuality()` restituisce contatori
// CUMULATIVI dall'istanza del video element: `droppedVideoFrames` e
// `totalVideoFrames`. Questa logica pura aggrega i campioni letti a
// intervalli regolari durante la riproduzione: somma i delta tra
// campioni consecutivi (così un reset dei contatori — elemento video
// sostituito — non gonfia i totali) e calcola il rapporto persi/totali.
// Non dipende da React, DOM o timer: il campionamento vive in
// `usePlayerCore`, che tiene le statistiche in un ref e le sincronizza
// nella diagnostica solo quando l'utente apre la modale (niente
// ri-render del player a ogni campione).

// Intervallo di campionamento in `usePlayerCore`: 10 s, solo durante la
// riproduzione. Leggere i contatori costa quasi niente (una chiamata
// sincrona); 10 s sono abbastanza frequenti da cogliere un calo di
// fluidità e abbastanza radi da non disturbare la riproduzione.
export const PLAYBACK_QUALITY_SAMPLE_INTERVAL_MS = 10_000;

export interface VideoPlaybackQualitySample {
  droppedVideoFrames: number;
  totalVideoFrames: number;
}

export interface PlaybackQualityStats {
  /** L'API `getVideoPlaybackQuality` era disponibile in almeno un campione. */
  supported: boolean;
  /** Numero di campioni aggregati. */
  samples: number;
  /** Frame persi cumulati (somma dei delta tra campioni). */
  droppedVideoFrames: number;
  /** Frame totali cumulati (somma dei delta tra campioni). */
  totalVideoFrames: number;
  /** Rapporto persi/totali (0..1); null quando non ci sono frame totali. */
  droppedRatio: number | null;
  /** Ultimi contatori letti (per calcolare il delta del prossimo campione). */
  lastDroppedVideoFrames: number;
  lastTotalVideoFrames: number;
}

export const createInitialPlaybackQualityStats = (): PlaybackQualityStats => ({
  supported: false,
  samples: 0,
  droppedVideoFrames: 0,
  totalVideoFrames: 0,
  droppedRatio: null,
  lastDroppedVideoFrames: 0,
  lastTotalVideoFrames: 0,
});

/** Rapporto frame persi / frame totali (0..1); null se non misurabile. */
export const computeDroppedRatio = (droppedVideoFrames: number, totalVideoFrames: number): number | null => {
  if (!Number.isFinite(totalVideoFrames) || totalVideoFrames <= 0) return null;
  const dropped = Number.isFinite(droppedVideoFrames) ? Math.max(0, droppedVideoFrames) : 0;
  return Math.min(1, dropped / totalVideoFrames);
};

/**
 * Aggrega un nuovo campione. I contatori dell'API sono cumulativi: si
 * sommano solo i delta rispetto all'ultimo campione letto. Se i
 * contatori ripartono da zero (elemento video sostituito), l'aggregato
 * riparte dai valori del nuovo campione invece di sommare totali
 * incoerenti. Valori non numerici o negativi vengono ignorati (0).
 */
export const accumulatePlaybackQualityStats = (
  prev: PlaybackQualityStats,
  sample: VideoPlaybackQualitySample,
): PlaybackQualityStats => {
  const dropped = Number.isFinite(sample.droppedVideoFrames) ? Math.max(0, Math.floor(sample.droppedVideoFrames)) : 0;
  const total = Number.isFinite(sample.totalVideoFrames) ? Math.max(0, Math.floor(sample.totalVideoFrames)) : 0;

  // Reset dei contatori (elemento video sostituito): riparto dal campione.
  if (total < prev.lastTotalVideoFrames || dropped < prev.lastDroppedVideoFrames) {
    return {
      supported: true,
      samples: prev.samples + 1,
      droppedVideoFrames: dropped,
      totalVideoFrames: total,
      droppedRatio: computeDroppedRatio(dropped, total),
      lastDroppedVideoFrames: dropped,
      lastTotalVideoFrames: total,
    };
  }

  const droppedVideoFrames = prev.droppedVideoFrames + (dropped - prev.lastDroppedVideoFrames);
  const totalVideoFrames = prev.totalVideoFrames + (total - prev.lastTotalVideoFrames);
  return {
    supported: true,
    samples: prev.samples + 1,
    droppedVideoFrames,
    totalVideoFrames,
    droppedRatio: computeDroppedRatio(droppedVideoFrames, totalVideoFrames),
    lastDroppedVideoFrames: dropped,
    lastTotalVideoFrames: total,
  };
};

/** Etichetta "persi / totali" per la modale diagnostica. */
export const formatPlaybackQualityFrames = (stats: PlaybackQualityStats): string => {
  if (!stats.supported) return '—';
  return `${stats.droppedVideoFrames} / ${stats.totalVideoFrames}`;
};

/** Etichetta percentuale del rapporto persi/totali. */
export const formatDroppedRatio = (droppedRatio: number | null): string => {
  if (droppedRatio === null) return '—';
  return `${(droppedRatio * 100).toFixed(2)}%`;
};
