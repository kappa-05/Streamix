import {
  createInitialPlaybackQualityStats,
  formatDroppedRatio,
  formatPlaybackQualityFrames,
  type PlaybackQualityStats,
} from './playbackQuality';

export type PlayerEngine = 'HLS.js' | 'MPEG-TS' | 'HTML5' | 'Sconosciuto';

export type PlayerStatus =
  | 'In avvio'
  | 'In riproduzione'
  | 'In pausa'
  | 'Buffering'
  | 'Errore'
  | 'Fermato';

export interface PlayerDiagnostics {
  engine: PlayerEngine;
  status: PlayerStatus;
  startupTimeMs: number | null;
  bufferingEvents: number;
  bufferingTimeMs: number;
  fallbackAttempts: number;
  /** Periodi di stallo rilevati dal watchdog (Fase 3, Blocco 4). */
  stallsDetected: number;
  /** Retry automatici eseguiti dopo errori terminali (Fase 3, Blocco 4). */
  autoRetries: number;
  /** Frame video persi/totali da `getVideoPlaybackQuality()` (Fase 3, Blocco 8). */
  playbackQuality: PlaybackQualityStats;
  errors: string[];
  sessionStartedAt: number | null;
}

export const createInitialDiagnostics = (): PlayerDiagnostics => ({
  engine: 'Sconosciuto',
  status: 'In avvio',
  startupTimeMs: null,
  bufferingEvents: 0,
  bufferingTimeMs: 0,
  fallbackAttempts: 0,
  stallsDetected: 0,
  autoRetries: 0,
  playbackQuality: createInitialPlaybackQualityStats(),
  errors: [],
  sessionStartedAt: null,
});

export const sanitizePlayerDiagnosticMessage = (message: string): string => message
  .replace(/https?:\/\/[^\s]+/gi, '[URL rimosso]')
  .replace(/([?&](?:token|username|password|auth|authorization|key)=)[^&\s]+/gi, '$1[redatto]');

const formatDuration = (milliseconds: number): string => {
  const totalSeconds = Math.floor(milliseconds / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return minutes > 0
    ? `${minutes} min ${seconds} sec`
    : `${seconds} sec`;
};

export const formatPlayerDiagnostics = (
  diagnostics: PlayerDiagnostics
): string => {
  const startup = diagnostics.startupTimeMs === null
    ? 'Non disponibile'
    : `${(diagnostics.startupTimeMs / 1000).toFixed(2)} sec`;

  const errors = diagnostics.errors.length > 0
    ? diagnostics.errors.map((error, index) => `${index + 1}. ${sanitizePlayerDiagnosticMessage(error)}`).join('\n')
    : 'Nessun errore registrato';

  return [
    'STREAMIX - DIAGNOSTICA PLAYER',
    '--------------------------------',
    `Motore: ${diagnostics.engine}`,
    `Stato: ${diagnostics.status}`,
    `Tempo di avvio: ${startup}`,
    `Eventi di buffering: ${diagnostics.bufferingEvents}`,
    `Tempo totale di buffering: ${formatDuration(diagnostics.bufferingTimeMs)}`,
    `Tentativi di fallback: ${diagnostics.fallbackAttempts}`,
    `Stalli rilevati (watchdog): ${diagnostics.stallsDetected}`,
    `Retry automatici: ${diagnostics.autoRetries}`,
    `Frame video persi: ${diagnostics.playbackQuality.supported
      ? `${formatPlaybackQualityFrames(diagnostics.playbackQuality)} (${formatDroppedRatio(diagnostics.playbackQuality.droppedRatio)})`
      : 'non disponibile (API non supportata)'}`,
    '',
    'ERRORI:',
    errors,
  ].join('\n');
};
