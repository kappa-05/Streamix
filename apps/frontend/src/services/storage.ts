import AsyncStorage from '@react-native-async-storage/async-storage';
import { Account, Category, FavoriteItem, MediaType, WatchHistoryItem } from '../types';

const PREFIX = 'iptv_v2_';
const KEYS = {
  ACCOUNTS: `${PREFIX}accounts`,
  ACTIVE_ACCOUNT: `${PREFIX}active_account_id`,
  CATEGORIES_CACHE: (accId: string, type: MediaType) => `${PREFIX}cat_${accId}_${type}`,
  STREAMS_CACHE: (accId: string, type: MediaType, catId: string) => `${PREFIX}str_${accId}_${type}_${catId}`,
  FAVORITES: (accId: string) => `${PREFIX}fav_${accId}`,
  HISTORY: (accId: string) => `${PREFIX}history_${accId}`,
  NEW_CONTENT: (accId: string) => `${PREFIX}new_content_${accId}`
};

// High-speed in-memory cache for instant O(1) tab and category switching without JSON re-parsing
const memoryCache = new Map<string, { data: any; timestamp: number }>();

// --- LIMITI DELLA CACHE DEI CATALOGHI (Blocco 10) ---
// localStorage su Web è tipicamente ~5 MB per origine (e anche AsyncStorage
// nativo è limitato): la cache dei cataloghi è limitata a 3 MB stimati e
// 200 voci, così restano ~2 MB di margine per account, preferiti e
// cronologia. Il limite in voci copre anche 1-2 account di provider
// grandi (decine di categorie per tipo + chiavi 'all'); il limite in byte
// è quello che conta davvero e scatta per primo. Le voci scadute (TTL)
// vengono rimosse per prime, poi le più vecchie (LRU per timestamp).
// Il cap riguarda SOLO le chiavi di cache dei cataloghi (cat_/str_): i
// dati utente (account, preferiti, cronologia, new-content) non vengono
// mai toccati dall'eviction.
export const CACHE_MAX_ENTRIES = 200;
export const CACHE_MAX_BYTES = 3 * 1024 * 1024;
const CACHE_TTL_MS: Record<'cat' | 'str', number> = {
  cat: 24 * 60 * 60 * 1000,
  str: 6 * 60 * 60 * 1000
};

const isCacheKey = (key: string): boolean =>
  key.startsWith(`${PREFIX}cat_`) || key.startsWith(`${PREFIX}str_`);

const cacheKeyKind = (key: string): 'cat' | 'str' | null => {
  if (key.startsWith(`${PREFIX}cat_`)) return 'cat';
  if (key.startsWith(`${PREFIX}str_`)) return 'str';
  return null;
};

const isQuotaError = (e: unknown): boolean => {
  if (!e || typeof e !== 'object') return false;
  const name = (e as { name?: unknown }).name;
  const message = (e as { message?: unknown }).message;
  return (
    name === 'QuotaExceededError' ||
    (typeof message === 'string' && /quota/i.test(message))
  );
};

export class StorageService {
  // --- ACCOUNTS ---
  static async getAccounts(): Promise<Account[]> {
    try {
      const raw = await AsyncStorage.getItem(KEYS.ACCOUNTS);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  static async saveAccount(account: Account): Promise<void> {
    try {
      const accounts = await this.getAccounts();
      const existingIdx = accounts.findIndex(a => a.id === account.id);
      if (existingIdx >= 0) {
        accounts[existingIdx] = account;
      } else {
        accounts.unshift(account);
      }
      await AsyncStorage.setItem(KEYS.ACCOUNTS, JSON.stringify(accounts));
      await this.setActiveAccountId(account.id);
    } catch (e) {
      console.error('Failed to save account:', e);
    }
  }

  static async deleteAccount(id: string): Promise<void> {
    try {
      const accounts = await this.getAccounts();
      const filtered = accounts.filter(a => a.id !== id);
      await AsyncStorage.setItem(KEYS.ACCOUNTS, JSON.stringify(filtered));
      const activeId = await this.getActiveAccountId();
      if (activeId === id) {
        await AsyncStorage.removeItem(KEYS.ACTIVE_ACCOUNT);
      }

      // Remove all account-scoped data, including cached provider responses that
      // can contain stream URLs and metadata from the removed account.
      const allKeys = await AsyncStorage.getAllKeys();
      const accountKeys = allKeys.filter(key =>
        key === KEYS.FAVORITES(id) ||
        key === KEYS.HISTORY(id) ||
        key.startsWith(`${PREFIX}cat_${id}_`) ||
        key.startsWith(`${PREFIX}str_${id}_`)
      );
      if (accountKeys.length > 0) {
        await AsyncStorage.multiRemove(accountKeys);
      }
      for (const key of memoryCache.keys()) {
        if (key.startsWith(`${PREFIX}cat_${id}_`) || key.startsWith(`${PREFIX}str_${id}_`)) {
          memoryCache.delete(key);
        }
      }
    } catch (e) {
      console.error('Failed to delete account:', e);
    }
  }

  static async getActiveAccountId(): Promise<string | null> {
    try {
      return await AsyncStorage.getItem(KEYS.ACTIVE_ACCOUNT);
    } catch {
      return null;
    }
  }

  static async setActiveAccountId(id: string): Promise<void> {
    try {
      await AsyncStorage.setItem(KEYS.ACTIVE_ACCOUNT, id);
    } catch (e) {
      console.error('Failed to set active account:', e);
    }
  }

  // --- CATEGORIES CACHE ---
  static async getCachedCategories(accId: string, type: MediaType): Promise<Category[] | null> {
    const key = KEYS.CATEGORIES_CACHE(accId, type);
    const inMem = memoryCache.get(key);
    if (inMem && Date.now() - inMem.timestamp < 24 * 60 * 60 * 1000) {
      return inMem.data;
    }

    try {
      const raw = await AsyncStorage.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (Date.now() - parsed.timestamp < 24 * 60 * 60 * 1000) {
        this.memoryCacheSet(key, parsed);
        return parsed.data;
      }
      return null;
    } catch {
      return null;
    }
  }

  static async cacheCategories(accId: string, type: MediaType, data: Category[]): Promise<void> {
    const key = KEYS.CATEGORIES_CACHE(accId, type);
    this.memoryCacheSet(key, { data, timestamp: Date.now() });
    await this.writeCacheEntry(
      key,
      JSON.stringify({ data, timestamp: Date.now() })
    );
  }

  // --- STREAMS CACHE ---
  static async getCachedStreams(accId: string, type: MediaType, catId: string): Promise<any[] | null> {
    const key = KEYS.STREAMS_CACHE(accId, type, catId);
    const inMem = memoryCache.get(key);
    if (inMem && Date.now() - inMem.timestamp < 6 * 60 * 60 * 1000) {
      return inMem.data;
    }

    try {
      const raw = await AsyncStorage.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (Date.now() - parsed.timestamp < 6 * 60 * 60 * 1000) {
        this.memoryCacheSet(key, parsed);
        return parsed.data;
      }
      return null;
    } catch {
      return null;
    }
  }

  static async cacheStreams(accId: string, type: MediaType, catId: string, data: any[]): Promise<void> {
    const key = KEYS.STREAMS_CACHE(accId, type, catId);
    this.memoryCacheSet(key, { data, timestamp: Date.now() });
    await this.writeCacheEntry(
      key,
      JSON.stringify({ data, timestamp: Date.now() })
    );
  }

  // --- CACHE: limiti ed eviction (Blocco 10) ---

  // Scrittura nella cache in memoria con cap: le voci più vecchie vengono
  // scartate (la Map mantiene l'ordine di inserimento). Rileggere da
  // AsyncStorage resta possibile, quindi al massimo si perde
  // un'ottimizzazione, non dei dati.
  private static memoryCacheSet(key: string, value: { data: any; timestamp: number }): void {
    memoryCache.set(key, value);
    while (memoryCache.size > CACHE_MAX_ENTRIES) {
      const oldest = memoryCache.keys().next().value;
      if (oldest === undefined) break;
      memoryCache.delete(oldest);
    }
  }

  // Scrive una voce di cache su AsyncStorage rispettando i limiti. Se lo
  // spazio è pieno (quota), libera le voci più vecchie e riprova una sola
  // volta; se fallisce ancora, avvisa in console e continua a funzionare
  // senza cache persistente (la cache in memoria resta valida per la
  // sessione). Non lancia mai: la cache è un'ottimizzazione, non un
  // requisito per l'app.
  private static async writeCacheEntry(key: string, payload: string): Promise<void> {
    try {
      await this.enforceCacheLimits(key, payload.length);
      await AsyncStorage.setItem(key, payload);
    } catch (e) {
      if (isQuotaError(e)) {
        try {
          await this.evictOldestForQuota(key, payload.length);
          await AsyncStorage.setItem(key, payload);
          return;
        } catch (e2) {
          console.warn(
            'Streamix: impossibile salvare la cache (spazio esaurito anche dopo eviction):',
            key,
            e2
          );
          return;
        }
      }
      console.warn('Streamix: impossibile salvare la cache:', key, e);
    }
  }

  private static async getCacheEntriesMeta(): Promise<
    Array<{ key: string; timestamp: number; size: number; expired: boolean }>
  > {
    const allKeys = await AsyncStorage.getAllKeys();
    const cacheKeys = allKeys.filter(isCacheKey);
    if (cacheKeys.length === 0) return [];
    const pairs = await AsyncStorage.multiGet(cacheKeys);
    const now = Date.now();
    return pairs.map(([key, raw]) => {
      let timestamp = 0;
      try {
        const parsed = raw ? JSON.parse(raw) : null;
        if (parsed && typeof parsed.timestamp === 'number') {
          timestamp = parsed.timestamp;
        }
      } catch {
        // Voce illeggibile: trattata come la più vecchia (evitta per prima).
      }
      const kind = cacheKeyKind(key);
      const ttl = kind ? CACHE_TTL_MS[kind] : 0;
      return {
        key,
        timestamp,
        size: raw ? raw.length : 0,
        expired: timestamp > 0 && now - timestamp > ttl
      };
    });
  }

  private static async evictCacheEntries(keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    for (const key of keys) memoryCache.delete(key);
    await AsyncStorage.multiRemove(keys);
  }

  // Rimuove le voci di cache più vecchie finché non restano al massimo
  // CACHE_MAX_ENTRIES voci e CACHE_MAX_BYTES byte stimati, contando la
  // voce in arrivo (`excludeKey` / `incomingBytes`). Le voci scadute
  // vengono rimosse per prime (peso morto: i getter le ignorano già),
  // poi le più vecchie. Non tocca mai le chiavi non di cache.
  private static async enforceCacheLimits(excludeKey: string, incomingBytes: number): Promise<void> {
    const entries = (await this.getCacheEntriesMeta()).filter(
      e => e.key !== excludeKey
    );
    const toRemove: string[] = [];
    let count = entries.length;
    let bytes = entries.reduce((sum, e) => sum + e.size, 0);

    for (const e of entries) {
      if (!e.expired) continue;
      toRemove.push(e.key);
      count -= 1;
      bytes -= e.size;
    }
    const remaining = entries
      .filter(e => !e.expired)
      .sort((a, b) => a.timestamp - b.timestamp);
    for (const e of remaining) {
      if (count + 1 <= CACHE_MAX_ENTRIES && bytes + incomingBytes <= CACHE_MAX_BYTES) break;
      toRemove.push(e.key);
      count -= 1;
      bytes -= e.size;
    }
    if (toRemove.length > 0) await this.evictCacheEntries(toRemove);
  }

  // Libera almeno `neededBytes` rimuovendo le voci di cache più vecchie
  // (esclusa `excludeKey`, la voce che si sta scrivendo). Se nemmeno
  // svuotare tutta la cache basta, svuota comunque tutto: la voce in
  // arrivo (il catalogo appena richiesto) ha la precedenza.
  private static async evictOldestForQuota(excludeKey: string, neededBytes: number): Promise<void> {
    const entries = (await this.getCacheEntriesMeta()).filter(
      e => e.key !== excludeKey
    );
    const sorted = entries.sort((a, b) => a.timestamp - b.timestamp);
    const toRemove: string[] = [];
    let freed = 0;
    for (const e of sorted) {
      if (freed >= neededBytes) break;
      toRemove.push(e.key);
      freed += e.size;
    }
    await this.evictCacheEntries(toRemove);
  }

  static async clearCache(accId: string): Promise<void> {
    memoryCache.clear();
    try {
      const allKeys = await AsyncStorage.getAllKeys();
      const keysToDelete = allKeys.filter(k => 
        k.startsWith(`${PREFIX}cat_${accId}`) || k.startsWith(`${PREFIX}str_${accId}`)
      );
      if (keysToDelete.length > 0) {
        await AsyncStorage.multiRemove(keysToDelete);
      }
    } catch (e) {
      console.error('Failed to clear cache:', e);
    }
  }

  // --- FAVORITES ---
  static async getFavorites(accId: string): Promise<FavoriteItem[]> {
    try {
      const raw = await AsyncStorage.getItem(KEYS.FAVORITES(accId));
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  static async isFavorite(accId: string, streamId: string | number, type: MediaType): Promise<boolean> {
    const list = await this.getFavorites(accId);
    return list.some(f => String(f.streamId) === String(streamId) && f.type === type);
  }

  // Scrive l'intera lista dei preferiti (Fase 4, Blocco 8: la sync
  // applica in locale il risultato del merge con il cloud).
  static async setFavorites(accId: string, list: FavoriteItem[]): Promise<void> {
    try {
      await AsyncStorage.setItem(KEYS.FAVORITES(accId), JSON.stringify(list));
    } catch (e) {
      console.error('Failed to set favorites:', e);
    }
  }

  static async toggleFavorite(accId: string, item: any, type: MediaType): Promise<boolean> {
    try {
      const list = await this.getFavorites(accId);
      const streamId = item.stream_id || item.series_id || item.id;
      const title = item.name || item.title || 'Senza titolo';
      const icon = item.stream_icon || item.cover || '';
      const categoryId = item.category_id || '';
      const favId = `${accId}_${type}_${streamId}`;

      const existsIdx = list.findIndex(f => f.favId === favId || (String(f.streamId) === String(streamId) && f.type === type));

      let isNowFav = false;
      if (existsIdx >= 0) {
        list.splice(existsIdx, 1);
        isNowFav = false;
      } else {
        list.unshift({
          favId,
          accountId: accId,
          type,
          streamId,
          title,
          icon,
          categoryId,
          rawItem: item
        });
        isNowFav = true;
      }

      await AsyncStorage.setItem(KEYS.FAVORITES(accId), JSON.stringify(list));
      return isNowFav;
    } catch (e) {
      console.error('Failed to toggle favorite:', e);
      return false;
    }
  }

  // --- HISTORY ---
  static async getHistory(accId: string): Promise<WatchHistoryItem[]> {
    try {
      const raw = await AsyncStorage.getItem(KEYS.HISTORY(accId));
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  static async saveWatchProgress(accId: string, progress: Partial<WatchHistoryItem>): Promise<void> {
    try {
      if (!progress.id) return;
      const history = await this.getHistory(accId);
      const filtered = history.filter(h => h.id !== progress.id);

      filtered.unshift({
        id: progress.id,
        accountId: accId,
        type: progress.type || 'vod',
        title: progress.title || '',
        subTitle: progress.subTitle || '',
        seriesName: progress.seriesName || '',
        seasonNum: progress.seasonNum,
        episodeNum: progress.episodeNum,
        poster: progress.poster || '',
        currentTime: Math.floor(progress.currentTime || 0),
        duration: Math.floor(progress.duration || 0),
        percent: Math.min(100, Math.max(0, Math.floor(progress.percent || 0))),
        updatedAt: Date.now(),
        rawItem: progress.rawItem
      });

      // Keep maximum 50 recent items
      await AsyncStorage.setItem(KEYS.HISTORY(accId), JSON.stringify(filtered.slice(0, 50)));
    } catch (e) {
      console.error('Failed to save watch progress:', e);
    }
  }

  static async removeHistoryItem(accId: string, id: string): Promise<void> {
    try {
      const history = await this.getHistory(accId);
      const filtered = history.filter(h => h.id !== id);
      await AsyncStorage.setItem(KEYS.HISTORY(accId), JSON.stringify(filtered));
    } catch (e) {
      console.error('Failed to remove history item:', e);
    }
  }

  // Scrive l'intera cronologia (Fase 4, Blocco 8: la sync applica in
  // locale il risultato del merge con il cloud).
  static async setHistory(accId: string, list: WatchHistoryItem[]): Promise<void> {
    try {
      await AsyncStorage.setItem(KEYS.HISTORY(accId), JSON.stringify(list));
    } catch (e) {
      console.error('Failed to set history:', e);
    }
  }

  static async clearHistory(accId: string): Promise<void> {
    try {
      await AsyncStorage.removeItem(KEYS.HISTORY(accId));
    } catch (e) {
      console.error('Failed to clear history:', e);
    }
  }

  // --- NEW CONTENT ---
  static async getNewContentState(accId: string): Promise<any | null> {
    try {
      const raw = await AsyncStorage.getItem(KEYS.NEW_CONTENT(accId));
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  static async saveNewContentState(accId: string, state: any): Promise<void> {
    try {
      await AsyncStorage.setItem(KEYS.NEW_CONTENT(accId), JSON.stringify(state));
    } catch (e) {
      console.error('Failed to save new content state:', e);
    }
  }


}
