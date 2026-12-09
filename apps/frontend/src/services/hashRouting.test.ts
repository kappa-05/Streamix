import { describe, expect, it } from 'vitest';
import { DEFAULT_TAB, hashForTab, isNavTab, parseHash } from './hashRouting';

describe('hashForTab', () => {
  it('restituisce #/tab per ogni tab', () => {
    expect(hashForTab('live')).toBe('#/live');
    expect(hashForTab('vod')).toBe('#/vod');
    expect(hashForTab('series')).toBe('#/series');
    expect(hashForTab('favorites')).toBe('#/favorites');
    expect(hashForTab('epg')).toBe('#/epg');
    expect(hashForTab('search')).toBe('#/search');
    expect(hashForTab('settings')).toBe('#/settings');
  });

  it('la home è #/', () => {
    expect(hashForTab('home')).toBe('#/');
  });

  it('la ricerca con query diventa #/search?q=... (encodata)', () => {
    expect(hashForTab('search', 'zeta sport')).toBe('#/search?q=zeta%20sport');
    expect(hashForTab('search', '  rai 1  ')).toBe('#/search?q=rai%201');
  });

  it('la query vuota o solo spazi non compare', () => {
    expect(hashForTab('search', '')).toBe('#/search');
    expect(hashForTab('search', '   ')).toBe('#/search');
    expect(hashForTab('search')).toBe('#/search');
  });

  it('la query viene inclusa solo per il tab search', () => {
    expect(hashForTab('live', 'zeta')).toBe('#/live');
    expect(hashForTab('home', 'zeta')).toBe('#/');
  });
});

describe('parseHash', () => {
  it('legge ogni tab da #/tab', () => {
    expect(parseHash('#/live')).toEqual({ tab: 'live' });
    expect(parseHash('#/vod')).toEqual({ tab: 'vod' });
    expect(parseHash('#/series')).toEqual({ tab: 'series' });
    expect(parseHash('#/favorites')).toEqual({ tab: 'favorites' });
    expect(parseHash('#/epg')).toEqual({ tab: 'epg' });
    expect(parseHash('#/search')).toEqual({ tab: 'search' });
    expect(parseHash('#/settings')).toEqual({ tab: 'settings' });
    expect(parseHash('#/')).toEqual({ tab: 'home' });
  });

  it('hash vuoto o assente → home', () => {
    expect(parseHash('')).toEqual({ tab: 'home' });
    expect(parseHash('#')).toEqual({ tab: 'home' });
    expect(parseHash('#/')).toEqual({ tab: 'home' });
  });

  it('hash sconosciuto → home, senza errori', () => {
    expect(parseHash('#/pippo')).toEqual({ tab: 'home' });
    expect(parseHash('#/live/extra')).toEqual({ tab: 'live' });
    expect(parseHash('#/unknown?x=1')).toEqual({ tab: 'home' });
  });

  it('è tollerante: senza slash, maiuscole, slash finali', () => {
    expect(parseHash('#vod')).toEqual({ tab: 'vod' });
    expect(parseHash('#/VOD')).toEqual({ tab: 'vod' });
    expect(parseHash('#/vod/')).toEqual({ tab: 'vod' });
    expect(parseHash('  #/series  ')).toEqual({ tab: 'series' });
  });

  it('legge la query di ricerca da #/search?q=...', () => {
    expect(parseHash('#/search?q=zeta%20sport')).toEqual({ tab: 'search', query: 'zeta sport' });
    expect(parseHash('#/search?q=rai+1')).toEqual({ tab: 'search', query: 'rai 1' });
    expect(parseHash('#/search?q=')).toEqual({ tab: 'search' });
    expect(parseHash('#/search')).toEqual({ tab: 'search' });
  });

  it('la query viene letta solo per il tab search', () => {
    expect(parseHash('#/live?q=zeta')).toEqual({ tab: 'live' });
  });

  it('hashForTab e parseHash sono inversi', () => {
    const tabs = ['home', 'live', 'vod', 'series', 'favorites', 'epg', 'search', 'settings'] as const;
    for (const tab of tabs) {
      expect(parseHash(hashForTab(tab)).tab).toBe(tab);
    }
    expect(parseHash(hashForTab('search', 'zeta sport'))).toEqual({ tab: 'search', query: 'zeta sport' });
  });
});

describe('isNavTab / DEFAULT_TAB', () => {
  it('riconosce tutti i tab e rifiuta gli altri', () => {
    for (const tab of ['home', 'live', 'vod', 'series', 'favorites', 'epg', 'search', 'settings']) {
      expect(isNavTab(tab)).toBe(true);
    }
    expect(isNavTab('pippo')).toBe(false);
    expect(isNavTab('')).toBe(false);
  });

  it('il tab di default è home', () => {
    expect(DEFAULT_TAB).toBe('home');
  });
});
