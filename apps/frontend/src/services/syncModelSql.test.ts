// Mappatura sync <-> SQL (Fase 4, Blocco 8): i 5 disallineamenti tra il
// modello TS e lo schema SQL vengono risolti lato client.
// Solo logica pura: nessuna rete, nessun client reale.
import { describe, expect, it } from 'vitest';
import {
  epochMsToIso,
  fromSupabaseFavoriteRow,
  fromSupabaseHistoryRow,
  isSyncSafePayload,
  isoToEpochMs,
  toSupabaseFavoriteRow,
  toSupabaseHistoryRow,
  type SupabaseFavoriteRow,
  type SupabaseHistoryRow,
  type SyncableFavorite,
  type SyncableHistory,
} from './syncModel';

const T0 = 1795000000123; // epoch ms con millisecondi
const ISO0 = '2026-12-10T10:00:00.123Z';

describe('epochMsToIso / isoToEpochMs (disallineamento 1)', () => {
  it('round-trip con millisecondi', () => {
    expect(isoToEpochMs(epochMsToIso(T0))).toBe(T0);
  });
  it('ISO -> ms', () => {
    expect(isoToEpochMs(ISO0)).toBe(Date.parse(ISO0));
  });
  it('ISO non valida -> 0', () => {
    expect(isoToEpochMs('non-una-data')).toBe(0);
    expect(isoToEpochMs('')).toBe(0);
  });
});

describe('toSupabaseFavoriteRow / fromSupabaseFavoriteRow (disallineamenti 2, 3, 5)', () => {
  const fav: SyncableFavorite = {
    key: 'fav:vod:il film',
    type: 'vod',
    title: 'Il Film',
    categoryId: 'cat-7',
    updatedAt: T0,
  };

  it('rinomina key -> content_key e updatedAt -> updated_at ISO', () => {
    const row = toSupabaseFavoriteRow(fav, 'user-1');
    expect(row.content_key).toBe('fav:vod:il film');
    expect(row.updated_at).toBe(epochMsToIso(T0));
    expect(row.user_id).toBe('user-1');
    expect(row.type).toBe('vod');
    expect(row.title).toBe('Il Film');
    expect('key' in row).toBe(false);
    expect('updatedAt' in row).toBe(false);
  });

  it('categoryId viene scartata: nessuna colonna SQL (disallineamento 2)', () => {
    const row = toSupabaseFavoriteRow(fav, 'user-1');
    expect('categoryId' in row).toBe(false);
    expect('category_id' in row).toBe(false);
  });

  it('series_name = titolo solo per le serie, null altrove (disallineamento 3)', () => {
    const seriesRow = toSupabaseFavoriteRow(
      { key: 'fav:series:la serie', type: 'series', title: 'La Serie', updatedAt: T0 },
      'user-1',
    );
    expect(seriesRow.series_name).toBe('La Serie');
    expect(seriesRow.season).toBeNull();
    expect(seriesRow.episode).toBeNull();
    expect(toSupabaseFavoriteRow(fav, 'user-1').series_name).toBeNull();
    const liveRow = toSupabaseFavoriteRow(
      { key: 'fav:live:canale', type: 'live', title: 'Canale', updatedAt: T0 },
      'user-1',
    );
    expect(liveRow.series_name).toBeNull();
  });

  it('round-trip: la riga torna al modello senza categoryId', () => {
    const row = toSupabaseFavoriteRow(fav, 'user-1') as unknown as SupabaseFavoriteRow;
    const back = fromSupabaseFavoriteRow(row);
    expect(back).toEqual({ key: 'fav:vod:il film', type: 'vod', title: 'Il Film', updatedAt: T0 });
  });

  it('la riga upload è un payload sicuro per la guardia', () => {
    expect(isSyncSafePayload(toSupabaseFavoriteRow(fav, 'user-1'))).toBe(true);
  });
});

describe('toSupabaseHistoryRow / fromSupabaseHistoryRow (disallineamento 4)', () => {
  const hist: SyncableHistory = {
    key: 'hist:series:la serie:s1e2',
    type: 'series',
    title: 'Episodio 2',
    seriesName: 'La Serie',
    seasonNum: 1,
    episodeNum: 2,
    currentTime: 123.9,
    duration: 2700.4,
    percent: 44.7,
    updatedAt: T0,
  };

  it('interi in upload (floor) e updated_at ISO', () => {
    const row = toSupabaseHistoryRow(hist, 'user-1');
    expect(row.current_time).toBe(123);
    expect(row.duration).toBe(2700);
    expect(row.percent).toBe(44);
    expect(row.series_name).toBe('La Serie');
    expect(row.season).toBe(1);
    expect(row.episode).toBe(2);
    expect(row.updated_at).toBe(epochMsToIso(T0));
  });

  it('round-trip con numerici', () => {
    const row = toSupabaseHistoryRow(hist, 'user-1') as unknown as SupabaseHistoryRow;
    const back = fromSupabaseHistoryRow(row);
    expect(back).toEqual({
      key: 'hist:series:la serie:s1e2',
      type: 'series',
      title: 'Episodio 2',
      seriesName: 'La Serie',
      seasonNum: 1,
      episodeNum: 2,
      currentTime: 123,
      duration: 2700,
      percent: 44,
      updatedAt: T0,
    });
  });

  it('numeric come stringhe vengono coesionati a numero', () => {
    const row = {
      content_key: 'hist:vod:il film',
      type: 'vod',
      title: 'Il Film',
      series_name: null,
      season: null,
      episode: null,
      current_time: '120',
      duration: '600',
      percent: '20',
      updated_at: ISO0,
    } as unknown as SupabaseHistoryRow;
    const back = fromSupabaseHistoryRow(row);
    expect(back.currentTime).toBe(120);
    expect(back.duration).toBe(600);
    expect(back.percent).toBe(20);
  });

  it('currentTime oltre duration viene clampato, percent in 0-100', () => {
    const row = {
      content_key: 'hist:vod:il film',
      type: 'vod',
      title: 'Il Film',
      series_name: null,
      season: null,
      episode: null,
      current_time: 9999,
      duration: 600,
      percent: 150,
      updated_at: ISO0,
    } as unknown as SupabaseHistoryRow;
    const back = fromSupabaseHistoryRow(row);
    expect(back.currentTime).toBe(600);
    expect(back.percent).toBe(100);
  });

  it('la riga upload è un payload sicuro per la guardia', () => {
    expect(isSyncSafePayload(toSupabaseHistoryRow(hist, 'user-1'))).toBe(true);
  });
});
