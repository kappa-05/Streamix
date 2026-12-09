import type { Account, LiveStream } from '../types';

/**
 * Catalogo live completo per la ricerca e l'EPG (Fase 2, Blocco 5).
 *
 * All'avvio l'app carica solo la prima categoria live, quindi la ricerca
 * non trova i canali delle altre categorie finché l'utente non apre il tab
 * Live. Questa funzione carica invece l'intero catalogo live ('all'):
 *
 * - prima legge la cache (TTL 6 h, come gli altri cataloghi): se il
 *   catalogo completo è già in cache, lo usa senza rifare la richiesta;
 * - altrimenti scarica tutti i flussi live e li mette in cache sotto 'all';
 * - se qualcosa fallisce restituisce `null`: il chiamante tiene il
 *   catalogo parziale e la ricerca continua a funzionare (degrado
 *   graduale, nessun errore visibile all'utente).
 *
 * Le dipendenze sono iniettate per rendere la funzione testabile senza
 * mock di moduli. Per gli account M3U `getStreams` legge già la cache
 * 'all' (vedi `XtreamAPI.getStreams`), quindi non fa richieste di rete.
 */
export interface LiveCatalogDeps {
  getCachedStreams: (
    accId: string,
    type: 'live',
    catId: string
  ) => Promise<any[] | null>;
  getStreams: (account: Account) => Promise<any[]>;
  cacheStreams: (
    accId: string,
    type: 'live',
    catId: string,
    data: any[]
  ) => Promise<void>;
}

export async function loadFullLiveCatalog(
  account: Account,
  deps: LiveCatalogDeps
): Promise<LiveStream[] | null> {
  try {
    const cached = await deps.getCachedStreams(account.id, 'live', 'all');
    if (cached && cached.length > 0) {
      return cached as LiveStream[];
    }
  } catch (e: any) {
    // La lettura della cache non deve bloccare il caricamento: si prova
    // comunque a scaricare il catalogo completo.
    console.warn(
      'Full live catalog: cache read failed, fetching:',
      e?.message || e
    );
  }

  try {
    const all = await deps.getStreams(account);
    if (!all || all.length === 0) {
      return null;
    }

    try {
      await deps.cacheStreams(account.id, 'live', 'all', all);
    } catch (e: any) {
      // La scrittura in cache non è critica: il catalogo è comunque
      // usabile per questa sessione.
      console.warn(
        'Full live catalog: cache write failed:',
        e?.message || e
      );
    }

    return all as LiveStream[];
  } catch (e: any) {
    console.warn(
      'Failed to load full live catalog:',
      e?.message || e
    );
    return null;
  }
}
