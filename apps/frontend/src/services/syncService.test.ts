// Sincronizzazione preferiti + cronologia (Fase 4, Blocco 8).
// Merge last-write-wins, tombstone, risoluzione shell, motore con
// client Supabase fittizio (in memoria): nessuna rete, nessun accesso
// reale. AsyncStorage mockato in memoria come in storage.test.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FavoriteItem, WatchHistoryItem } from '../types';
import { StorageService } from './storage';
import {
  SYNC_TOMBSTONE_RETENTION_MS,
  StreamixSyncEngine,
  isNetworkSyncError,
  isShellFavorite,
  isShellHistory,
  mergeSyncTable,
  resolveSyncedFavorite,
  resolveSyncedHistory,
  syncStatusText,
  type CatalogCandidate,
} from './syncService';
import type { SyncableFavorite, SyncableHistory } from './syncModel';

const mockStore = vi.hoisted(() => new Map<string, string>());

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => mockStore.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => {
      mockStore.set(key, value);
    }),
    removeItem: vi.fn(async (key: string) => {
      mockStore.delete(key);
    }),
    getAllKeys: vi.fn(async () => [...mockStore.keys()]),
    multiGet: vi.fn(async (keys: string[]) => keys.map((key) => [key, mockStore.get(key) ?? null])),
    multiSet: vi.fn(async (pairs: [string, string][]) => {
      pairs.forEach(([key, value]) => mockStore.set(key, value));
    }),
    multiRemove: vi.fn(async (keys: string[]) => {
      keys.forEach((key) => mockStore.delete(key));
    }),
  },
}));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const T1 = 1795000000000;
const T2 = T1 + 60000;
const T3 = T2 + 60000;

const mapOf = (entries: [string, number][]): Map<string, number> => new Map(entries);
const setOf = (keys: string[]): Set<string> => new Set(keys);

describe('mergeSyncTable — last-write-wins', () => {
  it('entrambi i lati: vince updatedAt maggiore; pari -> nessuna scrittura', () => {
    const local = mapOf([['a', T2], ['b', T1], ['c', T1]]);
    const remote = mapOf([['a', T1], ['b', T2], ['c', T1]]);
    const d = mergeSyncTable(local, remote, setOf([]), new Map(), 0, T3);
    expect(d.upload).toEqual(['a']);
    expect(d.download).toEqual(['b']);
    expect(d.deleteRemote).toEqual([]);
    expect(d.deleteLocal).toEqual([]);
  });

  it('solo locale nuova -> upload; solo remoto nuova -> download', () => {
    const d = mergeSyncTable(
      mapOf([['nuova-locale', T1]]),
      mapOf([['nuova-remota', T1]]),
      setOf([]),
      new Map(),
      0,
      T3,
    );
    expect(d.upload).toEqual(['nuova-locale']);
    expect(d.download).toEqual(['nuova-remota']);
  });

  it('solo locale ma era in remoto -> cancellata altrove -> cancella locale', () => {
    const d = mergeSyncTable(
      mapOf([['k', T1]]),
      mapOf([]),
      setOf(['k']),
      new Map(),
      T2,
      T3,
    );
    expect(d.deleteLocal).toEqual(['k']);
    expect(d.upload).toEqual([]);
  });

  it('ri-aggiunta dopo cancellazione (tombstone + locale) -> upload, tombstone scartata', () => {
    const d = mergeSyncTable(
      mapOf([['k', T2]]),
      mapOf([]),
      setOf(['k']),
      new Map([['k', T1]]),
      T1,
      T3,
    );
    expect(d.upload).toEqual(['k']);
    expect(d.dropTombstones).toContain('k');
    expect(d.deleteLocal).toEqual([]);
  });

  it('solo remoto + tombstone più recente della riga -> cancella remoto', () => {
    const d = mergeSyncTable(
      mapOf([]),
      mapOf([['k', T1]]),
      setOf(['k']),
      new Map([['k', T2]]),
      T1,
      T3,
    );
    expect(d.deleteRemote).toEqual(['k']);
    expect(d.download).toEqual([]);
  });

  it('solo remoto + tombstone più vecchia della riga -> vince il remoto', () => {
    const d = mergeSyncTable(
      mapOf([]),
      mapOf([['k', T3]]),
      setOf(['k']),
      new Map([['k', T1]]),
      T1,
      T3 + 1000,
    );
    expect(d.download).toEqual(['k']);
    expect(d.dropTombstones).toContain('k');
    expect(d.deleteRemote).toEqual([]);
  });

  it('solo remoto + in lastRemote senza tombstone: remoto toccato dopo lastSync -> download', () => {
    const d = mergeSyncTable(mapOf([]), mapOf([['k', T2]]), setOf(['k']), new Map(), T1, T3);
    expect(d.download).toEqual(['k']);
  });

  it('solo remoto + in lastRemote senza tombstone: remoto fermo -> la cancellazione vince', () => {
    const d = mergeSyncTable(mapOf([]), mapOf([['k', T1]]), setOf(['k']), new Map(), T2, T3);
    expect(d.deleteRemote).toEqual(['k']);
  });

  it('tombstone scaduta (>30 giorni) viene scartata e ignorata', () => {
    const old = T1 - SYNC_TOMBSTONE_RETENTION_MS - 1000;
    const d = mergeSyncTable(mapOf([]), mapOf([['k', T1]]), setOf(['k']), new Map([['k', old]]), T1, T3);
    expect(d.dropTombstones).toContain('k');
    // Senza tombstone valida: remoto fermo da lastSync -> cancellazione vince comunque.
    expect(d.deleteRemote).toEqual(['k']);
  });

  it('chiave in nessuno dei due lati -> niente da fare', () => {
    const d = mergeSyncTable(mapOf([]), mapOf([]), setOf(['k']), new Map(), T1, T3);
    expect(d.upload).toEqual([]);
    expect(d.download).toEqual([]);
    expect(d.deleteRemote).toEqual([]);
    expect(d.deleteLocal).toEqual([]);
  });
});

describe('risoluzione shell contro catalogo', () => {
  const candidates: CatalogCandidate[] = [
    { type: 'live', streamId: 7, title: 'Canale Sette', icon: 'http://example.com/icon.png', categoryId: 'cat-1', rawItem: { stream_id: 7, name: 'Canale Sette' } },
    { type: 'vod', streamId: 42, title: 'Il Film', icon: 'http://example.com/film.png', rawItem: { stream_id: 42, name: 'Il Film' } },
    { type: 'series', streamId: 100, title: 'Serie Test', poster: 'http://example.com/cover.png', rawItem: { series_id: 100, name: 'Serie Test' } },
  ];

  it('preferito live risolto: streamId reale, icona, rawItem', () => {
    const sync: SyncableFavorite = { key: 'fav:live:canale sette', type: 'live', title: 'Canale Sette', updatedAt: T1 };
    const out = resolveSyncedFavorite(sync, 'acc-1', candidates);
    expect(out.streamId).toBe(7);
    expect(out.title).toBe('Canale Sette');
    expect(out.icon).toBe('http://example.com/icon.png');
    expect(out.rawItem).toEqual({ stream_id: 7, name: 'Canale Sette' });
    expect(isShellFavorite(out)).toBe(false);
  });

  it('titolo con maiuscole/accenti diversi risolve comunque', () => {
    const sync: SyncableFavorite = { key: 'fav:vod:il film', type: 'vod', title: 'ÌL  FILM', updatedAt: T1 };
    const out = resolveSyncedFavorite(sync, 'acc-1', candidates);
    expect(out.streamId).toBe(42);
  });

  it('tipo diverso non risolve: resta shell', () => {
    const sync: SyncableFavorite = { key: 'fav:vod:canale sette', type: 'vod', title: 'Canale Sette', updatedAt: T1 };
    const out = resolveSyncedFavorite(sync, 'acc-1', candidates);
    expect(isShellFavorite(out)).toBe(true);
    expect(out.streamId).toBe('fav:vod:canale sette');
    expect(out.rawItem).toBeNull();
  });

  it('cronologia VOD risolta: id reale, poster, rawItem', () => {
    const sync: SyncableHistory = { key: 'hist:vod:il film', type: 'vod', title: 'Il Film', currentTime: 120, duration: 600, percent: 20, updatedAt: T1 };
    const out = resolveSyncedHistory(sync, 'acc-1', candidates);
    expect(out.id).toBe('42');
    expect(out.poster).toBe('http://example.com/film.png');
    expect(out.rawItem).toEqual({ stream_id: 42, name: 'Il Film' });
    expect(isShellHistory(out)).toBe(false);
  });

  it('cronologia serie risolta: poster sì, id resta la chiave (episodio non in catalogo)', () => {
    const sync: SyncableHistory = { key: 'hist:series:serie test:s1e1', type: 'series', title: 'Episodio 1', seriesName: 'Serie Test', seasonNum: 1, episodeNum: 1, currentTime: 30, duration: 90, percent: 33, updatedAt: T1 };
    const out = resolveSyncedHistory(sync, 'acc-1', candidates);
    expect(out.poster).toBe('http://example.com/cover.png');
    expect(out.id).toBe('hist:series:serie test:s1e1');
    expect(out.rawItem).toBeUndefined();
    expect(isShellHistory(out)).toBe(true);
  });

  it('cronologia senza match resta shell', () => {
    const sync: SyncableHistory = { key: 'hist:vod:mai visto', type: 'vod', title: 'Mai Visto', currentTime: 0, duration: 0, percent: 0, updatedAt: T1 };
    const out = resolveSyncedHistory(sync, 'acc-1', candidates);
    expect(isShellHistory(out)).toBe(true);
    expect(out.id).toBe('hist:vod:mai visto');
  });
});

describe('syncStatusText', () => {
  it('tutti gli stati hanno un testo italiano', () => {
    expect(syncStatusText({ status: 'idle', lastSyncAt: null })).toBe('Sincronizzazione non attiva');
    expect(syncStatusText({ status: 'syncing', lastSyncAt: null })).toBe('Sincronizzazione in corso…');
    expect(syncStatusText({ status: 'synced', lastSyncAt: T1 })).toMatch(/^Sincronizzato · /);
    expect(syncStatusText({ status: 'offline', lastSyncAt: null })).toBe('Non sincronizzato — offline');
    expect(syncStatusText({ status: 'error', lastSyncAt: null })).toBe('Errore di sincronizzazione, riprovo al prossimo avvio');
  });
});

describe('isNetworkSyncError', () => {
  it('errori di rete -> true, errori applicativi -> false', () => {
    expect(isNetworkSyncError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkSyncError(new Error('NetworkError when attempting to fetch resource.'))).toBe(true);
    expect(isNetworkSyncError(new Error('JWT expired'))).toBe(false);
    expect(isNetworkSyncError({ message: 'violates row-level security policy' })).toBe(false);
  });

  it('oggetto errore semplice di PostgREST (non instanceof Error) -> true', () => {
    // supabase-js converte i fallimenti di rete in
    // `{ message: "TypeError: Failed to fetch", details, ... }`.
    expect(
      isNetworkSyncError({ message: 'TypeError: Failed to fetch', details: 'TypeError: Failed to fetch', hint: '', code: '' }),
    ).toBe(true);
    expect(
      isNetworkSyncError({ message: 'PGRST116: The result contains 0 rows', details: '', hint: '', code: 'PGRST116' }),
    ).toBe(false);
  });
});

// --- Motore con client fittizio ----------------------------------------------

type FakeTable = Record<string, unknown>[];

const makeFakeClient = () => {
  const tables: Record<string, FakeTable> = { favorites: [], watch_history: [] };
  const calls = { select: 0, upsert: 0, delete: 0, from: 0 };
  let throwOnSelect: Error | null = null;
  const client = {
    tables,
    calls,
    setThrowOnSelect(e: Error | null) {
      throwOnSelect = e;
    },
    from: (table: string) => {
      calls.from += 1;
      return {
        select: () => ({
          order: async () => {
            calls.select += 1;
            if (throwOnSelect) throw throwOnSelect;
            return { data: [...tables[table]], error: null };
          },
        }),
        upsert: async (rows: Record<string, unknown>[]) => {
          calls.upsert += 1;
          for (const row of rows) {
            const idx = tables[table].findIndex(
              (r) => r.user_id === row.user_id && r.content_key === row.content_key,
            );
            if (idx >= 0) tables[table][idx] = { ...tables[table][idx], ...row };
            else tables[table].push({ ...row });
          }
          return { error: null };
        },
        delete: () => ({
          in: async (_col: string, keys: string[]) => {
            calls.delete += 1;
            tables[table] = tables[table].filter((r) => !keys.includes(r.content_key as string));
            return { error: null };
          },
        }),
      };
    },
  };
  return client as unknown as SupabaseClient & {
    tables: Record<string, FakeTable>;
    calls: typeof calls;
    setThrowOnSelect: (e: Error | null) => void;
  };
};

const ACC = 'acc-iptv-1';
const USER = 'user-streamix-1';

const favLocal = (overrides: Partial<FavoriteItem> = {}): FavoriteItem => ({
  favId: 'acc-iptv-1_live_7',
  accountId: ACC,
  type: 'live',
  streamId: 7,
  title: 'Canale Sette',
  icon: 'http://example.com/icon.png',
  categoryId: 'cat-1',
  rawItem: { stream_id: 7, name: 'Canale Sette' },
  ...overrides,
});

const histLocal = (overrides: Partial<WatchHistoryItem> = {}): WatchHistoryItem => ({
  id: '42',
  accountId: ACC,
  type: 'vod',
  title: 'Il Film',
  poster: '',
  currentTime: 120,
  duration: 600,
  percent: 20,
  updatedAt: T1,
  ...overrides,
});

describe('StreamixSyncEngine', () => {
  let now: number;

  beforeEach(() => {
    mockStore.clear();
    now = T1;
    vi.restoreAllMocks();
  });

  const makeEngine = (client: SupabaseClient) =>
    new StreamixSyncEngine({
      getClient: () => client,
      now: () => now,
      debounceMs: 5,
      minIntervalMs: 0,
    });

  it('guest: nessuna rete, nessun dato toccato', async () => {
    const client = makeFakeClient();
    const engine = makeEngine(client);
    const summary = await engine.syncNow(ACC);
    expect(summary.applied).toBe(false);
    expect(summary.reason).toBe('guest');
    expect(client.calls.from).toBe(0);
    expect(engine.getStatus().status).toBe('idle');
  });

  it('prima sync: upload locali in cloud, stato synced', async () => {
    const client = makeFakeClient();
    const engine = makeEngine(client);
    engine.setUserId(USER);
    await StorageService.setFavorites(ACC, [favLocal()]);
    await StorageService.setHistory(ACC, [histLocal()]);
    const summary = await engine.syncNow(ACC);
    expect(summary.applied).toBe(true);
    expect(summary.uploadedFav).toBe(1);
    expect(summary.uploadedHist).toBe(1);
    expect(client.tables.favorites).toHaveLength(1);
    expect(client.tables.favorites[0].content_key).toBe('fav:live:canale sette');
    expect(client.tables.favorites[0].series_name).toBeNull();
    expect(client.tables.watch_history).toHaveLength(1);
    expect(engine.getStatus().status).toBe('synced');
    // Locali intatti (con rawItem: la sanitizzazione è solo sul payload).
    expect(await StorageService.getFavorites(ACC)).toHaveLength(1);
  });

  it('seconda sync: riga solo remota viene scaricata (shell senza catalogo)', async () => {
    const client = makeFakeClient();
    const engine = makeEngine(client);
    engine.setUserId(USER);
    const summary1 = await engine.syncNow(ACC);
    expect(summary1.applied).toBe(true);
    // Riga aggiunta da "un altro dispositivo" direttamente in cloud.
    client.tables.favorites.push({
      user_id: USER,
      content_key: 'fav:vod:il film',
      type: 'vod',
      title: 'Il Film',
      series_name: null,
      season: null,
      episode: null,
      updated_at: new Date(T2).toISOString(),
    });
    now = T2;
    const summary2 = await engine.syncNow(ACC, [], { force: true });
    expect(summary2.downloadedFav).toBe(1);
    const favs = await StorageService.getFavorites(ACC);
    expect(favs).toHaveLength(1);
    expect(favs[0].title).toBe('Il Film');
    expect(isShellFavorite(favs[0])).toBe(true);
  });

  it('last-write-wins: locale più recente sovrascrive il remoto', async () => {
    const client = makeFakeClient();
    const engine = makeEngine(client);
    engine.setUserId(USER);
    await StorageService.setHistory(ACC, [histLocal({ currentTime: 100, updatedAt: T1 })]);
    await engine.syncNow(ACC);
    // Il remoto è fermo a T1; il locale avanza a T2.
    now = T2;
    await StorageService.setHistory(ACC, [histLocal({ currentTime: 300, updatedAt: T2 })]);
    const summary = await engine.syncNow(ACC, [], { force: true });
    expect(summary.uploadedHist).toBe(1);
    expect(client.tables.watch_history[0].current_time).toBe(300);
  });

  it('last-write-wins: remoto più recente sovrascrive il locale', async () => {
    const client = makeFakeClient();
    const engine = makeEngine(client);
    engine.setUserId(USER);
    await StorageService.setHistory(ACC, [histLocal({ currentTime: 100, updatedAt: T1 })]);
    await engine.syncNow(ACC);
    // Il remoto avanza a T2 (altro dispositivo).
    client.tables.watch_history[0] = {
      ...client.tables.watch_history[0],
      current_time: 400,
      updated_at: new Date(T2).toISOString(),
    };
    now = T2;
    const summary = await engine.syncNow(ACC, [], { force: true });
    expect(summary.downloadedHist).toBe(1);
    const hist = await StorageService.getHistory(ACC);
    expect(hist[0].currentTime).toBe(400);
  });

  it('cancellazione locale propagata: tombstone -> riga remota cancellata', async () => {
    const client = makeFakeClient();
    const engine = makeEngine(client);
    engine.setUserId(USER);
    await StorageService.setFavorites(ACC, [favLocal()]);
    await engine.syncNow(ACC);
    expect(client.tables.favorites).toHaveLength(1);
    // Rimozione locale + tombstone (come farebbe App.tsx).
    await StorageService.setFavorites(ACC, []);
    engine.recordFavoriteDeleted('fav:live:canale sette');
    await sleep(10);
    now = T2;
    const summary = await engine.syncNow(ACC, [], { force: true });
    expect(summary.deletedRemoteFav).toBe(1);
    expect(client.tables.favorites).toHaveLength(0);
  });

  it('cancellazione remota propagata: riga sparita in cloud -> sparisce in locale', async () => {
    const client = makeFakeClient();
    const engine = makeEngine(client);
    engine.setUserId(USER);
    await StorageService.setFavorites(ACC, [favLocal()]);
    await engine.syncNow(ACC);
    // "Altro dispositivo" cancella la riga in cloud.
    client.tables.favorites = [];
    now = T2;
    const summary = await engine.syncNow(ACC, [], { force: true });
    expect(summary.deletedLocalFav).toBe(1);
    expect(await StorageService.getFavorites(ACC)).toHaveLength(0);
  });

  it('offline: errore di rete -> stato offline, locali intatti, nessuna scrittura', async () => {
    const client = makeFakeClient();
    const engine = makeEngine(client);
    engine.setUserId(USER);
    await StorageService.setFavorites(ACC, [favLocal()]);
    client.setThrowOnSelect(new TypeError('Failed to fetch'));
    const summary = await engine.syncNow(ACC);
    expect(summary.applied).toBe(false);
    expect(summary.reason).toBe('offline');
    expect(engine.getStatus().status).toBe('offline');
    expect(client.tables.favorites).toHaveLength(0);
    expect(await StorageService.getFavorites(ACC)).toHaveLength(1);
    // Rete tornata: la sync successiva riesce.
    client.setThrowOnSelect(null);
    const summary2 = await engine.syncNow(ACC, [], { force: true });
    expect(summary2.applied).toBe(true);
    expect(client.tables.favorites).toHaveLength(1);
  });

  it('payload non sicuro: upload bloccato, locali intatti, stato error', async () => {
    const client = makeFakeClient();
    const engine = makeEngine(client);
    engine.setUserId(USER);
    const evil = favLocal({ title: 'http://utente:segreta@provider.fittizio/film' });
    await StorageService.setFavorites(ACC, [evil]);
    const summary = await engine.syncNow(ACC);
    expect(summary.applied).toBe(false);
    expect(summary.reason).toBe('error');
    expect(engine.getStatus().status).toBe('error');
    expect(client.tables.favorites).toHaveLength(0);
    expect(await StorageService.getFavorites(ACC)).toHaveLength(1);
  });

  it('logout (setUserId null) dopo scheduleSync: nessuna rete', async () => {
    const client = makeFakeClient();
    const engine = makeEngine(client);
    engine.setUserId(USER);
    await StorageService.setFavorites(ACC, [favLocal()]);
    engine.scheduleSync(ACC);
    engine.setUserId(null);
    await sleep(30);
    expect(client.calls.select).toBe(0);
    expect(client.tables.favorites).toHaveLength(0);
  });

  it('scheduleSync con debounce: due modifiche ravvicinate -> una sola sync', async () => {
    const client = makeFakeClient();
    const engine = makeEngine(client);
    engine.setUserId(USER);
    await StorageService.setFavorites(ACC, [favLocal()]);
    engine.scheduleSync(ACC);
    engine.scheduleSync(ACC);
    await sleep(50);
    expect(client.calls.select).toBe(2); // favorites + history in UNA sync
    expect(client.tables.favorites).toHaveLength(1);
  });

  it('resolveShells: shell risolta contro il catalogo', async () => {
    const client = makeFakeClient();
    const engine = makeEngine(client);
    engine.setUserId(USER);
    const shell = {
      favId: 'acc-iptv-1_live_fav:live:canale sette',
      accountId: ACC,
      type: 'live' as const,
      streamId: 'fav:live:canale sette',
      title: 'Canale Sette',
      rawItem: null,
    };
    await StorageService.setFavorites(ACC, [shell]);
    const resolved = await engine.resolveShells(ACC, [
      { type: 'live', streamId: 7, title: 'Canale Sette', rawItem: { stream_id: 7, name: 'Canale Sette' } },
    ]);
    expect(resolved).toBe(1);
    const favs = await StorageService.getFavorites(ACC);
    expect(favs[0].streamId).toBe(7);
    expect(isShellFavorite(favs[0])).toBe(false);
  });

  it('onSyncRun: chiamata a fine sync con il riepilogo (download compreso)', async () => {
    const client = makeFakeClient();
    const seen: { downloadedFav: number; downloadedHist: number }[] = [];
    const engine = new StreamixSyncEngine({
      getClient: () => client,
      now: () => now,
      debounceMs: 5,
      minIntervalMs: 0,
      onSyncRun: (s) => seen.push({ downloadedFav: s.downloadedFav, downloadedHist: s.downloadedHist }),
    });
    engine.setUserId(USER);
    await engine.syncNow(ACC);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toEqual({ downloadedFav: 0, downloadedHist: 0 });
    // Riga aggiunta da "un altro dispositivo": la sync la scarica e
    // l'hook lo segnala (l'app ricarica le liste).
    client.tables.favorites.push({
      user_id: USER,
      content_key: 'fav:vod:il film',
      type: 'vod',
      title: 'Il Film',
      series_name: null,
      season: null,
      episode: null,
      updated_at: new Date(T2).toISOString(),
    });
    now = T2;
    await engine.syncNow(ACC, [], { force: true });
    expect(seen).toHaveLength(2);
    expect(seen[1]).toEqual({ downloadedFav: 1, downloadedHist: 0 });
  });

  it('chiave duplicata in locale (shell + voce reale): vince la più recente', async () => {
    // Scenario live Blocco 8: B scarica la posizione 26 s (shell, id =
    // chiave), poi riproduce e salva 40 s (voce reale, id provider).
    // In locale restano DUE voci con la stessa chiave contenuto: la
    // sync deve caricare 40 s, non la shell stantia, e riunire le due
    // voci in una sola.
    const client = makeFakeClient();
    const engine = makeEngine(client);
    engine.setUserId(USER);
    const shell = histLocal({
      id: 'hist:series:serie test:s1e1',
      type: 'series',
      title: 'Pilota',
      seriesName: 'Serie Test',
      seasonNum: 1,
      episodeNum: 1,
      currentTime: 26,
      duration: 90,
      percent: 28,
      updatedAt: T1,
    });
    const real = histLocal({
      id: '1001',
      type: 'series',
      title: 'Pilota',
      seriesName: 'Serie Test',
      seasonNum: 1,
      episodeNum: 1,
      currentTime: 40,
      duration: 90,
      percent: 44,
      updatedAt: T2,
    });
    await StorageService.setHistory(ACC, [real, shell]);
    client.tables.watch_history.push({
      user_id: USER,
      content_key: 'hist:series:serie test:s1e1',
      type: 'series',
      title: 'Pilota',
      series_name: 'Serie Test',
      season: 1,
      episode: 1,
      current_time: 26,
      duration: 90,
      percent: 28,
      updated_at: new Date(T1).toISOString(),
    });
    now = T2;
    const summary = await engine.syncNow(ACC, [], { force: true });
    expect(summary.uploadedHist).toBe(1);
    expect(client.tables.watch_history).toHaveLength(1);
    expect(client.tables.watch_history[0].current_time).toBe(40);
    const hist = await StorageService.getHistory(ACC);
    expect(hist).toHaveLength(1);
    expect(hist[0].id).toBe('1001');
    expect(hist[0].currentTime).toBe(40);
  });

  it('intervallo minimo: sync automatica ravvicinata viene rimandata', async () => {
    const client = makeFakeClient();
    const engine = new StreamixSyncEngine({
      getClient: () => client,
      now: () => now,
      debounceMs: 5,
      minIntervalMs: 60000,
    });
    engine.setUserId(USER);
    const s1 = await engine.syncNow(ACC, [], { force: true });
    expect(s1.applied).toBe(true);
    const s2 = await engine.syncNow(ACC);
    expect(s2.applied).toBe(false);
    expect(s2.reason).toBe('skipped-interval');
    const s3 = await engine.syncNow(ACC, [], { force: true });
    expect(s3.applied).toBe(true);
  });
});
