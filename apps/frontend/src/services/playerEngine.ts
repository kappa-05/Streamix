import type { MediaTrack, QualityLevel } from '../types';

// Logica pura di scelta del motore e di mappatura delle tracce/livelli
// HLS (Fase 3, Blocco 7 — consolidamento suite test player). Queste
// decisioni vivevano inline in `usePlayerCore.loadStream`: l'URL e
// l'estensione dello stream decidono il motore, i livelli HLS e le
// tracce audio diventano le liste mostrate in UI. L'istanziazione dei
// motori (Hls.js, mpegts.js, video HTML5) resta nel hook: qui non ci
// sono DOM, timer né istanze di motori — solo stringhe e oggetti.

export type PlayerEngineChoice = 'hls' | 'mpegts' | 'html5';

export interface EngineSupport {
  hlsSupported: boolean;
  mpegtsSupported: boolean;
}

// Percorso (minuscolo) di un URL, come lo calcola `usePlayerCore`:
// pathname dell'URL, o l'URL intero minuscolo se non è parsabile.
function urlPathLower(rawUrl: string): string {
  const clean = (rawUrl || '').toLowerCase();
  try {
    return new URL(rawUrl, 'http://localhost').pathname.toLowerCase();
  } catch {
    return clean;
  }
}

/**
 * true se l'URL è un flusso HLS: termina con `.m3u8` oppure passa
 * dalla pipeline HLS del backend (`/api/hls/`).
 */
export function isHlsUrl(targetUrl: string): boolean {
  const path = urlPathLower(targetUrl);
  return path.endsWith('.m3u8') || path.includes('/api/hls/');
}

/**
 * true se l'URL è un flusso MPEG-TS: termina con `.ts`, passa dal
 * live_transcode, oppure non è un `.m3u8` e l'estensione dichiarata
 * dello stream è `ts`.
 */
export function isTsUrl(targetUrl: string, streamExtension?: string): boolean {
  const path = urlPathLower(targetUrl);
  return (
    path.endsWith('.ts') ||
    path.includes('/api/live_transcode') ||
    (!path.endsWith('.m3u8') && streamExtension === 'ts')
  );
}

/**
 * Scelta del motore di riproduzione per un URL. L'ordine è quello del
 * hook: HLS prima, poi MPEG-TS, poi HTML5 diretto. Un motore è scelto
 * solo se la libreria è supportata in questo browser: un `.m3u8` senza
 * Hls.js supportato cade in HTML5 (HLS nativo Safari), un `.ts` senza
 * mpegts supportato cade in HTML5. URL `.m3u8` con estensione `ts`:
 * vince HLS (è anche `.m3u8`, quindi non è un TS puro).
 */
export function resolvePlayerEngine(
  targetUrl: string,
  streamExtension: string | undefined,
  support: EngineSupport
): PlayerEngineChoice {
  if (isHlsUrl(targetUrl) && support.hlsSupported) return 'hls';
  if (isTsUrl(targetUrl, streamExtension) && support.mpegtsSupported) return 'mpegts';
  return 'html5';
}

/** Forma minima di `PlayingStream` che serve alla rilevazione live. */
export interface LiveStreamLike {
  type?: string;
  rawItem?: { container_extension?: string } | null;
}

/**
 * true se lo stream è un live TV: tipo `live`, oppure tipo diverso da
 * `vod`/`series` senza estensione contenitore dichiarata (i live non
 * hanno `container_extension`, i VOD/serie sì). `null` → false.
 */
export function isLiveStream(stream: LiveStreamLike | null | undefined): boolean {
  if (!stream) return false;
  return (
    stream.type === 'live' ||
    (!stream.rawItem?.container_extension && stream.type !== 'vod' && stream.type !== 'series')
  );
}

/** Forma minima di un livello HLS.js (`hls.levels`). */
export interface HlsLevelLike {
  height?: number;
  width?: number;
  bitrate?: number;
}

/**
 * Mappa i livelli HLS.js nei livelli di qualità mostrati in UI: id =
 * indice del livello, etichetta `1080p` se c'è l'altezza, altrimenti
 * bitrate in kbps. Lista assente → lista vuota.
 */
export function mapHlsQualityLevels(levels: HlsLevelLike[] | null | undefined): QualityLevel[] {
  if (!levels || levels.length === 0) return [];
  return levels.map((lvl, idx) => ({
    id: idx,
    label: lvl.height ? `${lvl.height}p` : `${Math.round(lvl.bitrate! / 1000)} kbps`,
    height: lvl.height,
    width: lvl.width,
    bitrate: lvl.bitrate,
  }));
}

/** Forma minima di una traccia audio HLS.js (`hls.audioTracks`). */
export interface HlsAudioTrackLike {
  name?: string;
  lang?: string;
}

/**
 * Mappa le tracce audio HLS.js nella lista mostrata in UI: id = indice
 * della traccia, etichetta da nome o lingua, attiva solo la traccia
 * selezionata. Lista assente → lista vuota.
 */
export function mapHlsAudioTracks(
  tracks: HlsAudioTrackLike[] | null | undefined,
  activeIdx: number
): MediaTrack[] {
  if (!tracks || tracks.length === 0) return [];
  return tracks.map((t, idx) => ({
    id: idx,
    label: t.name || t.lang || `Traccia ${idx + 1}`,
    language: t.lang || '',
    active: idx === activeIdx,
    kind: 'audio' as const,
  }));
}
