import type { MediaType } from '../types';

/**
 * Ricava il tipo di media dalla forma dell'oggetto.
 *
 * Serve quando il tipo NON è noto dal contesto (tab Preferiti/Home/Ricerca/
 * Impostazioni/Guida TV): gli stream Xtream/M3U non hanno il campo `type`,
 * quindi `item.type || 'live'` classificava come "live" anche film e serie
 * (e la rimozione dai preferiti, cercando un favId `live`, aggiungeva un
 * duplicato invece di rimuovere — Blocco 9 Fase 2).
 *
 * Regole (in ordine):
 * 1. serie: `series_id` senza `stream_id` (M3U/Xtream) o `stream_type: 'series'`;
 * 2. VOD: `stream_type: 'movie'` (Xtream) o `container_extension` (M3U);
 * 3. il `type` già presente (es. i preferiti salvati lo portano con sé);
 * 4. default 'live'.
 */
export function inferMediaType(item: any): MediaType {
  if (!item || typeof item !== 'object') return 'live';
  if ((item.series_id && !item.stream_id) || item.stream_type === 'series') return 'series';
  if (item.stream_type === 'movie' || item.container_extension) return 'vod';
  if (item.type === 'vod' || item.type === 'series' || item.type === 'live') return item.type;
  return 'live';
}
