// Logica pura del "Torna alla diretta" (Fase 3, Blocco 6).
//
// Per un live la posizione "dietro la diretta" si misura confrontando
// `currentTime` con il bordo live disponibile:
// - HLS.js: `hls.liveSyncPosition` (la posizione di sync canonica);
// - HLS nativo (Safari) e HLS.js: fine dell'intervallo `seekable`;
// - live TS (mpegts.js / MSE): fine dell'intervallo `buffered`
//   (il buffer continua a riempirsi anche in pausa, quindi il bordo
//   avanza mentre `currentTime` resta fermo).
//
// La prima sorgente valida in quest'ordine vince: `liveSyncPosition`
// è la più autorevole perché tiene già conto della latenza della
// playlist, `seekable` e `buffered` sono ripieghi. Se nessuna sorgente
// è misurabile, il ritardo è sconosciuto (null) e il pulsante
// "Diretta" resta nascosto: mai mostrare un controllo che non può
// funzionare.

export interface LiveEdgeInput {
  currentTime: number;
  hlsLiveSyncPosition?: number | null;
  seekableEnd?: number | null;
  bufferedEnd?: number | null;
}

/** Ritardo oltre il quale il player è "dietro la diretta". */
export const LIVE_BEHIND_THRESHOLD_SECONDS = 10;

/** Margine di sicurezza dal bordo: il salto atterra 1 s prima del
 *  bordo per non restare incollati all'ultimo frammento. */
export const LIVE_EDGE_SAFETY_MARGIN_SECONDS = 1;

function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Bordo live: prima posizione valida tra liveSyncPosition HLS.js,
 * fine seekable e fine buffered. `null` se nessuna è misurabile.
 */
export function resolveLiveEdge(input: LiveEdgeInput): number | null {
  return (
    finiteOrNull(input.hlsLiveSyncPosition) ??
    finiteOrNull(input.seekableEnd) ??
    finiteOrNull(input.bufferedEnd)
  );
}

/**
 * Ritardo dalla diretta in secondi (bordo meno posizione corrente).
 * `null` se il bordo non è misurabile. Mai negativo: se la posizione
 * è oltre il bordo misurato, il ritardo è 0.
 */
export function computeLiveBehindSeconds(input: LiveEdgeInput): number | null {
  const edge = resolveLiveEdge(input);
  if (edge === null) return null;
  return Math.max(0, edge - input.currentTime);
}

/**
 * Vero se il ritardo supera la soglia: il pulsante "Diretta" va
 * mostrato. Soglia esclusiva: esattamente 10 s non basta.
 */
export function isBehindLive(
  behindSeconds: number | null,
  thresholdSeconds: number = LIVE_BEHIND_THRESHOLD_SECONDS
): boolean {
  return behindSeconds !== null && behindSeconds > thresholdSeconds;
}

/**
 * Punto a cui saltare per tornare alla diretta: bordo meno il
 * margine di sicurezza, mai sotto 0.
 */
export function liveEdgeSeekTarget(edge: number): number {
  return Math.max(0, edge - LIVE_EDGE_SAFETY_MARGIN_SECONDS);
}
