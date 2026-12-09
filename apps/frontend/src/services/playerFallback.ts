// Logica pura dei fallback e della classificazione degli errori del
// player (Fase 3, Blocco 7 — consolidamento suite test player). Queste
// decisioni vivevano inline in `usePlayerCore`: costruzione degli URL
// di ripiego (transcode, `h264=1`, `.ts` ↔ `.m3u8`, media playlist
// HLS) e scelta di cosa fare dopo un errore HLS/mpegts/HTML5 o uno
// stallo (watchdog). Qui non ci sono DOM, timer, istanze di motori né
// chiamate di rete: le funzioni prendono flag e URL e restituiscono
// un'azione; il hook esegue l'azione (reload, recovery, destroy,
// errore terminale).

/**
 * Aggiunge o sostituisce un parametro di query in un URL, preservando
 * gli altri parametri. URL non parsabile: accoda il parametro a mano.
 */
export function withQueryParam(rawUrl: string, key: string, value: string): string {
  try {
    const url = new URL(rawUrl, typeof window !== 'undefined' ? window.location.href : 'http://localhost');
    url.searchParams.set(key, value);
    return url.toString();
  } catch {
    const separator = rawUrl.includes('?') ? '&' : '?';
    return `${rawUrl}${separator}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
  }
}

/** true se l'URL forza già la transcodifica H.264 (`h264=1` o `force_h264=1`). */
export function hasH264Forced(url: string): boolean {
  return /[?&](?:h264|force_h264)=1(?:&|$)/i.test(url);
}

/** URL con la transcodifica H.264 forzata (`h264=1`, altri parametri preservati). */
export function addH264Fallback(url: string): string {
  return withQueryParam(url, 'h264', '1');
}

/**
 * Converte un URL `.m3u8` nel corrispondente `.ts` (stessa query):
 * `null` se l'URL non termina con `.m3u8` (niente da convertire).
 */
export function toTsUrl(url: string): string | null {
  const next = url.replace(/\.m3u8(\?.*)?$/i, '.ts$1');
  return next === url ? null : next;
}

/**
 * Converte un URL `.ts` nel corrispondente `.m3u8` (stessa query):
 * `null` se l'URL non termina con `.ts` (niente da convertire).
 */
export function toM3u8Url(url: string): string | null {
  const next = url.replace(/\.ts(\?.*)?$/i, '.m3u8$1');
  return next === url ? null : next;
}

/** true se l'URL è il master HLS del backend (`/api/hls/master.m3u8`). */
export function isBackendHlsMasterUrl(url: string): boolean {
  return url.includes('/api/hls/master.m3u8');
}

/** true se l'URL è una media playlist HLS del backend (`/api/hls/<sid>/(index|playlist).m3u8`). */
export function isBackendHlsMediaPlaylistUrl(url: string): boolean {
  return /\/api\/hls\/[^/?#]+\/(?:index|playlist)\.m3u8(?:[?#]|$)/i.test(url);
}

/**
 * Estrae l'URL della media playlist HLS dal testo di un master
 * (assoluto o relativo, risolto contro `baseUrl`): `null` se il
 * master non contiene nessuna media playlist.
 */
export function extractHlsMediaPlaylistUrl(masterText: string, baseUrl: string): string | null {
  const match = masterText.match(/(?:https?:\/\/[^\s]+)?\/api\/hls\/[^/\s"']+\/(?:index|playlist)\.m3u8/);
  if (!match) return null;
  try {
    return new URL(match[0], baseUrl).toString();
  } catch {
    return null;
  }
}

/**
 * true se il codec audio richiede la transcodifica AAC: il browser
 * non decodifica AC-3 / E-AC-3 / Dolby. Qualsiasi altro codec (AAC,
 * MP3, …) → false.
 */
export function needsAudioTranscode(audioCodec: string): boolean {
  return /ac-?3|e-?ac-?3|dolby/i.test(audioCodec || '');
}

/** Etichette italiane dei codici di errore dell'elemento video HTML5. */
export function html5ErrorLabel(code: number): string {
  const labels: Record<number, string> = {
    1: 'riproduzione interrotta',
    2: 'errore di rete',
    3: 'errore di decodifica',
    4: 'formato non supportato',
  };
  return labels[code] || 'errore sconosciuto';
}

// ---------------------------------------------------------------------------
// Errori HLS.js (valori letterali di `Hls.ErrorTypes` / `Hls.ErrorDetails`:
// il servizio non dipende da hls.js, il hook gli passa `data.type` e
// `data.details` come stringhe).
// ---------------------------------------------------------------------------

export const HLS_NETWORK_ERROR = 'networkError';
export const HLS_MEDIA_ERROR = 'mediaError';
export const HLS_MANIFEST_LOAD_ERROR = 'manifestLoadError';
export const HLS_MANIFEST_LOAD_TIMEOUT = 'manifestLoadTimeout';

const HLS_CONNECTION_LOST_MESSAGE = 'Connessione al flusso interrotta. Riprova la riproduzione.';

export interface HlsErrorInput {
  /** `data.type` dell'evento ERROR di hls.js (`networkError`, `mediaError`, …). */
  type: string;
  /** `data.details` dell'evento ERROR (`manifestLoadError`, …). */
  details: string;
  isLive: boolean;
  /** Percorso minuscolo dell'URL in riproduzione (come in `usePlayerCore`). */
  path: string;
  targetUrl: string;
  /** true se nel frattempo è partito un altro caricamento (cambio canale). */
  isSwitching: boolean;
  manifestReloadAttempted: boolean;
  hlsFallbackAttempted: boolean;
  mediaRecoveryAttempted: boolean;
}

export type HlsErrorAction =
  | { kind: 'manifest-reload' }
  | { kind: 'start-load' }
  | { kind: 'media-recovery' }
  | { kind: 'live-ts-fallback'; url: string }
  | { kind: 'h264-fallback'; url: string }
  | { kind: 'terminal'; message: string; destroyHls: boolean };

/**
 * Decisione dopo un errore fatale HLS.js. L'ordine è quello del hook:
 * - errore di rete sul manifest → ricarica il manifest con
 *   `loadSource()` (`startLoad()` da solo non lo ricarica); se già
 *   tentata → errore terminale e motore distrutto;
 * - altro errore di rete → `startLoad()`; se già tentato → errore
 *   terminale e motore distrutto;
 * - errore media → `recoverMediaError()`; se già tentato → errore
 *   terminale (motore intatto);
 * - altro errore, live diretto (non backend HLS) → ripiego `.ts`;
 * - altro errore, VOD/serie via master backend senza `h264=1` →
 *   ripiego con transcodifica forzata;
 * - altrimenti → errore terminale.
 * I flag "già tentato" sono input: la funzione non tiene stato.
 */
export function classifyHlsError(input: HlsErrorInput): HlsErrorAction {
  const { type, details, isLive, path, targetUrl, isSwitching } = input;
  if (type === HLS_NETWORK_ERROR) {
    if (details === HLS_MANIFEST_LOAD_ERROR || details === HLS_MANIFEST_LOAD_TIMEOUT) {
      return input.manifestReloadAttempted
        ? { kind: 'terminal', message: HLS_CONNECTION_LOST_MESSAGE, destroyHls: true }
        : { kind: 'manifest-reload' };
    }
    return input.hlsFallbackAttempted
      ? { kind: 'terminal', message: HLS_CONNECTION_LOST_MESSAGE, destroyHls: true }
      : { kind: 'start-load' };
  }
  if (type === HLS_MEDIA_ERROR) {
    return input.mediaRecoveryAttempted
      ? { kind: 'terminal', message: 'Formato multimediale non supportato o danneggiato.', destroyHls: false }
      : { kind: 'media-recovery' };
  }
  if (isLive && !isSwitching && !path.includes('/api/hls/')) {
    const altTs = toTsUrl(targetUrl);
    if (altTs !== null) return { kind: 'live-ts-fallback', url: altTs };
  }
  if (!isLive && path.includes('/api/hls/master.m3u8') && !hasH264Forced(targetUrl) && !isSwitching) {
    return { kind: 'h264-fallback', url: addH264Fallback(targetUrl) };
  }
  return { kind: 'terminal', message: 'Impossibile caricare il flusso multimediale.', destroyHls: false };
}

// ---------------------------------------------------------------------------
// Errori mpegts.js (live TS).
// ---------------------------------------------------------------------------

export interface MpegtsErrorInput {
  isLive: boolean;
  /** URL in riproduzione, minuscolo. */
  cleanUrl: string;
  targetUrl: string;
  liveTranscodeFallbackAttempted: boolean;
  liveFormatFallbackAttempted: boolean;
}

export type MpegtsErrorAction =
  | { kind: 'transcode-fallback' }
  | { kind: 'format-fallback'; url: string }
  | { kind: 'terminal'; message: string };

/**
 * Decisione dopo un errore mpegts.js (codec rifiutato dal browser —
 * es. HEVC o AC3 — oppure flusso illeggibile). Per i live, in ordine:
 * transcodifica server (converte video in H.264 e audio in AAC),
 * poi ripiego `.m3u8` se l'URL termina con `.ts`, poi errore
 * terminale. Ogni ripiego scatta una sola volta per canale (flag in
 * input). Per i non-live, o dopo che entrambi i ripieghi sono stati
 * tentati, errore terminale diretto.
 */
export function classifyMpegtsError(input: MpegtsErrorInput): MpegtsErrorAction {
  const { isLive, cleanUrl, targetUrl } = input;
  if (isLive && !input.liveTranscodeFallbackAttempted && !cleanUrl.includes('/api/live_transcode')) {
    return { kind: 'transcode-fallback' };
  }
  if (isLive && !input.liveFormatFallbackAttempted && !cleanUrl.includes('/api/live_transcode')) {
    const altM3u8 = toM3u8Url(targetUrl);
    if (altM3u8 !== null) return { kind: 'format-fallback', url: altM3u8 };
  }
  return {
    kind: 'terminal',
    message: cleanUrl.includes('/api/live_transcode')
      ? 'Il canale usa un formato che il browser non riesce a riprodurre nemmeno con la transcodifica.'
      : 'Errore durante la lettura del flusso MPEG-TS. Prova a riavviare il canale.',
  };
}

// ---------------------------------------------------------------------------
// Errori dell'elemento video HTML5 (percorso diretto / Safari nativo).
// ---------------------------------------------------------------------------

export interface Html5ErrorInput {
  isLive: boolean;
  activeUrl: string;
  /** true se nel frattempo è partito un altro caricamento (cambio canale). */
  isSwitching: boolean;
  h264FallbackAttempted: boolean;
}

export type Html5ErrorAction =
  | { kind: 'live-m3u8-fallback'; url: string }
  | { kind: 'hls-pipeline-fallback' }
  | { kind: 'h264-fallback'; url: string }
  | { kind: 'terminal'; message: string };

/**
 * Decisione dopo un errore dell'elemento video HTML5. In ordine:
 * - live con URL `.ts` → ripiego `.m3u8`;
 * - VOD/serie non ancora via pipeline HLS → pipeline HLS del server
 *   con transcodifica forzata (l'URL lo costruisce il hook con
 *   `XtreamAPI.getHlsUrl`, qui serve solo la decisione);
 * - VOD/serie via pipeline HLS senza `h264=1` (e mai tentato) →
 *   ripiego con transcodifica forzata;
 * - altrimenti → errore terminale.
 * Con `isSwitching` o senza URL attivo → errore terminale diretto.
 */
export function classifyHtml5Error(input: Html5ErrorInput): Html5ErrorAction {
  const { isLive, activeUrl, isSwitching } = input;
  const terminal: Html5ErrorAction = {
    kind: 'terminal',
    message: 'Impossibile riprodurre lo stream multimediale.',
  };
  if (isSwitching || !activeUrl) return terminal;
  if (isLive) {
    const altM3u8 = toM3u8Url(activeUrl);
    return altM3u8 !== null ? { kind: 'live-m3u8-fallback', url: altM3u8 } : terminal;
  }
  if (!activeUrl.includes('/api/hls/')) return { kind: 'hls-pipeline-fallback' };
  if (!hasH264Forced(activeUrl) && !input.h264FallbackAttempted) {
    return { kind: 'h264-fallback', url: addH264Fallback(activeUrl) };
  }
  return terminal;
}

// ---------------------------------------------------------------------------
// Recupero pesante da stallo (watchdog, Blocco 4).
// ---------------------------------------------------------------------------

export interface FallbackRecoveryInput {
  isLive: boolean;
  activeUrl: string;
  liveTranscodeFallbackAttempted: boolean;
  h264FallbackAttempted: boolean;
}

export type FallbackRecoveryAction =
  | { kind: 'transcode' }
  | { kind: 'h264'; url: string }
  | { kind: 'hls-pipeline' }
  | { kind: 'reload'; url: string };

/**
 * Decisione del recupero pesante da stallo, con la stessa catena dei
 * gestori di errore. In ordine:
 * - live senza transcode tentato → transcodifica server;
 * - VOD/serie via pipeline HLS senza `h264=1` (e mai tentato) →
 *   stessa pipeline con transcodifica forzata;
 * - VOD/serie non via pipeline HLS → pipeline HLS del server con
 *   transcodifica forzata (l'URL lo costruisce il hook con
 *   `XtreamAPI.getHlsUrl`, qui serve solo la decisione);
 * - altrimenti → ricarica lo stesso URL (motore ricreato da zero).
 */
export function decideFallbackRecovery(input: FallbackRecoveryInput): FallbackRecoveryAction {
  const { isLive, activeUrl } = input;
  if (isLive && !input.liveTranscodeFallbackAttempted && !activeUrl.toLowerCase().includes('/api/live_transcode')) {
    return { kind: 'transcode' };
  }
  if (!isLive && activeUrl.includes('/api/hls/') && !hasH264Forced(activeUrl) && !input.h264FallbackAttempted) {
    return { kind: 'h264', url: addH264Fallback(activeUrl) };
  }
  if (!isLive && !activeUrl.includes('/api/hls/')) {
    return { kind: 'hls-pipeline' };
  }
  return { kind: 'reload', url: activeUrl };
}
