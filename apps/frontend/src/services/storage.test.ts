import { beforeEach, describe, expect, it, vi } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  CACHE_MAX_BYTES,
  CACHE_MAX_ENTRIES,
  StorageService
} from './storage';
import type { Account } from '../types';

// Store in memoria condiviso tra il mock di AsyncStorage e i test.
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
    multiGet: vi.fn(async (keys: string[]) =>
      keys.map(key => [key, mockStore.get(key) ?? null])
    ),
    multiSet: vi.fn(async (pairs: [string, string][]) => {
      pairs.forEach(([key, value]) => mockStore.set(key, value));
    }),
    multiRemove: vi.fn(async (keys: string[]) => {
      keys.forEach(key => mockStore.delete(key));
    })
  }
}));

const makeAccount = (id: string, name = 'Account test'): Account => ({
  id,
  name,
  accountType: 'xtream',
  host: 'http://example.com',
  username: 'user',
  password: 'pass',
  useProxy: true,
  createdAt: Date.now()
});

beforeEach(() => {
  mockStore.clear();
});

describe('StorageService — account', () => {
  it('salva e rilegge gli account, il più recente per primo', async () => {
    await StorageService.saveAccount(makeAccount('acc-1', 'Primo'));
    await StorageService.saveAccount(makeAccount('acc-2', 'Secondo'));

    const accounts = await StorageService.getAccounts();
    expect(accounts.map(a => a.id)).toEqual(['acc-2', 'acc-1']);
    expect(await StorageService.getActiveAccountId()).toBe('acc-2');
  });

  it('salvare due volte lo stesso account lo aggiorna senza duplicarlo', async () => {
    await StorageService.saveAccount(makeAccount('acc-1', 'Vecchio nome'));
    await StorageService.saveAccount(makeAccount('acc-1', 'Nuovo nome'));

    const accounts = await StorageService.getAccounts();
    expect(accounts).toHaveLength(1);
    expect(accounts[0].name).toBe('Nuovo nome');
  });

  it('cancellare un account rimuove anche attivo, preferiti, cronologia e cache', async () => {
    const accId = 'acc-del';
    await StorageService.saveAccount(makeAccount(accId));
    await StorageService.toggleFavorite(accId, { stream_id: 1, name: 'Rai 1' }, 'live');
    await StorageService.saveWatchProgress(accId, {
      id: 'vod-1',
      type: 'vod',
      title: 'Film'
    });
    await StorageService.cacheCategories(accId, 'live', [
      { category_id: 'nazionali', category_name: 'Nazionali' }
    ]);

    await StorageService.deleteAccount(accId);

    expect(await StorageService.getAccounts()).toHaveLength(0);
    expect(await StorageService.getActiveAccountId()).toBeNull();
    expect(await StorageService.getFavorites(accId)).toHaveLength(0);
    expect(await StorageService.getHistory(accId)).toHaveLength(0);
    expect(await StorageService.getCachedCategories(accId, 'live')).toBeNull();
  });
});

describe('StorageService — preferiti', () => {
  const accId = 'acc-fav';

  it('toggle on/off e isFavorite', async () => {
    const item = { stream_id: 7, name: 'Rai 1', stream_icon: '', category_id: 'nazionali' };

    expect(await StorageService.isFavorite(accId, 7, 'live')).toBe(false);

    expect(await StorageService.toggleFavorite(accId, item, 'live')).toBe(true);
    expect(await StorageService.isFavorite(accId, 7, 'live')).toBe(true);
    expect(await StorageService.getFavorites(accId)).toHaveLength(1);

    expect(await StorageService.toggleFavorite(accId, item, 'live')).toBe(false);
    expect(await StorageService.isFavorite(accId, 7, 'live')).toBe(false);
    expect(await StorageService.getFavorites(accId)).toHaveLength(0);
  });

  it('stesso stream id con tipi diversi sono preferiti indipendenti', async () => {
    const item = { stream_id: 7, name: 'Rai 1' };
    await StorageService.toggleFavorite(accId, item, 'live');
    await StorageService.toggleFavorite(accId, item, 'vod');

    expect(await StorageService.getFavorites(accId)).toHaveLength(2);
    expect(await StorageService.isFavorite(accId, 7, 'live')).toBe(true);
    expect(await StorageService.isFavorite(accId, 7, 'vod')).toBe(true);
  });
});

describe('StorageService — cronologia', () => {
  const accId = 'acc-hist';

  it('salva il progresso e lo aggiorna senza duplicare la voce', async () => {
    await StorageService.saveWatchProgress(accId, {
      id: 'vod-1',
      type: 'vod',
      title: 'Film 1',
      currentTime: 5,
      duration: 100,
      percent: 5
    });
    await StorageService.saveWatchProgress(accId, {
      id: 'vod-2',
      type: 'vod',
      title: 'Film 2',
      currentTime: 0,
      duration: 90,
      percent: 0
    });
    await StorageService.saveWatchProgress(accId, {
      id: 'vod-1',
      type: 'vod',
      title: 'Film 1',
      currentTime: 50,
      duration: 100,
      percent: 50
    });

    const history = await StorageService.getHistory(accId);
    expect(history).toHaveLength(2);
    expect(history[0].id).toBe('vod-1'); // il più recente per primo
    expect(history[0].currentTime).toBe(50);
  });

  it('tiene al massimo 50 voci, le più vecchie vengono scartate', async () => {
    for (let i = 0; i < 55; i++) {
      await StorageService.saveWatchProgress(accId, {
        id: `vod-${i}`,
        type: 'vod',
        title: `Film ${i}`,
        currentTime: 0,
        duration: 100,
        percent: 0
      });
    }

    const history = await StorageService.getHistory(accId);
    expect(history).toHaveLength(50);
    expect(history[0].id).toBe('vod-54');
    expect(history[49].id).toBe('vod-5');
    expect(history.some(h => h.id === 'vod-0')).toBe(false);
  });

  it('removeHistoryItem e clearHistory', async () => {
    await StorageService.saveWatchProgress(accId, {
      id: 'vod-1',
      type: 'vod',
      title: 'Film 1'
    });
    await StorageService.saveWatchProgress(accId, {
      id: 'vod-2',
      type: 'vod',
      title: 'Film 2'
    });

    await StorageService.removeHistoryItem(accId, 'vod-1');
    expect((await StorageService.getHistory(accId)).map(h => h.id)).toEqual([
      'vod-2'
    ]);

    await StorageService.clearHistory(accId);
    expect(await StorageService.getHistory(accId)).toHaveLength(0);
  });
});

describe('StorageService — cache con TTL', () => {
  it('categorie: cache fresca letta, cache scaduta (24 h) ignorata', async () => {
    const accId = 'acc-ttl-cat';
    const cats = [{ category_id: 'nazionali', category_name: 'Nazionali' }];

    await StorageService.cacheCategories(accId, 'live', cats);
    expect(await StorageService.getCachedCategories(accId, 'live')).toEqual(cats);

    // Seed diretto in AsyncStorage con timestamp vecchio (bypassa la
    // cache in memoria, che per questo account è vuota).
    const expiredKey = `iptv_v2_cat_${accId}_vod`;
    mockStore.set(
      expiredKey,
      JSON.stringify({ data: cats, timestamp: Date.now() - 25 * 60 * 60 * 1000 })
    );
    expect(await StorageService.getCachedCategories(accId, 'vod')).toBeNull();
  });

  it('categorie: cache fresca letta anche da AsyncStorage (senza memoria)', async () => {
    const accId = 'acc-ttl-cat-fresh';
    const cats = [{ category_id: 'film', category_name: 'Film' }];
    mockStore.set(
      `iptv_v2_cat_${accId}_vod`,
      JSON.stringify({ data: cats, timestamp: Date.now() - 1000 })
    );

    expect(await StorageService.getCachedCategories(accId, 'vod')).toEqual(cats);
  });

  it('stream: cache scaduta (6 h) ignorata', async () => {
    const accId = 'acc-ttl-str';
    const streams = [{ stream_id: 1, name: 'Rai 1' }];

    await StorageService.cacheStreams(accId, 'live', 'all', streams);
    expect(await StorageService.getCachedStreams(accId, 'live', 'all')).toEqual(
      streams
    );

    mockStore.set(
      `iptv_v2_str_${accId}_live_all2`,
      JSON.stringify({ data: streams, timestamp: Date.now() - 7 * 60 * 60 * 1000 })
    );
    expect(await StorageService.getCachedStreams(accId, 'live', 'all2')).toBeNull();
  });

  it('clearCache svuota memoria e AsyncStorage', async () => {
    const accId = 'acc-clear';
    await StorageService.cacheCategories(accId, 'live', [
      { category_id: 'nazionali', category_name: 'Nazionali' }
    ]);
    await StorageService.cacheStreams(accId, 'live', 'all', [
      { stream_id: 1, name: 'Rai 1' }
    ]);

    await StorageService.clearCache(accId);

    expect(await StorageService.getCachedCategories(accId, 'live')).toBeNull();
    expect(await StorageService.getCachedStreams(accId, 'live', 'all')).toBeNull();
  });
});

describe('StorageService — cap cache locale', () => {
  // Semina diretta in AsyncStorage (bypassa il servizio): le voci hanno
  // timestamp crescente, quindi la prima è la più vecchia.
  const seedCacheEntry = (key: string, timestamp: number, bodyLength: number) => {
    mockStore.set(
      key,
      JSON.stringify({ data: 'x'.repeat(bodyLength), timestamp })
    );
  };
  const cacheKeys = () =>
    [...mockStore.keys()].filter(
      k => k.startsWith('iptv_v2_cat_') || k.startsWith('iptv_v2_str_')
    );
  const cacheBytes = () =>
    cacheKeys().reduce((sum, k) => sum + (mockStore.get(k)?.length ?? 0), 0);
  const quotaError = () => {
    const e = new Error('QuotaExceededError: localStorage quota exceeded');
    e.name = 'QuotaExceededError';
    return e;
  };

  it('eviction al superamento del cap di voci: la più vecchia va, le altre restano', async () => {
    const accId = 'acc-cap-count';
    const now = Date.now();
    // Dati utente: non devono mai essere toccati dall'eviction.
    mockStore.set('iptv_v2_accounts', JSON.stringify([makeAccount(accId)]));
    mockStore.set(`iptv_v2_fav_${accId}`, JSON.stringify([{ favId: 'x' }]));
    mockStore.set(`iptv_v2_history_${accId}`, JSON.stringify([{ id: 'h1' }]));
    for (let i = 0; i < CACHE_MAX_ENTRIES; i++) {
      seedCacheEntry(
        `iptv_v2_str_${accId}_live_cat-${i}`,
        now - (CACHE_MAX_ENTRIES - i) * 1000,
        10
      );
    }

    await StorageService.cacheStreams(accId, 'live', 'nuova-cat', [
      { stream_id: 1, name: 'Rai 1' }
    ]);

    expect(cacheKeys()).toHaveLength(CACHE_MAX_ENTRIES);
    expect(mockStore.has(`iptv_v2_str_${accId}_live_cat-0`)).toBe(false);
    expect(mockStore.has(`iptv_v2_str_${accId}_live_cat-1`)).toBe(true);
    expect(
      mockStore.has(`iptv_v2_str_${accId}_live_cat-${CACHE_MAX_ENTRIES - 1}`)
    ).toBe(true);
    expect(mockStore.has(`iptv_v2_str_${accId}_live_nuova-cat`)).toBe(true);
    expect(mockStore.has('iptv_v2_accounts')).toBe(true);
    expect(mockStore.has(`iptv_v2_fav_${accId}`)).toBe(true);
    expect(mockStore.has(`iptv_v2_history_${accId}`)).toBe(true);
    // La cache resta leggibile dopo l'eviction.
    expect(await StorageService.getCachedStreams(accId, 'live', 'nuova-cat')).toEqual([
      { stream_id: 1, name: 'Rai 1' }
    ]);
    expect(
      await StorageService.getCachedStreams(
        accId,
        'live',
        `cat-${CACHE_MAX_ENTRIES - 1}`
      )
    ).toEqual('x'.repeat(10));
  });

  it('eviction al superamento del cap di byte: il totale resta sotto il cap', async () => {
    const accId = 'acc-cap-bytes';
    const now = Date.now();
    const big = Math.floor(CACHE_MAX_BYTES / 4) + 1000;
    for (let i = 0; i < 4; i++) {
      seedCacheEntry(`iptv_v2_str_${accId}_live_cat-${i}`, now - (4 - i) * 1000, big);
    }
    expect(cacheBytes()).toBeGreaterThan(CACHE_MAX_BYTES);

    await StorageService.cacheStreams(accId, 'live', 'nuova-cat', [
      { stream_id: 1, name: 'Rai 1' }
    ]);

    expect(cacheBytes()).toBeLessThanOrEqual(CACHE_MAX_BYTES);
    expect(mockStore.has(`iptv_v2_str_${accId}_live_cat-0`)).toBe(false);
    expect(mockStore.has(`iptv_v2_str_${accId}_live_cat-3`)).toBe(true);
    expect(mockStore.has(`iptv_v2_str_${accId}_live_nuova-cat`)).toBe(true);
  });

  it('le voci scadute vengono rimosse per prime, anche sotto i limiti', async () => {
    const accId = 'acc-cap-expired';
    const now = Date.now();
    seedCacheEntry(`iptv_v2_cat_${accId}_live`, now - 25 * 60 * 60 * 1000, 10); // scaduta (TTL 24 h)
    seedCacheEntry(`iptv_v2_cat_${accId}_vod`, now - 1000, 10); // fresca

    await StorageService.cacheCategories(accId, 'series', [
      { category_id: 's1', category_name: 'Serie' }
    ]);

    expect(mockStore.has(`iptv_v2_cat_${accId}_live`)).toBe(false);
    expect(mockStore.has(`iptv_v2_cat_${accId}_vod`)).toBe(true);
    expect(await StorageService.getCachedCategories(accId, 'series')).toEqual([
      { category_id: 's1', category_name: 'Serie' }
    ]);
  });

  it('quota piena: eviction delle più vecchie + riprova, senza warning', async () => {
    const accId = 'acc-cap-quota';
    const now = Date.now();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      seedCacheEntry(`iptv_v2_str_${accId}_live_vecchia`, now - 10000, 200);
      seedCacheEntry(`iptv_v2_str_${accId}_live_recente`, now - 1000, 10);
      vi.mocked(AsyncStorage.setItem).mockRejectedValueOnce(quotaError());

      await StorageService.cacheStreams(accId, 'live', 'nuova-cat', [
        { stream_id: 1, name: 'Rai 1' }
      ]);

      expect(mockStore.has(`iptv_v2_str_${accId}_live_vecchia`)).toBe(false);
      expect(mockStore.has(`iptv_v2_str_${accId}_live_recente`)).toBe(true);
      expect(mockStore.has(`iptv_v2_str_${accId}_live_nuova-cat`)).toBe(true);
      expect(await StorageService.getCachedStreams(accId, 'live', 'nuova-cat')).toEqual([
        { stream_id: 1, name: 'Rai 1' }
      ]);
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('quota persistente: warning visibile, nessun crash, la cache resta leggibile', async () => {
    const accId = 'acc-cap-quota2';
    const now = Date.now();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      seedCacheEntry(`iptv_v2_str_${accId}_live_vecchia`, now - 10000, 200);
      seedCacheEntry(`iptv_v2_str_${accId}_live_recente`, now - 1000, 10);
      vi.mocked(AsyncStorage.setItem).mockRejectedValueOnce(quotaError());
      vi.mocked(AsyncStorage.setItem).mockRejectedValueOnce(quotaError());

      await expect(
        StorageService.cacheStreams(accId, 'live', 'nuova-cat', [
          { stream_id: 1, name: 'Rai 1' }
        ])
      ).resolves.toBeUndefined();

      expect(warnSpy).toHaveBeenCalled();
      expect(String(warnSpy.mock.calls[0]?.[0] ?? '')).toMatch(/cache/i);
      // La voce più vecchia è stata liberata nel tentativo di fare spazio.
      expect(mockStore.has(`iptv_v2_str_${accId}_live_vecchia`)).toBe(false);
      // La voce recente non toccata resta leggibile da AsyncStorage…
      expect(await StorageService.getCachedStreams(accId, 'live', 'recente')).toEqual(
        'x'.repeat(10)
      );
      // …e la voce nuova resta leggibile dalla cache in memoria della sessione.
      expect(await StorageService.getCachedStreams(accId, 'live', 'nuova-cat')).toEqual([
        { stream_id: 1, name: 'Rai 1' }
      ]);
    } finally {
      warnSpy.mockRestore();
    }
  });
});
