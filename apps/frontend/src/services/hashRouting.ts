// Routing URL web con hash (Blocco 8, Fase 2).
//
// Senza expo-router, i tab dell'app vivono in `location.hash`: es.
// `#/live`, `#/vod`, `#/search?q=...`. Così Indietro/Avanti del browser
// navigano tra i tab, i link si possono incollare e il refresh riapre
// la sezione corrente.
//
// Funzioni pure (nessun accesso a window): testabili in Vitest. Tutta
// l'interazione col browser (pushState/replaceState/hashchange) sta in
// App.tsx.
import type { NavTab } from '../types';

export const DEFAULT_TAB: NavTab = 'home';

const TAB_NAMES: readonly NavTab[] = [
  'home',
  'live',
  'vod',
  'series',
  'favorites',
  'epg',
  'search',
  'settings',
];

export function isNavTab(value: string): value is NavTab {
  return (TAB_NAMES as readonly string[]).includes(value);
}

/**
 * Hash canonico di un tab. La home è `#/`; la ricerca può portare la
 * query: `#/search?q=...`. La query viene inclusa solo per il tab
 * search e solo se non è vuota.
 */
export function hashForTab(tab: NavTab, query?: string): string {
  const base = tab === 'home' ? '#/' : `#/${tab}`;
  if (tab === 'search' && query && query.trim().length > 0) {
    return `#/search?q=${encodeURIComponent(query.trim())}`;
  }
  return base;
}

export interface ParsedHash {
  tab: NavTab;
  /** Query di ricerca (solo per il tab search, quando presente). */
  query?: string;
}

/**
 * Legge un hash (`window.location.hash`) e restituisce tab + eventuale
 * query. Tollerante: accetta `#/vod`, `#vod`, maiuscole, slash finali.
 * Hash vuoto o sconosciuto → tab di default (home), senza errori.
 */
export function parseHash(hash: string): ParsedHash {
  let raw = (hash || '').trim();
  if (raw.startsWith('#')) raw = raw.slice(1);
  const [pathPart, queryString] = raw.split('?', 2);
  const firstSegment = (pathPart || '')
    .split('/')
    .map((s) => s.trim().toLowerCase())
    .find((s) => s.length > 0);
  const tab = firstSegment && isNavTab(firstSegment) ? firstSegment : DEFAULT_TAB;
  if (tab !== 'search') return { tab };
  const q = new URLSearchParams(queryString || '').get('q');
  const query = q ? q.trim() : undefined;
  return query ? { tab, query } : { tab };
}
