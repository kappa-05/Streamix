// Sincronizzazione preferiti + cronologia con Supabase (Fase 4, Blocco 8).
//
// La sync è ATTIVA solo con una sessione Streamix (utente loggato): in
// guest non parte nessuna chiamata e l'app resta identica a prima. Il
// player IPTV funziona sempre anche senza account Streamix.
//
// COME FUNZIONA (in breve; i dettagli sono nei commenti delle funzioni):
// - Al login (e al rilevamento della sessione all'avvio) parte una sync
//   completa: download + upload con merge last-write-wins su `updatedAt`.
// - Alle modifiche locali (preferito aggiunto/rimosso, posizione
//   salvata, voce di cronologia rimossa) parte una sync con debounce
//   (~3 s): le modifiche non viaggiano una a una.
// - Offline: senza rete i dati locali restano intatti, la sync fallisce
//   con stato 'offline' e viene ritentata al ritorno della rete, al
//   prossimo login o con "Sincronizza ora". MAI cancellare dati locali
//   per un errore di rete.
// - Cancellazioni: una rimozione locale è registrata come tombstone
//   (chiave + istante) e propagata in cloud alla prossima sync; una
//   riga cancellata su un altro dispositivo sparisce anche qui. Una
//   cancellazione NON resuscita: la tombstone sopravvive 30 giorni.
// - Merge last-write-wins: a parità di `updatedAt` vince il locale
//   (nessuna scrittura); la riga "persa" non è recuperabile — è la
//   semantica scelta per questo blocco (vedi WORK_LOG_FASE4.md).
//
// SICUREZZA: prima di ogni upload il payload passa la guardia
// `isSyncSafePayload` (Blocco 2): un payload non sicuro non parte mai.
// Le query usano solo il client con chiave `anon` + RLS owner-only;
// `service_role` non entra mai qui.
//
// LIMITI DOCUMENTATI (non nascosti):
// - Sync PER UTENTE, non per provider: i preferiti di provider diversi
//   si mescolano in un'unica lista; un preferito è riproducibile solo
//   con l'account IPTV giusto collegato su quel dispositivo.
// - I preferiti scaricati sono "shell" (titolo + tipo) finché non
//   vengono risolti contro il catalogo locale: la risoluzione riusa
//   titolo e tipo per ritrovare lo stream del provider collegato. Se
//   il catalogo locale non contiene quel contenuto, la shell resta
//   visibile con il titolo ma non è riproducibile.
// - La cronologia di serie scaricata mostra titolo e posizione, ma la
//   ripresa dall'episodio richiede l'oggetto episodio (non
//   sincronizzabile: è un ID provider): aprendo la serie, l'episodio
//   ritrova la posizione salvata.
// - Una cancellazione fatta da OSPITE (senza sessione) non viene
//   propagata: al login successivo la riga torna dal cloud (non c'è
//   tombstone senza utente a cui attribuirla).
// - Tombstone di 30 giorni: un dispositivo offline per più di 30 giorni
//   dopo una cancellazione può rivedere la riga cancellata.

import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FavoriteItem, MediaType, WatchHistoryItem } from '../types';
import { StorageService } from './storage';
import {
  buildFavoriteKey,
  buildHistoryKey,
  fromSupabaseFavoriteRow,
  fromSupabaseHistoryRow,
  fromSyncableFavorite,
  fromSyncableHistory,
  isSyncSafePayload,
  normalizeContentTitle,
  toSupabaseFavoriteRow,
  toSupabaseHistoryRow,
  toSyncableFavorite,
  toSyncableHistory,
  type SupabaseFavoriteRow,
  type SupabaseHistoryRow,
  type SyncableFavorite,
  type SyncableHistory,
} from './syncModel';

/** Debounce tra una modifica locale e la sync (ms). */
export const SYNC_DEBOUNCE_MS = 3000;
/** Intervallo minimo tra due sync automatiche (ms): evita raffiche. */
export const SYNC_MIN_INTERVAL_MS = 10000;
/** Quanto vive una tombstone di cancellazione (ms): 30 giorni. */
export const SYNC_TOMBSTONE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
/** Cap locale della cronologia (stesso di `saveWatchProgress`). */
export const SYNC_HISTORY_MAX_ITEMS = 50;

/** Stato della sincronizzazione mostrato in Impostazioni. */
export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface SyncStatusInfo {
  status: SyncStatus;
  /** Istante (epoch ms) dell'ultima sync riuscita, null se mai. */
  lastSyncAt: number | null;
  /** Dettaglio leggibile (solo per offline/error). */
  message?: string;
}

/** Testo italiano per lo stato sync (funzione pura, testabile). */
export const syncStatusText = (info: SyncStatusInfo): string => {
  switch (info.status) {
    case 'idle':
      return 'Sincronizzazione non attiva';
    case 'syncing':
      return 'Sincronizzazione in corso…';
    case 'synced': {
      const when = info.lastSyncAt
        ? new Date(info.lastSyncAt).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
        : '';
      return when ? `Sincronizzato · ${when}` : 'Sincronizzato';
    }
    case 'offline':
      return 'Non sincronizzato — offline';
    case 'error':
      return 'Errore di sincronizzazione, riprovo al prossimo avvio';
  }
};

/** Stato persistente della sync, per utente Streamix (AsyncStorage). */
export interface SyncState {
  userId: string;
  /** Istante (epoch ms) dell'ultima sync completa riuscita, 0 = mai. */
  lastSyncAt: number;
  /** Chiavi viste in remoto all'ultima sync riuscita. */
  lastRemoteFavKeys: string[];
  lastRemoteHistKeys: string[];
  /** `updatedAt` stabile dei preferiti locali (i preferiti locali non
   * hanno timestamp: si registra l'istante della prima esportazione e
   * lo si riusa, altrimenti ogni sync li tratterebbe come "nuovi" e il
   * remoto non vincerebbe mai). */
  favUpdatedAt: Record<string, number>;
  /** Tombstone: chiave contenuto -> istante della cancellazione locale. */
  favTombstones: Record<string, number>;
  histTombstones: Record<string, number>;
}

export const syncStateKey = (userId: string): string => `iptv_v2_sync_${userId}`;

export const emptySyncState = (userId: string): SyncState => ({
  userId,
  lastSyncAt: 0,
  lastRemoteFavKeys: [],
  lastRemoteHistKeys: [],
  favUpdatedAt: {},
  favTombstones: {},
  histTombstones: {},
});

// --- Merge last-write-wins (logica pura, senza rete) ------------------------

export interface MergeDecision {
  /** Chiavi da inviare in cloud (il locale vince). */
  upload: string[];
  /** Chiavi da scaricare in locale (il remoto vince). */
  download: string[];
  /** Chiavi da cancellare in cloud (cancellate su questo dispositivo). */
  deleteRemote: string[];
  /** Chiavi da cancellare in locale (cancellate su un altro dispositivo). */
  deleteLocal: string[];
  /** Tombstone da scartare (consumate o scadute). */
  dropTombstones: string[];
}

/**
 * Merge last-write-wins di UNA tabella (preferiti o cronologia).
 *
 * `local`/`remote`: chiave contenuto -> `updatedAt` (epoch ms).
 * `lastRemoteKeys`: chiavi viste in remoto all'ultima sync riuscita.
 * `tombstones`: chiave -> istante della cancellazione LOCALE.
 * `lastSyncAt`: istante dell'ultima sync riuscita (0 = mai).
 *
 * Regole, per chiave:
 * - Presente in entrambi: vince `updatedAt` maggiore; pari -> il
 *   locale resta, nessuna scrittura (deterministico).
 * - Solo locale: nuova (non in `lastRemoteKeys`) -> upload; era in
 *   remoto e ora non c'è più -> cancellata altrove -> cancella locale.
 *   Se c'è una tombstone, la chiave è stata ri-aggiunta dopo la
 *   cancellazione -> il locale vince -> upload (tombstone scartata).
 * - Solo remoto: nuova -> download; con tombstone locale: la
 *   cancellazione vince se è più recente della riga remota
 *   (`deletedAt >= remote.updatedAt`), altrimenti il remoto è più
 *   recente della cancellazione -> download (tombstone scartata).
 *   Senza tombstone ma in `lastRemoteKeys` (cancellazione locale non
 *   registrata, es. fatta da ospite): il remoto vince se è stato
 *   toccato dopo l'ultima sync, altrimenti la cancellazione vince.
 * - In nessuno dei due lati ma in `lastRemoteKeys`: già cancellata
 *   ovunque -> niente da fare.
 * Le tombstone più vecchie di 30 giorni vengono scartate.
 */
export const mergeSyncTable = (
  local: ReadonlyMap<string, number>,
  remote: ReadonlyMap<string, number>,
  lastRemoteKeys: ReadonlySet<string>,
  tombstones: ReadonlyMap<string, number>,
  lastSyncAt: number,
  now: number = Date.now(),
): MergeDecision => {
  const upload: string[] = [];
  const download: string[] = [];
  const deleteRemote: string[] = [];
  const deleteLocal: string[] = [];
  const dropTombstones: string[] = [];

  for (const [key, deletedAt] of tombstones) {
    if (now - deletedAt > SYNC_TOMBSTONE_RETENTION_MS) dropTombstones.push(key);
  }
  const expired = new Set(dropTombstones);

  const keys = new Set<string>([...local.keys(), ...remote.keys()]);
  for (const key of keys) {
    const inLocal = local.has(key);
    const inRemote = remote.has(key);
    const tombstoneAt = tombstones.get(key);
    const tombstoneAlive = tombstoneAt !== undefined && !expired.has(key);

    if (inLocal && inRemote) {
      if (tombstoneAlive) dropTombstones.push(key);
      const localAt = local.get(key) ?? 0;
      const remoteAt = remote.get(key) ?? 0;
      if (localAt > remoteAt) upload.push(key);
      else if (remoteAt > localAt) download.push(key);
      // Pari: nessuna scrittura.
      continue;
    }
    if (inLocal && !inRemote) {
      if (tombstoneAlive) {
        // Ri-aggiunta dopo la cancellazione: il locale vince.
        dropTombstones.push(key);
        upload.push(key);
        continue;
      }
      if (lastRemoteKeys.has(key)) deleteLocal.push(key);
      else upload.push(key);
      continue;
    }
    if (!inLocal && inRemote) {
      const remoteAt = remote.get(key) ?? 0;
      if (tombstoneAlive && (tombstoneAt ?? 0) >= remoteAt) {
        deleteRemote.push(key);
        continue;
      }
      if (tombstoneAlive) {
        // Il remoto è più recente della cancellazione: vince il remoto.
        dropTombstones.push(key);
        download.push(key);
        continue;
      }
      if (lastRemoteKeys.has(key)) {
        // Cancellazione locale non registrata: vince chi ha scritto
        // per ultimo (il remoto dopo l'ultima sync, altrimenti la
        // cancellazione).
        if (remoteAt > lastSyncAt) download.push(key);
        else deleteRemote.push(key);
        continue;
      }
      download.push(key);
    }
  }
  return { upload, download, deleteRemote, deleteLocal, dropTombstones };
};

// --- Risoluzione delle shell scaricate contro il catalogo locale -----------

/** Un contenuto del catalogo locale che può risolvere una shell. */
export interface CatalogCandidate {
  type: MediaType;
  streamId: string | number;
  title: string;
  icon?: string;
  categoryId?: string;
  seriesName?: string;
  seasonNum?: number | string;
  episodeNum?: number | string;
  poster?: string;
  /** Oggetto grezzo del provider (serve a riprodurre il contenuto). */
  rawItem?: any;
}

const candidateMatchesFavorite = (sync: SyncableFavorite, c: CatalogCandidate): boolean =>
  c.type === sync.type && normalizeContentTitle(c.title) === normalizeContentTitle(sync.title);

/**
 * Risolve un preferito scaricato contro il catalogo locale: se il
 * contenuto esiste qui (stesso tipo + stesso titolo normalizzato), il
 * preferito torna un oggetto locale completo (streamId reale, icona,
 * rawItem); altrimenti resta la shell del Blocco 2 (titolo visibile,
 * non riproducibile finché il catalogo non lo contiene).
 */
export const resolveSyncedFavorite = (
  sync: SyncableFavorite,
  accountId: string,
  candidates: CatalogCandidate[],
): FavoriteItem => {
  const match = candidates.find((c) => candidateMatchesFavorite(sync, c));
  if (!match) return fromSyncableFavorite(sync, accountId);
  return {
    favId: `${accountId}_${sync.type}_${match.streamId}`,
    accountId,
    type: sync.type,
    streamId: match.streamId,
    title: sync.title,
    ...(match.icon ? { icon: match.icon } : {}),
    ...(match.categoryId ? { categoryId: match.categoryId } : {}),
    rawItem: match.rawItem ?? null,
  };
};

/** true quando il preferito è una shell non risolta (streamId = chiave). */
export const isShellFavorite = (fav: FavoriteItem): boolean =>
  typeof fav.streamId === 'string' && fav.streamId.startsWith('fav:');

/** true quando la voce di cronologia è una shell non risolta (id = chiave). */
export const isShellHistory = (item: WatchHistoryItem): boolean =>
  typeof item.id === 'string' && item.id.startsWith('hist:');

const candidateMatchesHistory = (sync: SyncableHistory, c: CatalogCandidate): boolean => {
  if (c.type !== sync.type) return false;
  if (sync.type === 'series') {
    const name = sync.seriesName ?? sync.title;
    const candidateName = c.seriesName ?? c.title;
    if (normalizeContentTitle(candidateName) !== normalizeContentTitle(name)) return false;
    // Se la voce ha numerazione, il candidato deve corrispondervi;
    // senza numerazione basta il nome della serie.
    if (sync.seasonNum !== undefined && c.seasonNum !== undefined
      && Number(c.seasonNum) !== Number(sync.seasonNum)) return false;
    if (sync.episodeNum !== undefined && c.episodeNum !== undefined
      && Number(c.episodeNum) !== Number(sync.episodeNum)) return false;
    return true;
  }
  return normalizeContentTitle(c.title) === normalizeContentTitle(sync.title);
};

/**
 * Risolve una voce di cronologia scaricata contro il catalogo locale.
 * VOD: id reale + poster + rawItem (riproducibile). Serie: poster e
 * titolo risolti, ma l'id resta la chiave contenuto — l'oggetto
 * episodio non è nel catalogo caricato in App (serve aprire la serie):
 * la posizione resta visibile e la ripresa funziona aprendo l'episodio
 * dalla serie. Senza match resta la shell del Blocco 2.
 */
export const resolveSyncedHistory = (
  sync: SyncableHistory,
  accountId: string,
  candidates: CatalogCandidate[],
): WatchHistoryItem => {
  const shell = fromSyncableHistory(sync, accountId);
  const match = candidates.find((c) => candidateMatchesHistory(sync, c));
  if (!match) return shell;
  if (sync.type === 'vod') {
    return {
      ...shell,
      id: String(match.streamId),
      poster: match.poster ?? match.icon ?? '',
      rawItem: match.rawItem ?? undefined,
    };
  }
  return { ...shell, poster: match.poster ?? match.icon ?? shell.poster };
};

// --- Accesso a Supabase (solo client anon + RLS) ---------------------------

const fetchRemoteFavorites = async (
  client: SupabaseClient,
): Promise<SupabaseFavoriteRow[]> => {
  const { data, error } = await client
    .from('favorites')
    .select('content_key,type,title,series_name,season,episode,updated_at')
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as SupabaseFavoriteRow[];
};

const fetchRemoteHistory = async (
  client: SupabaseClient,
): Promise<SupabaseHistoryRow[]> => {
  const { data, error } = await client
    .from('watch_history')
    .select('content_key,type,title,series_name,season,episode,current_time,duration,percent,updated_at')
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as SupabaseHistoryRow[];
};

const upsertRemoteFavorites = async (
  client: SupabaseClient,
  rows: Record<string, unknown>[],
): Promise<void> => {
  if (rows.length === 0) return;
  const { error } = await client
    .from('favorites')
    .upsert(rows, { onConflict: 'user_id,content_key' });
  if (error) throw error;
};

const upsertRemoteHistory = async (
  client: SupabaseClient,
  rows: Record<string, unknown>[],
): Promise<void> => {
  if (rows.length === 0) return;
  const { error } = await client
    .from('watch_history')
    .upsert(rows, { onConflict: 'user_id,content_key' });
  if (error) throw error;
};

const deleteRemoteRows = async (
  client: SupabaseClient,
  table: 'favorites' | 'watch_history',
  contentKeys: string[],
): Promise<void> => {
  if (contentKeys.length === 0) return;
  const { error } = await client.from(table).delete().in('content_key', contentKeys);
  if (error) throw error;
};

// --- Riepilogo di una sync --------------------------------------------------

export interface SyncRunSummary {
  applied: boolean;
  reason?: 'guest' | 'stopped' | 'offline' | 'error' | 'ok' | 'skipped-interval';
  uploadedFav: number;
  downloadedFav: number;
  deletedRemoteFav: number;
  deletedLocalFav: number;
  uploadedHist: number;
  downloadedHist: number;
  deletedRemoteHist: number;
  deletedLocalHist: number;
  error?: string;
}

const emptySummary = (applied: boolean, reason: SyncRunSummary['reason']): SyncRunSummary => ({
  applied,
  reason,
  uploadedFav: 0,
  downloadedFav: 0,
  deletedRemoteFav: 0,
  deletedLocalFav: 0,
  uploadedHist: 0,
  downloadedHist: 0,
  deletedRemoteHist: 0,
  deletedLocalHist: 0,
});

/** true quando l'errore sembra di rete (offline), non applicativo. */
export const isNetworkSyncError = (e: unknown): boolean => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  // Attenzione: supabase-js NON lancia un Error per i fallimenti di
  // rete — PostgREST li converte in un oggetto errore semplice
  // `{ message: "TypeError: Failed to fetch", details, ... }` (non
  // `instanceof Error`): senza leggere `.message` un blocco di rete
  // veniva classificato 'error' invece di 'offline' (bug trovato live
  // Blocco 8: stato "Errore di sincronizzazione" con supabase.co
  // bloccato). Si leggono message e details in entrambi i casi.
  const message =
    e instanceof Error
      ? e.message
      : typeof e === 'object' && e !== null
        ? ([
            (e as { message?: unknown }).message,
            (e as { details?: unknown }).details,
          ]
            .filter((v): v is string => typeof v === 'string')
            .join(' ') || String(e ?? ''))
        : String(e ?? '');
  return /fetch|network|offline|Failed to fetch|NetworkError|ERR_NETWORK|ERR_INTERNET_DISCONNECTED|timeout|timed out/i.test(message);
};

// --- Motore di sync ----------------------------------------------------------

export interface SyncEngineOptions {
  /** Il client Supabase corrente (null in guest). Letto a ogni sync. */
  getClient: () => SupabaseClient | null;
  /** Chiamata a ogni cambio di stato (per l'indicatore in Impostazioni). */
  onStatus?: (info: SyncStatusInfo) => void;
  /**
   * Chiamata alla fine di OGNI sync eseguita (anche quelle con debounce
   * e quelle saltate per intervallo minimo: il riepilogo dice cosa è
   * successo). Serve all'app per ricaricare le liste locali quando una
   * sync ha scaricato o cancellato voci in locale (altrimenti la UI
   * resterebbe ferma ai dati precedenti fino al prossimo reload).
   */
  onSyncRun?: (summary: SyncRunSummary) => void;
  debounceMs?: number;
  minIntervalMs?: number;
  now?: () => number;
}

interface PendingSyncArgs {
  accountId: string;
  candidates: CatalogCandidate[];
  force: boolean;
}

/**
 * Motore di sincronizzazione (una istanza per l'app, in App.tsx).
 * Tiene lo stato in AsyncStorage per utente Streamix; senza utente
 * (`setUserId(null)`) non fa rete e non tocca i dati locali.
 */
export class StreamixSyncEngine {
  private getClient: () => SupabaseClient | null;
  private onStatus: (info: SyncStatusInfo) => void;
  private onSyncRun: (summary: SyncRunSummary) => void;
  private debounceMs: number;
  private minIntervalMs: number;
  private now: () => number;

  private userId: string | null = null;
  private state: SyncState | null = null;
  private statusInfo: SyncStatusInfo = { status: 'idle', lastSyncAt: null };
  private generation = 0;
  private runPromise: Promise<SyncRunSummary> | null = null;
  private queued = false;
  private latestArgs: PendingSyncArgs | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private onlineListenerAttached = false;

  constructor(opts: SyncEngineOptions) {
    this.getClient = opts.getClient;
    this.onStatus = opts.onStatus ?? (() => {});
    this.onSyncRun = opts.onSyncRun ?? (() => {});
    this.debounceMs = opts.debounceMs ?? SYNC_DEBOUNCE_MS;
    this.minIntervalMs = opts.minIntervalMs ?? SYNC_MIN_INTERVAL_MS;
    this.now = opts.now ?? (() => Date.now());
  }

  getStatus(): SyncStatusInfo {
    return this.statusInfo;
  }

  private setStatus(status: SyncStatus, message?: string): void {
    this.statusInfo = {
      status,
      lastSyncAt: this.state?.lastSyncAt ? this.state.lastSyncAt : this.statusInfo.lastSyncAt,
      ...(message ? { message } : {}),
    };
    this.onStatus(this.statusInfo);
  }

  /** Imposta l'utente Streamix corrente (null = logout/guest: stop). */
  setUserId(userId: string | null): void {
    if (userId === this.userId) return;
    this.userId = userId;
    this.state = null;
    this.stop();
    if (!userId) this.setStatus('idle');
  }

  /** Ferma sync in programma e invalida quelle in corso (niente più rete). */
  stop(): void {
    this.generation += 1;
    this.queued = false;
    this.latestArgs = null;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  /** Sync immediata (login, "Sincronizza ora"). Coalesce le chiamate. */
  syncNow(
    accountId: string,
    candidates: CatalogCandidate[] = [],
    opts: { force?: boolean } = {},
  ): Promise<SyncRunSummary> {
    this.latestArgs = { accountId, candidates, force: opts.force ?? false };
    if (!this.runPromise) {
      this.runPromise = this.runLoop();
    } else {
      this.queued = true;
    }
    return this.runPromise;
  }

  /** Sync con debounce dopo una modifica locale (coalesce i cambiamenti). */
  scheduleSync(accountId: string, candidates: CatalogCandidate[] = []): void {
    if (!this.userId) return;
    this.latestArgs = { accountId, candidates, force: false };
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.syncNow(accountId, candidates);
    }, this.debounceMs);
    this.attachOnlineListener();
  }

  /** Registra una cancellazione locale (tombstone) per la propagazione. */
  recordFavoriteDeleted(contentKey: string): void {
    void this.recordDeleted('fav', contentKey);
  }

  /** Registra una cancellazione locale (tombstone) per la propagazione. */
  recordHistoryDeleted(contentKey: string): void {
    void this.recordDeleted('hist', contentKey);
  }

  private async recordDeleted(kind: 'fav' | 'hist', contentKey: string): Promise<void> {
    if (!this.userId || !contentKey) return;
    try {
      const state = await this.loadState();
      const at = this.now();
      if (kind === 'fav') {
        state.favTombstones[contentKey] = at;
        delete state.favUpdatedAt[contentKey];
      } else {
        state.histTombstones[contentKey] = at;
      }
      await this.saveState(state);
    } catch {
      // La tombstone persa non cancella dati: al peggio la riga
      // resuscita al prossimo download (limite documentato).
    }
  }

  /**
   * Ri-risolve le shell locali (preferiti/cronologia scaricati e non
   * risolti) contro il catalogo appena caricato. Restituisce quante
   * voci sono state risolte. Da chiamare quando il catalogo completo
   * arriva (es. dopo il caricamento in background).
   */
  async resolveShells(accountId: string, candidates: CatalogCandidate[]): Promise<number> {
    if (candidates.length === 0) return 0;
    try {
      const [favs, hist] = await Promise.all([
        StorageService.getFavorites(accountId),
        StorageService.getHistory(accountId),
      ]);
      let resolved = 0;
      const newFavs = favs.map((fav) => {
        if (!isShellFavorite(fav)) return fav;
        const sync = toSyncableFavorite(fav, this.now());
        if (!sync) return fav;
        const out = resolveSyncedFavorite(sync, accountId, candidates);
        if (!isShellFavorite(out)) resolved += 1;
        return out;
      });
      const newHist = hist.map((item) => {
        if (!isShellHistory(item)) return item;
        const sync = toSyncableHistory(item);
        if (!sync) return item;
        const out = resolveSyncedHistory(sync, accountId, candidates);
        if (!isShellHistory(out)) resolved += 1;
        return out;
      });
      if (resolved > 0) {
        await Promise.all([
          StorageService.setFavorites(accountId, newFavs),
          StorageService.setHistory(accountId, newHist),
        ]);
      }
      return resolved;
    } catch {
      return 0;
    }
  }

  private attachOnlineListener(): void {
    if (this.onlineListenerAttached) return;
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    this.onlineListenerAttached = true;
    window.addEventListener('online', () => {
      if (!this.userId || !this.latestArgs) return;
      if (this.statusInfo.status === 'offline' || this.statusInfo.status === 'error') {
        this.scheduleSync(this.latestArgs.accountId, this.latestArgs.candidates);
      }
    });
  }

  private async loadState(): Promise<SyncState> {
    if (this.state && this.userId && this.state.userId === this.userId) return this.state;
    const userId = this.userId ?? '';
    let state = emptySyncState(userId);
    try {
      const raw = await AsyncStorage.getItem(syncStateKey(userId));
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SyncState>;
        state = {
          ...emptySyncState(userId),
          ...parsed,
          userId,
          lastRemoteFavKeys: Array.isArray(parsed.lastRemoteFavKeys) ? parsed.lastRemoteFavKeys : [],
          lastRemoteHistKeys: Array.isArray(parsed.lastRemoteHistKeys) ? parsed.lastRemoteHistKeys : [],
          favUpdatedAt: parsed.favUpdatedAt ?? {},
          favTombstones: parsed.favTombstones ?? {},
          histTombstones: parsed.histTombstones ?? {},
        };
      }
    } catch {
      // Stato corrotto: si riparte da zero (al peggio la prossima sync
      // tratta tutto come nuovo e il merge last-write-wins decide).
    }
    this.state = state;
    return state;
  }

  private async saveState(state: SyncState): Promise<void> {
    this.state = state;
    try {
      await AsyncStorage.setItem(syncStateKey(state.userId), JSON.stringify(state));
    } catch {
      // Salvataggio fallito: la prossima sync ricarica lo stato vecchio
      // e il merge decide di nuovo (nessun dato utente perso).
    }
  }

  private async runLoop(): Promise<SyncRunSummary> {
    let summary: SyncRunSummary = emptySummary(false, 'ok');
    try {
      do {
        this.queued = false;
        const args = this.latestArgs;
        if (!args) break;
        summary = await this.runOnce(args.accountId, args.candidates, args.force);
        this.onSyncRun(summary);
      } while (this.queued);
      return summary;
    } finally {
      this.runPromise = null;
    }
  }

  private async runOnce(
    accountId: string,
    candidates: CatalogCandidate[],
    force: boolean,
  ): Promise<SyncRunSummary> {
    const gen = this.generation;
    const userId = this.userId;
    const client = this.getClient();
    if (!userId || !client) {
      return emptySummary(false, 'guest');
    }
    const state = await this.loadState();
    const now = this.now();

    // Intervallo minimo tra sync automatiche (non forzate): evita
    // raffiche durante la riproduzione; la prossima modifica locale
    // riprogramma la sync (scheduleSync).
    if (!force && state.lastSyncAt > 0 && now - state.lastSyncAt < this.minIntervalMs) {
      const delay = this.minIntervalMs - (now - state.lastSyncAt);
      if (this.debounceTimer) clearTimeout(this.debounceTimer);
      this.debounceTimer = setTimeout(() => {
        this.debounceTimer = null;
        void this.syncNow(accountId, candidates);
      }, delay);
      return emptySummary(false, 'skipped-interval');
    }

    this.setStatus('syncing');
    try {
      const [localFavs, localHist] = await Promise.all([
        StorageService.getFavorites(accountId),
        StorageService.getHistory(accountId),
      ]);
      if (gen !== this.generation) return emptySummary(false, 'stopped');

      // --- Locale -> sincronizzabile (con updatedAt stabile) ---
      // Più voci locali possono condividere la STESSA chiave contenuto:
      // una shell scaricata (id = chiave) e la voce reale dopo la
      // riproduzione (id = ID provider). La mappa deve tenere la più
      // RECENTE per updatedAt: tenendo l'ultima in ordine di array (la
      // shell, più vecchia) la posizione nuova non salirebbe mai in
      // cloud e il remoto vincerebbe sempre (bug trovato live Blocco 8:
      // B a 40 s restava a 26 s in cloud).
      const localFavSync = new Map<string, SyncableFavorite>();
      const localFavByKey = new Map<string, FavoriteItem>();
      for (const fav of localFavs) {
        const key = buildFavoriteKey(fav.type, fav.title);
        if (!key) continue;
        const stable = state.favUpdatedAt[key] ?? now;
        const sync = toSyncableFavorite(fav, stable);
        if (!sync) continue;
        const prev = localFavSync.get(sync.key);
        if (!prev || sync.updatedAt > prev.updatedAt) {
          localFavSync.set(sync.key, sync);
          localFavByKey.set(sync.key, fav);
        }
      }
      const localHistSync = new Map<string, SyncableHistory>();
      const localHistByKey = new Map<string, WatchHistoryItem>();
      for (const item of localHist) {
        const sync = toSyncableHistory(item);
        if (!sync) continue;
        const prev = localHistSync.get(sync.key);
        if (!prev || sync.updatedAt > prev.updatedAt) {
          localHistSync.set(sync.key, sync);
          localHistByKey.set(sync.key, item);
        }
      }

      // --- Download remoto (se fallisce: stop, locali intatti) ---
      const [remoteFavRows, remoteHistRows] = await Promise.all([
        fetchRemoteFavorites(client),
        fetchRemoteHistory(client),
      ]);
      if (gen !== this.generation) return emptySummary(false, 'stopped');

      const remoteFavSync = new Map<string, SyncableFavorite>();
      for (const row of remoteFavRows) {
        const sync = fromSupabaseFavoriteRow(row);
        remoteFavSync.set(sync.key, sync);
      }
      const remoteHistSync = new Map<string, SyncableHistory>();
      for (const row of remoteHistRows) {
        const sync = fromSupabaseHistoryRow(row);
        remoteHistSync.set(sync.key, sync);
      }

      // --- Merge ---
      const favMerge = mergeSyncTable(
        new Map([...localFavSync].map(([k, v]) => [k, v.updatedAt] as [string, number])),
        new Map([...remoteFavSync].map(([k, v]) => [k, v.updatedAt] as [string, number])),
        new Set(state.lastRemoteFavKeys),
        new Map(Object.entries(state.favTombstones)),
        state.lastSyncAt,
        now,
      );
      const histMerge = mergeSyncTable(
        new Map([...localHistSync].map(([k, v]) => [k, v.updatedAt] as [string, number])),
        new Map([...remoteHistSync].map(([k, v]) => [k, v.updatedAt] as [string, number])),
        new Set(state.lastRemoteHistKeys),
        new Map(Object.entries(state.histTombstones)),
        state.lastSyncAt,
        now,
      );

      // --- Scritture remote PRIMA (se falliscono: locali intatti) ---
      const favUploadRows = favMerge.upload
        .map((key) => localFavSync.get(key))
        .filter((s): s is SyncableFavorite => Boolean(s))
        .map((s) => toSupabaseFavoriteRow(s, userId));
      const histUploadRows = histMerge.upload
        .map((key) => localHistSync.get(key))
        .filter((s): s is SyncableHistory => Boolean(s))
        .map((s) => toSupabaseHistoryRow(s, userId));
      if (!isSyncSafePayload(favUploadRows) || !isSyncSafePayload(histUploadRows)) {
        throw new Error('payload non sicuro: upload bloccato dalla guardia');
      }
      await upsertRemoteFavorites(client, favUploadRows);
      await upsertRemoteHistory(client, histUploadRows);
      await deleteRemoteRows(client, 'favorites', favMerge.deleteRemote);
      await deleteRemoteRows(client, 'watch_history', histMerge.deleteRemote);
      if (gen !== this.generation) return emptySummary(false, 'stopped');

      // --- Scritture locali (download + cancellazioni propagate) ---
      const newFavs = this.applyFavoriteDownloads(
        localFavs, localFavByKey, favMerge, remoteFavSync, candidates, accountId,
      );
      const newHist = this.applyHistoryDownloads(
        localHist, localHistByKey, histMerge, remoteHistSync, candidates, accountId,
      );
      await Promise.all([
        StorageService.setFavorites(accountId, newFavs),
        StorageService.setHistory(accountId, newHist),
      ]);
      if (gen !== this.generation) return emptySummary(false, 'stopped');

      // --- Stato ---
      const nextRemoteFavKeys = new Set<string>([
        ...[...remoteFavSync.keys()].filter((k) => !favMerge.deleteRemote.includes(k)),
        ...favMerge.upload,
      ]);
      const nextRemoteHistKeys = new Set<string>([
        ...[...remoteHistSync.keys()].filter((k) => !histMerge.deleteRemote.includes(k)),
        ...histMerge.upload,
      ]);
      for (const key of favMerge.upload) {
        const sync = localFavSync.get(key);
        if (sync) state.favUpdatedAt[key] = sync.updatedAt;
      }
      for (const key of favMerge.download) {
        const sync = remoteFavSync.get(key);
        if (sync) state.favUpdatedAt[key] = sync.updatedAt;
      }
      for (const key of [...favMerge.deleteLocal, ...favMerge.deleteRemote]) {
        delete state.favUpdatedAt[key];
      }
      for (const key of [...favMerge.dropTombstones, ...histMerge.dropTombstones]) {
        delete state.favTombstones[key];
        delete state.histTombstones[key];
      }
      // Tombstone consumate dalla cancellazione remota riuscita.
      for (const key of favMerge.deleteRemote) delete state.favTombstones[key];
      for (const key of histMerge.deleteRemote) delete state.histTombstones[key];
      state.lastRemoteFavKeys = [...nextRemoteFavKeys];
      state.lastRemoteHistKeys = [...nextRemoteHistKeys];
      state.lastSyncAt = now;
      await this.saveState(state);

      this.setStatus('synced');
      return {
        applied: true,
        reason: 'ok',
        uploadedFav: favMerge.upload.length,
        downloadedFav: favMerge.download.length,
        deletedRemoteFav: favMerge.deleteRemote.length,
        deletedLocalFav: favMerge.deleteLocal.length,
        uploadedHist: histMerge.upload.length,
        downloadedHist: histMerge.download.length,
        deletedRemoteHist: histMerge.deleteRemote.length,
        deletedLocalHist: histMerge.deleteLocal.length,
      };
    } catch (e) {
      const offline = isNetworkSyncError(e);
      const message = e instanceof Error ? e.message : String(e ?? '');
      this.setStatus(offline ? 'offline' : 'error', message.slice(0, 200));
      return { ...emptySummary(false, offline ? 'offline' : 'error'), error: message.slice(0, 300) };
    }
  }

  private applyFavoriteDownloads(
    localFavs: FavoriteItem[],
    localFavByKey: Map<string, FavoriteItem>,
    merge: MergeDecision,
    remoteFavSync: Map<string, SyncableFavorite>,
    candidates: CatalogCandidate[],
    accountId: string,
  ): FavoriteItem[] {
    const downloadSet = new Set(merge.download);
    const deleteLocalSet = new Set(merge.deleteLocal);
    const keyOf = (fav: FavoriteItem): string | null => buildFavoriteKey(fav.type, fav.title);
    const out: FavoriteItem[] = [];
    const seen = new Set<string>();
    for (const fav of localFavs) {
      const key = keyOf(fav);
      // Due voci locali con la stessa chiave (shell scaricata + voce
      // reale): la prima in ordine è quella valida, le altre sono
      // duplicati stantii e vanno scartate (altrimenti restano due
      // righe per lo stesso contenuto).
      if (key && seen.has(key)) continue;
      if (key && deleteLocalSet.has(key)) continue;
      if (key && downloadSet.has(key)) {
        const sync = remoteFavSync.get(key);
        if (sync) {
          out.push(resolveSyncedFavorite(sync, accountId, candidates));
          seen.add(key);
          continue;
        }
      }
      out.push(fav);
      if (key) seen.add(key);
    }
    for (const key of merge.download) {
      if (seen.has(key)) continue;
      const sync = remoteFavSync.get(key);
      if (!sync) continue;
      out.push(resolveSyncedFavorite(sync, accountId, candidates));
      seen.add(key);
    }
    void localFavByKey;
    return out;
  }

  private applyHistoryDownloads(
    localHist: WatchHistoryItem[],
    localHistByKey: Map<string, WatchHistoryItem>,
    merge: MergeDecision,
    remoteHistSync: Map<string, SyncableHistory>,
    candidates: CatalogCandidate[],
    accountId: string,
  ): WatchHistoryItem[] {
    const downloadSet = new Set(merge.download);
    const deleteLocalSet = new Set(merge.deleteLocal);
    const keyOf = (item: WatchHistoryItem): string | null => {
      const sync = toSyncableHistory(item);
      return sync ? sync.key : null;
    };
    const out: WatchHistoryItem[] = [];
    const seen = new Set<string>();
    for (const item of localHist) {
      const key = keyOf(item);
      // Vedi applyFavoriteDownloads: due voci con la stessa chiave
      // (shell + voce reale) — la prima in ordine (la più recente, la
      // lista è ordinata per updatedAt) vale, le altre si scartano.
      if (key && seen.has(key)) continue;
      if (key && deleteLocalSet.has(key)) continue;
      if (key && downloadSet.has(key)) {
        const sync = remoteHistSync.get(key);
        if (sync) {
          out.push(resolveSyncedHistory(sync, accountId, candidates));
          seen.add(key);
          continue;
        }
      }
      out.push(item);
      if (key) seen.add(key);
    }
    for (const key of merge.download) {
      if (seen.has(key)) continue;
      const sync = remoteHistSync.get(key);
      if (!sync) continue;
      out.push(resolveSyncedHistory(sync, accountId, candidates));
      seen.add(key);
    }
    void localHistByKey;
    // Cronologia ordinata per recenza, come `saveWatchProgress` (max 50).
    out.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return out.slice(0, SYNC_HISTORY_MAX_ITEMS);
  }
}
