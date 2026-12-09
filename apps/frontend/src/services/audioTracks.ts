import type { MediaTrack } from '../types';

// Logica pura delle tracce audio (Fase 3, Blocco 5). Tre sorgenti, tre
// percorsi di riproduzione diversi:
//
// 1. HLS.js diretto: le tracce arrivano da `hls.audioTracks` (rendition
//    del master del provider) e la selezione è `hls.audioTrack = idx`.
//    Logica già esistente in `usePlayerCore`, non toccata qui.
//
// 2. Backend HLS (`/api/hls/`): la lista arriva da `/api/media_info`
//    (id = `stream_index` della sorgente) e la selezione ricarica la
//    media playlist con `audio_track=idx`. Logica già esistente in
//    `usePlayerCore`, non toccata qui.
//
// 3. Live TS via mpegts.js: il motore non espone tracce audio (niente
//    `setAudioTracks` nel ramo mpegts) e `/api/live_transcode` mappa
//    sempre solo `0:a:0`, quindi nessuna selezione è possibile dentro
//    il motore. La lista arriva comunque da `/api/media_info` (stessa
//    forma del percorso 2) e la selezione passa alla pipeline HLS del
//    backend — che serve varianti per `audio_track` — ricaricando la
//    media playlist con `audio_track=idx` (stessa logica del percorso 2,
//    ma con il master costruito dalla sorgente grezza).
//
// 4. HLS nativo Safari (percorso HTML5): le tracce arrivano da
//    `video.audioTracks` (id = indice, attiva = `enabled`) e la
//    selezione imposta `enabled = true` sulla traccia scelta (le altre
//    si disattivano da sole). Se `video.audioTracks` non esiste (es.
//    Chromium) non si offre niente: niente tracce finte in UI.

export interface MediaInfoAudioTrackLike {
  stream_index?: number;
  index?: number;
  title?: string;
  language?: string;
}

export interface NativeAudioTrackLike {
  label?: string;
  language?: string;
  enabled?: boolean;
  kind?: string;
}

/**
 * Mappa le tracce audio da `/api/media_info` nella lista mostrata in UI:
 * id = `stream_index` della sorgente (quello che la pipeline HLS usa
 * come `audio_track`), etichetta dal titolo o dalla lingua, attiva solo
 * la traccia selezionata. Stessa forma usata dal ramo audio per backend
 * HLS in `usePlayerCore`.
 */
export function mapMediaInfoAudioTracks(
  tracks: MediaInfoAudioTrackLike[] | null | undefined,
  selectedStreamIndex: number
): MediaTrack[] {
  if (!tracks || tracks.length === 0) return [];
  return tracks.map((t, idx) => {
    const id = t.stream_index !== undefined ? t.stream_index : idx;
    return {
      id,
      label: t.title || (t.language ? `Audio ${t.language.toUpperCase()}` : `Traccia ${idx + 1}`),
      language: t.language || '',
      active: id === selectedStreamIndex,
      kind: 'audio' as const
    };
  });
}

/**
 * Mappa le tracce native (`video.audioTracks` su Safari) nella lista
 * mostrata in UI: id = indice nella lista, attiva = `enabled`.
 * Lista assente o vuota (es. Chromium, dove `audioTracks` non esiste):
 * lista vuota — nessuna traccia finta in UI.
 */
export function mapNativeAudioTracks(
  tracks: ArrayLike<NativeAudioTrackLike> | null | undefined
): MediaTrack[] {
  if (!tracks || tracks.length === 0) return [];
  return Array.from(tracks).map((t, idx) => ({
    id: idx,
    label: t.label || (t.language ? `Audio ${t.language.toUpperCase()}` : `Traccia ${idx + 1}`),
    language: t.language || '',
    active: t.enabled === true,
    kind: 'audio' as const
  }));
}

/**
 * Estrae l'URL sorgente grezzo da un URL di riproduzione, scartando gli
 * avvolgimenti del player: `/api/proxy?url=...` (anche annidati) e
 * `/api/live_transcode?url=...` (che avvolge la sorgente originale).
 * Serve a `/api/media_info` (che deve probare la sorgente, non il proxy)
 * e alla pipeline HLS (che vuole l'URL originale del media: un URL
 * proxy relativo darebbe 403). URL già grezzo: restituito invariato.
 */
export function extractRawLiveSourceUrl(url: string): string {
  let current = (url || '').trim();
  for (let i = 0; i < 5; i++) {
    let next = current;
    // Avvolgimento proxy: /api/proxy?url=<sorgente codificata>.
    const proxyIdx = current.indexOf('/api/proxy?url=');
    if (proxyIdx !== -1) {
      try {
        next = decodeURIComponent(current.substring(proxyIdx + '/api/proxy?url='.length));
      } catch {
        next = current.substring(proxyIdx + '/api/proxy?url='.length);
      }
    } else {
      // Avvolgimento live_transcode: /api/live_transcode?url=<sorgente>.
      try {
        const parsed = new URL(current, 'http://localhost');
        if (parsed.pathname.endsWith('/api/live_transcode')) {
          const nested = parsed.searchParams.get('url');
          if (nested) next = nested;
        }
      } catch {}
    }
    if (next === current) break;
    current = next;
  }
  return current;
}
