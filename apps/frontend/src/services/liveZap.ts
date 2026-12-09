// Logica pura dello zapping canali (Fase 3, Blocco 6).
//
// Lo zapping scorre la lista da cui proviene il canale in
// riproduzione: la categoria del canale stesso (se il canale ha una
// `category_id`, la lista è quella categoria nel catalogo live
// completo), altrimenti l'intero catalogo live. Se il canale non è
// nel catalogo live, non c'è nessuna lista da scorrere: lo zapping è
// disabilitato e i pulsanti non vengono mostrati — mai inventare una
// lista.
//
// Lo scorrimento è circolare (come il cambio canale di un telecomando
// TV): dopo l'ultimo canale si torna al primo e viceversa.

export interface ZapChannelLike {
  stream_id?: number | string;
  id?: number | string;
  category_id?: string;
  [key: string]: any;
}

/** Id di un canale come stringa (`stream_id`, ripiego `id`). */
export function channelId(item: ZapChannelLike | null | undefined): string {
  if (!item) return '';
  const raw = item.stream_id ?? item.id;
  return raw === undefined || raw === null ? '' : String(raw);
}

/**
 * Lista da scorrere con lo zapping per il canale corrente.
 * - Canale con categoria: i canali di quella categoria (se non vuota).
 * - Canale senza categoria (o categoria vuota): tutto il catalogo.
 * - Canale assente dal catalogo o catalogo vuoto: `null` (niente zapping).
 */
export function resolveZapList(
  allChannels: ZapChannelLike[] | null | undefined,
  currentId: string,
  currentCategoryId?: string | null
): ZapChannelLike[] | null {
  if (!allChannels || allChannels.length === 0) return null;
  if (!currentId) return null;
  const found = allChannels.find((c) => channelId(c) === currentId);
  if (!found) return null;
  const cat = currentCategoryId ?? found.category_id;
  if (cat !== undefined && cat !== null && String(cat) !== '') {
    const inCategory = allChannels.filter((c) => String(c.category_id) === String(cat));
    if (inCategory.length > 0) return inCategory;
  }
  return allChannels;
}

/**
 * Canale precedente/successivo nella lista, con wrap-around circolare.
 * `null` se la lista ha meno di 2 canali o il canale corrente non è
 * nella lista: in quei casi lo zapping non ha senso (con 1 solo canale
 * prev/next punterebbero allo stesso canale).
 */
export function getZapTarget(
  list: ZapChannelLike[] | null | undefined,
  currentId: string,
  direction: 'prev' | 'next'
): ZapChannelLike | null {
  if (!list || list.length < 2) return null;
  const idx = list.findIndex((c) => channelId(c) === currentId);
  if (idx < 0) return null;
  const next =
    direction === 'next'
      ? (idx + 1) % list.length
      : (idx - 1 + list.length) % list.length;
  return list[next];
}
