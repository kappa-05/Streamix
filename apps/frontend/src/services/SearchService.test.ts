import { describe, expect, it } from 'vitest';
import { SearchService, type SearchDocument } from './SearchService';

// Voce come quella costruita da SearchScreen: il campo `type` serve al
// filtro per tipo (Tutti / TV / Film / Serie).
type SearchEntry = SearchDocument & {
  type: 'live' | 'vod' | 'series';
};

const ENTRIES: SearchEntry[] = [
  { name: 'Rai 1', stream_id: 1, genre: 'Intrattenimento', category_name: 'Nazionali', type: 'live' },
  { name: 'Rai 2', stream_id: 2, genre: 'Intrattenimento', category_name: 'Nazionali', type: 'live' },
  { name: 'Rai Movie', stream_id: 3, genre: 'Film', category_name: 'Cinema', type: 'vod' },
  { name: 'Il Padrino', stream_id: 4, genre: 'Film', category_name: 'Cinema', type: 'vod', year: 1972 },
  { name: 'Breaking Bad', series_id: 10, genre: 'Serie TV', category_name: 'Serie', type: 'series' },
  { name: 'Città Proibita', stream_id: 5, genre: 'Film', category_name: 'Cinema', type: 'vod' }
];

const index = SearchService.createIndex(ENTRIES);

describe('SearchService.createIndex', () => {
  it('indicizza tutti i documenti e costruisce il vocabolario', () => {
    expect(index.documents).toHaveLength(ENTRIES.length);
    expect(index.vocabulary).toContain('rai');
    expect(index.vocabulary).toContain('padrino');
    expect(index.inverted.get('rai')).toEqual([0, 1, 2]);
  });

  it('una lista vuota produce un indice vuoto', () => {
    const empty = SearchService.createIndex([]);
    expect(empty.documents).toHaveLength(0);
    expect(empty.vocabulary).toHaveLength(0);
    expect(SearchService.search(empty, 'rai')).toEqual([]);
  });
});

describe('SearchService.search', () => {
  it('ricerca per nome, insensibile a maiuscole/minuscole', () => {
    const results = SearchService.search(index, 'RAI');
    expect(results.map(r => r.item.name)).toEqual(['Rai 1', 'Rai 2', 'Rai Movie']);
  });

  it('ricerca parziale per prefisso del token', () => {
    const results = SearchService.search(index, 'padr');
    expect(results).toHaveLength(1);
    expect(results[0].item.name).toBe('Il Padrino');
  });

  it('normalizza gli accenti', () => {
    const results = SearchService.search(index, 'citta proibita');
    expect(results).toHaveLength(1);
    expect(results[0].item.name).toBe('Città Proibita');
  });

  it('tutti i termini della query devono corrispondere (intersezione)', () => {
    expect(SearchService.search(index, 'rai movie')).toHaveLength(1);
    expect(SearchService.search(index, 'rai movie')[0].item.name).toBe('Rai Movie');
    expect(SearchService.search(index, 'rai padrino')).toHaveLength(0);
  });

  it('filtri per tipo (TV / Film / Serie) tramite predicate', () => {
    const byType = (type: SearchEntry['type']) =>
      SearchService.search(index, 'rai', 200, entry => entry.type === type);

    expect(byType('live').map(r => r.item.name)).toEqual(['Rai 1', 'Rai 2']);
    expect(byType('vod').map(r => r.item.name)).toEqual(['Rai Movie']);
    expect(byType('series')).toHaveLength(0);
    expect(
      SearchService.search(index, 'breaking', 200, entry => entry.type === 'series')
    ).toHaveLength(1);
  });

  it('nessun risultato per query senza corrispondenze', () => {
    expect(SearchService.search(index, 'xyzzy')).toEqual([]);
    expect(SearchService.search(index, 'rai xyzzy')).toEqual([]);
  });

  it('query vuota o solo spazi: nessun risultato', () => {
    expect(SearchService.search(index, '')).toEqual([]);
    expect(SearchService.search(index, '   ')).toEqual([]);
  });

  it('ricerca fuzzy: tollera un refuso su parole di almeno 4 lettere', () => {
    // "padrio" non è né un token esatto né un prefisso di "padrino":
    // scatta il fuzzy (distanza di Levenshtein 1).
    const results = SearchService.search(index, 'padrio');
    expect(results.map(r => r.item.name)).toEqual(['Il Padrino']);
  });

  it('la corrispondenza esatta del titolo ha il punteggio più alto', () => {
    // "rai 1" corrisponde solo a "Rai 1" (ogni termine deve corrispondere),
    // che prende il bonus di +120 per il titolo esatto.
    const exact = SearchService.search(index, 'rai 1');
    expect(exact).toHaveLength(1);
    expect(exact[0].item.name).toBe('Rai 1');

    // "rai" trova tutti e tre con il solo bonus di prefisso (+90).
    const prefix = SearchService.search(index, 'rai');
    expect(prefix).toHaveLength(3);
    expect(exact[0].score).toBeGreaterThan(prefix[0].score);
  });

  it('il limite riduce i risultati', () => {
    expect(SearchService.search(index, 'rai', 2)).toHaveLength(2);
    expect(SearchService.search(index, 'rai', 0)).toHaveLength(0);
  });

  it('cerca anche negli altri campi (anno, genere)', () => {
    expect(SearchService.search(index, '1972').map(r => r.item.name)).toEqual([
      'Il Padrino'
    ]);
    expect(
      SearchService.search(index, 'serie').map(r => r.item.name)
    ).toEqual(['Breaking Bad']);
  });
});
