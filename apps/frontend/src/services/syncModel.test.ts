// Modello dati di sync — sanitizzazione e chiavi contenuto (Fase 4, Blocco 2).
// Il punto critico: nel payload serializzato NON deve comparire MAI
// `rawItem`, credenziali, URL con credenziali o ID provider/dispositivo.
// I test usano dati fittizi che mimano una perdita reale (rawItem con URL
// con credenziali e password) e verificano che non sopravviva nulla.
import { describe, expect, it } from 'vitest';
import type { FavoriteItem, WatchHistoryItem } from '../types';
import {
  buildFavoriteKey,
  buildHistoryKey,
  findForbiddenSyncData,
  fromSyncableFavorite,
  fromSyncableHistory,
  isSyncSafePayload,
  normalizeContentTitle,
  normalizeEpisodeNumber,
  toSyncableFavorite,
  toSyncableHistory,
} from './syncModel';

// Dati fittizi che simulano una perdita: se uno di questi marcatori
// compare nell'output, la sanitizzazione è rotta.
const EVIL_RAW_ITEM = {
  stream_id: 123,
  name: 'Film Test',
  direct_source: 'http://user-segreto:password-segreta@provider.fittizio:8080/film/123',
  stream_icon: 'http://user-segreto:password-segreta@provider.fittizio:8080/icon.jpg',
  username: 'user-segreto',
  password: 'password-segreta',
  host: 'http://provider.fittizio:8080',
  m3uUrl: 'http://user-segreto:password-segreta@provider.fittizio:8080/get.php?username=user-segreto&password=password-segreta&type=m3u',
};

const favWithEvilRawItem = (overrides: Partial<FavoriteItem> = {}): FavoriteItem => ({
  favId: 'acc-locale-1_vod_123',
  accountId: 'acc-locale-1',
  type: 'vod',
  streamId: 123,
  title: 'Film Test',
  icon: 'http://user-segreto:password-segreta@provider.fittizio:8080/icon.jpg',
  categoryId: 'cat-7',
  rawItem: EVIL_RAW_ITEM,
  ...overrides,
});

const historyWithEvilRawItem = (overrides: Partial<WatchHistoryItem> = {}): WatchHistoryItem => ({
  id: '456',
  accountId: 'acc-locale-1',
  type: 'series',
  title: 'Serie Test',
  seriesName: 'Serie Test',
  seasonNum: 1,
  episodeNum: 2,
  poster: 'http://user-segreto:password-segreta@provider.fittizio:8080/poster.jpg',
  currentTime: 1200,
  duration: 2700,
  percent: 44,
  updatedAt: 1795000000000,
  rawItem: EVIL_RAW_ITEM,
  ...overrides,
});

const EVIL_MARKERS = [
  'user-segreto',
  'password-segreta',
  'provider.fittizio',
  'get.php',
  'acc-locale-1',
  'rawItem',
  'streamId',
  'accountId',
];

describe('normalizeContentTitle', () => {
  it('minuscole, spazi compattati, accenti rimossi', () => {
    expect(normalizeContentTitle('Il  Film')).toBe('il film');
    expect(normalizeContentTitle('Ìl Fílm')).toBe('il film');
    expect(normalizeContentTitle('  Serie: La Prova! (2024)  ')).toBe('serie la prova 2024');
  });

  it('titoli non latini restano distinguibili', () => {
    expect(normalizeContentTitle('Фильм')).toBe('фильм');
    expect(normalizeContentTitle('Фильм')).not.toBe(normalizeContentTitle('Сериал'));
  });

  it('titolo vuoto → stringa vuota', () => {
    expect(normalizeContentTitle('')).toBe('');
    expect(normalizeContentTitle('   ')).toBe('');
    expect(normalizeContentTitle('---')).toBe('');
  });
});

describe('normalizeEpisodeNumber', () => {
  it('"01"/1 → 1, valori non numerici → undefined', () => {
    expect(normalizeEpisodeNumber('01')).toBe(1);
    expect(normalizeEpisodeNumber(2)).toBe(2);
    expect(normalizeEpisodeNumber('S01')).toBeUndefined();
    expect(normalizeEpisodeNumber(undefined)).toBeUndefined();
    expect(normalizeEpisodeNumber('')).toBeUndefined();
  });
});

describe('buildFavoriteKey / buildHistoryKey', () => {
  it('stesso contenuto su due dispositivi/provider → stessa chiave', () => {
    const a = toSyncableFavorite(favWithEvilRawItem({ accountId: 'acc-A', streamId: 123 }), 1000);
    const b = toSyncableFavorite(favWithEvilRawItem({ accountId: 'acc-B', streamId: 999, title: 'film  TEST' }), 2000);
    expect(a?.key).toBe('fav:vod:film test');
    expect(b?.key).toBe(a?.key);
  });

  it('titolo vuoto → chiave null (voce non sincronizzabile)', () => {
    expect(buildFavoriteKey('vod', '')).toBeNull();
    expect(buildFavoriteKey('vod', '   ')).toBeNull();
    expect(buildHistoryKey({ type: 'vod', title: '' })).toBeNull();
    expect(toSyncableFavorite(favWithEvilRawItem({ title: '' }))).toBeNull();
    expect(toSyncableHistory(historyWithEvilRawItem({ title: '', seriesName: '' }))).toBeNull();
  });

  it('chiave serie con stagione/episodio; senza numerazione identifica la serie', () => {
    expect(buildHistoryKey({ type: 'series', title: 'Serie Test', seriesName: 'Serie Test', seasonNum: 1, episodeNum: 2 }))
      .toBe('hist:series:serie test:s1e2');
    expect(buildHistoryKey({ type: 'series', title: 'Serie Test', seriesName: 'Serie Test' }))
      .toBe('hist:series:serie test');
    expect(buildHistoryKey({ type: 'vod', title: 'Film Test' })).toBe('hist:vod:film test');
    // Stagione/episodio come stringhe con zero iniziale
    expect(buildHistoryKey({ type: 'series', title: 'S', seriesName: 'S', seasonNum: '01', episodeNum: '02' }))
      .toBe('hist:series:s:s1e2');
  });

  it('live e VOD con lo stesso titolo hanno chiavi diverse', () => {
    expect(buildFavoriteKey('live', 'Rai 1')).not.toBe(buildFavoriteKey('vod', 'Rai 1'));
  });
});

describe('toSyncableFavorite — sanitizzazione', () => {
  it('nessun marcatore sensibile sopravvive nel payload serializzato', () => {
    const sync = toSyncableFavorite(favWithEvilRawItem(), 1795000000000);
    expect(sync).not.toBeNull();
    const json = JSON.stringify(sync);
    for (const marker of EVIL_MARKERS) {
      expect(json).not.toContain(marker);
    }
    // Nemmeno l'icona (URL con credenziali) viene copiata
    expect(json).not.toContain('icon.jpg');
    expect(sync).toEqual({
      key: 'fav:vod:film test',
      type: 'vod',
      title: 'Film Test',
      categoryId: 'cat-7',
      updatedAt: 1795000000000,
    });
  });

  it('il payload è sicuro secondo la guardia', () => {
    expect(isSyncSafePayload(toSyncableFavorite(favWithEvilRawItem()))).toBe(true);
    expect(findForbiddenSyncData(toSyncableFavorite(favWithEvilRawItem()))).toEqual([]);
  });

  it('categoria vuota → campo assente (non stringa vuota)', () => {
    const sync = toSyncableFavorite(favWithEvilRawItem({ categoryId: '' }));
    expect(sync).not.toHaveProperty('categoryId');
  });
});

describe('toSyncableHistory — sanitizzazione e clamp', () => {
  it('nessun marcatore sensibile sopravvive; poster e rawItem esclusi', () => {
    const sync = toSyncableHistory(historyWithEvilRawItem());
    expect(sync).not.toBeNull();
    const json = JSON.stringify(sync);
    for (const marker of EVIL_MARKERS) {
      expect(json).not.toContain(marker);
    }
    expect(json).not.toContain('poster.jpg');
    expect(sync).not.toHaveProperty('poster');
    expect(sync).not.toHaveProperty('rawItem');
    expect(sync).toEqual({
      key: 'hist:series:serie test:s1e2',
      type: 'series',
      title: 'Serie Test',
      seriesName: 'Serie Test',
      seasonNum: 1,
      episodeNum: 2,
      currentTime: 1200,
      duration: 2700,
      percent: 44,
      updatedAt: 1795000000000,
    });
  });

  it('posizioni clampate: percentuale 0-100, currentTime mai oltre duration', () => {
    const sync = toSyncableHistory(historyWithEvilRawItem({
      currentTime: 99999, duration: 2700, percent: 150,
    }));
    expect(sync?.currentTime).toBe(2700);
    expect(sync?.percent).toBe(100);
    const negative = toSyncableHistory(historyWithEvilRawItem({
      currentTime: -50, duration: 2700, percent: -10,
    }));
    expect(negative?.currentTime).toBe(0);
    expect(negative?.percent).toBe(0);
  });

  it('VOD: niente seriesName/season/episode nel payload', () => {
    const sync = toSyncableHistory(historyWithEvilRawItem({
      type: 'vod', title: 'Film Test', seriesName: undefined,
      seasonNum: undefined, episodeNum: undefined,
    }));
    expect(sync?.key).toBe('hist:vod:film test');
    expect(sync).not.toHaveProperty('seriesName');
    expect(sync).not.toHaveProperty('seasonNum');
    expect(sync).not.toHaveProperty('episodeNum');
  });
});

describe('findForbiddenSyncData — guardia', () => {
  it('rileva campi vietati anche annidati', () => {
    expect(findForbiddenSyncData({ rawItem: { a: 1 } })).toEqual(['$.rawItem: campo vietato']);
    expect(findForbiddenSyncData({ nested: { password: 'x' } })).toEqual(['$.nested.password: campo vietato']);
    expect(findForbiddenSyncData({ list: [{ accountId: 'a' }] })).toEqual(['$.list[0].accountId: campo vietato']);
  });

  it('rileva URL con credenziali dentro stringhe', () => {
    const violations = findForbiddenSyncData({ title: 'x http://u:p@h/a' });
    expect(violations).toEqual(['$.title: URL con credenziali']);
  });

  it('payload pulito → nessuna violazione (anche con URL pubblici senza credenziali)', () => {
    expect(findForbiddenSyncData({
      key: 'fav:vod:film test',
      title: 'Film Test',
      icon: 'https://cdn.example.com/icon.jpg',
    })).toEqual([]);
  });
});

describe('round-trip locale → sync → locale', () => {
  it('preferito: titolo/tipo/posizione conservati, niente dati sensibili nel mezzo', () => {
    const local = favWithEvilRawItem();
    const sync = toSyncableFavorite(local, 1795000000000)!;
    const back = fromSyncableFavorite(sync, 'acc-nuovo-dispositivo');
    expect(back.title).toBe('Film Test');
    expect(back.type).toBe('vod');
    expect(back.categoryId).toBe('cat-7');
    expect(back.streamId).toBe(sync.key);
    expect(back.rawItem).toBeNull();
    // La shell ricostruita NON è un payload di sync: contiene accountId
    // locale (serve solo sul dispositivo). Il payload sync resta pulito.
    expect(isSyncSafePayload(sync)).toBe(true);
  });

  it('cronologia: episodio e posizione conservati, poster vuoto, id = chiave', () => {
    const local = historyWithEvilRawItem();
    const sync = toSyncableHistory(local)!;
    const back = fromSyncableHistory(sync, 'acc-nuovo-dispositivo');
    expect(back.id).toBe(sync.key);
    expect(back.title).toBe('Serie Test');
    expect(back.seriesName).toBe('Serie Test');
    expect(back.seasonNum).toBe(1);
    expect(back.episodeNum).toBe(2);
    expect(back.currentTime).toBe(1200);
    expect(back.duration).toBe(2700);
    expect(back.percent).toBe(44);
    expect(back.updatedAt).toBe(1795000000000);
    expect(back.poster).toBe('');
    expect(back.rawItem).toBeUndefined();
    expect(isSyncSafePayload(sync)).toBe(true);
  });
});
