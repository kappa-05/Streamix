import type { MediaTrack } from '../types';

// Logica pura dei sottotitoli (Fase 3, Blocco 3). La fonte autorevole per i
// sottotitoli è SEMPRE la lista delle rendition HLS dichiarate nel master
// (`hls.subtitleTracks`): l'id mostrato in UI è l'indice della rendition
// (1:1), così la selezione imposta `hls.subtitleTrack` sull'indice giusto.
//
// La fetch `/api/media_info` restituisce invece gli indici di stream della
// sorgente (es. 2, 3): quegli id non corrispondono alle rendition e non
// sono riproducibili senza rendition. Per questo la lista da media_info
// non deve mai sovrascrivere la lista HLS né essere offerta in UI:
// altrimenti la selezione non trova nessuna rendition, `hls.subtitleTrack`
// resta invariato e l'UI segna comunque la traccia come attiva (selezione
// fantasma: l'utente sceglie un sottotitolo e non appare niente).

export interface HlsSubtitleTrackLike {
  name?: string;
  lang?: string;
  id?: string | number;
}

export interface SourceSubtitleTrackLike {
  stream_index?: number;
  title?: string;
  language?: string;
}

/**
 * Mappa le rendition HLS nella lista mostrata in UI: id = indice rendition,
 * etichetta da name/lang, attiva solo la traccia corrente.
 */
export function mapHlsSubtitleTracks(
  tracks: HlsSubtitleTrackLike[],
  activeIndex: number
): MediaTrack[] {
  return tracks.map((track, idx) => ({
    id: idx,
    label: track.name || track.lang || `Sottotitolo ${idx + 1}`,
    language: track.lang || '',
    active: idx === activeIndex,
    kind: 'subtitles' as const
  }));
}

/**
 * Lista sottotitoli da mostrare in UI.
 * Con rendition HLS presenti: la lista HLS (id = indice rendition).
 * Senza rendition: lista vuota, anche se `/api/media_info` ha trovato
 * tracce sorgente — senza rendition non c'è niente di riproducibile e
 * offrirle significherebbe mostrare tracce che non possono apparire.
 * `mediaInfoTracks` è accettato solo per documentare la policy: viene
 * volutamente ignorato.
 */
export function resolveSubtitleTrackList(
  hlsTracks: HlsSubtitleTrackLike[] | null | undefined,
  mediaInfoTracks: SourceSubtitleTrackLike[] | null | undefined,
  activeIndex: number
): MediaTrack[] {
  void mediaInfoTracks;
  if (!hlsTracks || hlsTracks.length === 0) return [];
  return mapHlsSubtitleTracks(hlsTracks, activeIndex);
}

/**
 * Risolve la selezione di un sottotitolo in indice rendition da impostare
 * su `hls.subtitleTrack` (o su `video.textTracks` nel percorso nativo).
 * - `idx === -1` ("Disattivati"): restituisce sempre -1, anche senza
 *   rendition (disattivare deve funzionare sempre).
 * - `idx >= 0`: restituisce l'indice della rendition corrispondente
 *   (per posizione o per `track.id`); `null` se nessuna rendition
 *   corrisponde — in quel caso la UI non deve segnare niente come attivo
 *   (niente selezione fantasma) e la modale resta aperta.
 */
export function resolveSubtitleSelection(
  tracks: HlsSubtitleTrackLike[] | null | undefined,
  idx: number
): number | null {
  if (idx === -1) return -1;
  if (!tracks || tracks.length === 0) return null;
  const found = tracks.findIndex(
    (track, trackIndex) =>
      trackIndex === idx || Number((track as HlsSubtitleTrackLike).id) === idx
  );
  return found >= 0 ? found : null;
}
