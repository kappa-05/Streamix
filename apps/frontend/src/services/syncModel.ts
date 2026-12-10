// Modello dati di sincronizzazione — solo campi sicuri (Fase 4, Blocco 2).
//
// Questo modulo definisce COSA può andare in cloud e come, senza fare
// alcuna rete: è logica pura, usata dai blocchi successivi (la sync vera
// è il Blocco 8, dopo che esisteranno progetto remoto e sessione).
//
// REGOLE VINCOLANTI (dal confine documentato in ARCHITECTURE.md e dalla
// decisione di Giuseppe):
// - In cloud vanno SOLO preferiti e cronologia, SANITIZZATI: mai `rawItem`
//   (può contenere URL con credenziali), mai `accountId` locale, mai
//   host/username/password IPTV, mai URL M3U, mai cache dei cataloghi.
// - Il poster NON viene sincronizzato: le icone/copertine arrivano dal
//   provider e possono contenere credenziali o token in query string;
//   sono ri-derivabili dal catalogo su ogni dispositivo, quindi
//   sincronizzarle aggiunge rischio senza beneficio.
// - I dati locali sono chiaveati per ID account IPTV (generato
//   per-dispositivo, inutilizzabile tra dispositivi). Qui si usa una
//   CHIAVE CONTENUTO provider-agnostica: stesso contenuto su due
//   dispositivi con provider diversi → stessa chiave, quando il
//   contenuto è identificabile dal titolo (vedi limiti sotto).
//
// LIMITI DELLA CHIAVE CONTENUTO (documentati, non nascosti):
// - L'identità è il TITOLO normalizzato: due contenuti diversi con lo
//   stesso titolo (es. remake omonimi, o due canali live con lo stesso
//   nome su provider diversi) collidono e vengono trattati come lo
//   stesso contenuto. È il meglio identificabile senza un catalogo
//   globale; la sync non deve mai usarla per decidere cosa riprodurre,
//   solo per ritrovare preferiti/posizioni.
// - Titoli assenti o vuoti non sono sincronizzabili: la mappatura
//   restituisce `null` e la voce resta solo locale.
// - Per le serie senza numero di stagione/episodio la chiave identifica
//   la serie, non l'episodio: le posizioni di episodi diversi senza
//   numerazione possono sovrascriversi (merge last-write-wins, Blocco 8).
// - I live non hanno cronologia/posizioni (il player salva il progresso
//   solo per VOD/serie): i preferiti live usano la stessa chiave per
//   titolo, le posizioni live non esistono.

import type { FavoriteItem, MediaType, WatchHistoryItem } from '../types';

/** Preferito sincronizzabile: solo campi sicuri, niente dati provider. */
export interface SyncableFavorite {
  /** Chiave contenuto provider-agnostica (es. `fav:vod:il film`). */
  key: string;
  type: MediaType;
  title: string;
  categoryId?: string;
  /** Istante di esportazione (i preferiti locali non hanno timestamp). */
  updatedAt: number;
}

/** Voce di cronologia sincronizzabile: solo campi sicuri. */
export interface SyncableHistory {
  /** Chiave contenuto provider-agnostica (es. `hist:series:la serie:s1e2`). */
  key: string;
  type: 'vod' | 'series';
  title: string;
  seriesName?: string;
  seasonNum?: number;
  episodeNum?: number;
  currentTime: number;
  duration: number;
  percent: number;
  updatedAt: number;
}

// --- Normalizzazione titoli -------------------------------------------------

/**
 * Normalizza un titolo per la chiave contenuto: minuscole, senza accenti,
 * solo lettere/numeri unicode separati da un singolo spazio. Così
 * "Il Film", "il  film" e "Ìl Film" producono la stessa chiave su
 * dispositivi diversi. Titoli in alfabeti non latini restano distinti
 * perché `\p{L}\p{N}` copre tutte le lettere/numeri unicode.
 */
export const normalizeContentTitle = (title: string): string =>
  title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');

/** Numero di stagione/episodio normalizzato: "01"/1 → 1, valori non numerici → undefined. */
export const normalizeEpisodeNumber = (value: number | string | undefined): number | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  const n = typeof value === 'number' ? value : parseInt(String(value), 10);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
};

// --- Chiavi contenuto -------------------------------------------------------

/** Chiave di un preferito, o `null` se il contenuto non è identificabile (titolo vuoto). */
export const buildFavoriteKey = (type: MediaType, title: string): string | null => {
  const normalized = normalizeContentTitle(title ?? '');
  if (!normalized) return null;
  return `fav:${type}:${normalized}`;
};

/**
 * Chiave di una voce di cronologia, o `null` se non identificabile.
 * Serie: nome serie (o titolo) + stagione/episodio quando noti.
 * VOD: titolo. Senza numerazione, la chiave identifica la serie.
 */
export const buildHistoryKey = (item: {
  type: 'vod' | 'series';
  title: string;
  seriesName?: string;
  seasonNum?: number | string;
  episodeNum?: number | string;
}): string | null => {
  if (item.type === 'series') {
    const name = normalizeContentTitle(item.seriesName?.trim() ? item.seriesName : item.title ?? '');
    if (!name) return null;
    const season = normalizeEpisodeNumber(item.seasonNum);
    const episode = normalizeEpisodeNumber(item.episodeNum);
    const suffix = season !== undefined || episode !== undefined
      ? `:s${season ?? 0}e${episode ?? 0}`
      : '';
    return `hist:series:${name}${suffix}`;
  }
  const normalized = normalizeContentTitle(item.title ?? '');
  if (!normalized) return null;
  return `hist:vod:${normalized}`;
};

// --- Mappatura locale → sync (sanitizzazione) -------------------------------

/**
 * Converte un preferito locale in payload sincronizzabile. Copia SOLO
 * titolo, tipo, categoria e chiave: `rawItem`, `accountId`, `icon` e
 * `streamId` (ID provider, diverso per dispositivo) vengono scartati.
 * I preferiti locali non hanno timestamp: `updatedAt` è l'istante di
 * esportazione (`now`, default `Date.now()`). Restituisce `null` se il
 * preferito non è identificabile (titolo vuoto): resta solo locale.
 */
export const toSyncableFavorite = (
  fav: FavoriteItem,
  now: number = Date.now(),
): SyncableFavorite | null => {
  const title = (fav.title ?? '').trim();
  const key = buildFavoriteKey(fav.type, title);
  if (!key) return null;
  const categoryId = (fav.categoryId ?? '').trim();
  return {
    key,
    type: fav.type,
    title,
    ...(categoryId ? { categoryId } : {}),
    updatedAt: now,
  };
};

/** Clamp di un numero in [min, max]; valori non finiti → fallback. */
const clampNumber = (value: number | undefined, min: number, max: number, fallback: number): number => {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
};

/**
 * Converte una voce di cronologia locale in payload sincronizzabile.
 * Copia SOLO titolo, nome serie, stagione/episodio, posizione e
 * `updatedAt`: `rawItem`, `accountId`, `poster` e `id` (ID provider)
 * vengono scartati. Le posizioni vengono clampate (percentuale 0-100,
 * `currentTime` mai oltre `duration`). Restituisce `null` se la voce
 * non è identificabile (titolo/nome serie vuoto): resta solo locale.
 */
export const toSyncableHistory = (item: WatchHistoryItem): SyncableHistory | null => {
  const key = buildHistoryKey(item);
  if (!key) return null;
  const duration = clampNumber(item.duration, 0, Number.MAX_SAFE_INTEGER, 0);
  const currentTime = duration > 0
    ? Math.min(clampNumber(item.currentTime, 0, Number.MAX_SAFE_INTEGER, 0), duration)
    : clampNumber(item.currentTime, 0, Number.MAX_SAFE_INTEGER, 0);
  const title = (item.title ?? '').trim();
  const seriesName = (item.seriesName ?? '').trim();
  return {
    key,
    type: item.type,
    title,
    ...(item.type === 'series' && seriesName ? { seriesName } : {}),
    ...(normalizeEpisodeNumber(item.seasonNum) !== undefined
      ? { seasonNum: normalizeEpisodeNumber(item.seasonNum) } : {}),
    ...(normalizeEpisodeNumber(item.episodeNum) !== undefined
      ? { episodeNum: normalizeEpisodeNumber(item.episodeNum) } : {}),
    currentTime,
    duration,
    percent: clampNumber(item.percent, 0, 100, 0),
    updatedAt: Number.isFinite(item.updatedAt) && item.updatedAt > 0 ? item.updatedAt : Date.now(),
  };
};

// --- Mappatura sync → locale (ricostruzione) --------------------------------

/**
 * Ricostruisce un preferito locale da un payload sincronizzato. Il
 * preferito ricostruito è una "shell": `streamId` contiene la CHIAVE
 * CONTENUTO (non un ID provider — gli ID provider non si sincronizzano)
 * e `rawItem` è `null` perché l'oggetto grezzo del provider non lascia
 * mai il dispositivo. Prima di riprodurre o di confrontare con il
 * catalogo locale, il Blocco 8 dovrà risolvere la chiave contro i
 * contenuti del provider collegato su quel dispositivo.
 */
export const fromSyncableFavorite = (sync: SyncableFavorite, accountId: string): FavoriteItem => ({
  favId: `${accountId}_${sync.type}_${sync.key}`,
  accountId,
  type: sync.type,
  streamId: sync.key,
  title: sync.title,
  ...(sync.categoryId ? { categoryId: sync.categoryId } : {}),
  rawItem: null,
});

/**
 * Ricostruisce una voce di cronologia locale da un payload sincronizzato.
 * `id` è la chiave contenuto (l'ID locale è l'ID provider, che non si
 * sincronizza); `poster` resta vuoto (escluso dalla sync, vedi sopra) e
 * `rawItem` assente: entrambi si ri-derivano dal catalogo locale.
 */
export const fromSyncableHistory = (sync: SyncableHistory, accountId: string): WatchHistoryItem => ({
  id: sync.key,
  accountId,
  type: sync.type,
  title: sync.title,
  subTitle: sync.type === 'series' && sync.seasonNum !== undefined
    ? `S${sync.seasonNum} E${sync.episodeNum ?? 0}`
    : undefined,
  ...(sync.seriesName ? { seriesName: sync.seriesName } : {}),
  ...(sync.seasonNum !== undefined ? { seasonNum: sync.seasonNum } : {}),
  ...(sync.episodeNum !== undefined ? { episodeNum: sync.episodeNum } : {}),
  poster: '',
  currentTime: sync.currentTime,
  duration: sync.duration,
  percent: sync.percent,
  updatedAt: sync.updatedAt,
});

// --- Guardia anti-perdita di dati sensibili ---------------------------------

/**
 * Campi che NON devono MAI comparire in un payload di sync, nemmeno
 * annidati. `accountId` locale, `streamId` e `direct_source` sono ID
 * provider/dispositivo; gli altri sono credenziali o segreti.
 */
export const FORBIDDEN_SYNC_FIELDS = [
  'rawItem',
  'accountId',
  'password',
  'host',
  'username',
  'm3uUrl',
  'streamId',
  'direct_source',
  'stream_url',
  'token',
  'service_role',
] as const;

/** Pattern di un URL che incorpora credenziali (`scheme://user:pass@host`). */
const CREDENTIAL_URL_PATTERN = /:\/\/[^/\s]*:[^/\s@]*@/;

/**
 * Scansiona ricorsivamente un valore e restituisce le violazioni trovate
 * (campo vietato presente, o stringa che contiene un URL con credenziali).
 * Lista vuota = payload sicuro. Guardia da usare nei test e, dal Blocco 8,
 * prima di ogni upload: un payload non sicuro non deve mai partire.
 */
export const findForbiddenSyncData = (value: unknown, path = '$'): string[] => {
  const violations: string[] = [];
  if (value === null || value === undefined) return violations;
  if (typeof value === 'string') {
    if (CREDENTIAL_URL_PATTERN.test(value)) {
      violations.push(`${path}: URL con credenziali`);
    }
    return violations;
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) => {
      violations.push(...findForbiddenSyncData(entry, `${path}[${index}]`));
    });
    return violations;
  }
  if (typeof value === 'object') {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_SYNC_FIELDS.some((forbidden) => forbidden.toLowerCase() === key.toLowerCase())) {
        violations.push(`${path}.${key}: campo vietato`);
      } else {
        violations.push(...findForbiddenSyncData(entry, `${path}.${key}`));
      }
    }
  }
  return violations;
};

/** true quando il payload non contiene alcun dato vietato. */
export const isSyncSafePayload = (value: unknown): boolean => findForbiddenSyncData(value).length === 0;

// --- Mappatura sync <-> SQL (Blocco 8) ---------------------------------------
//
// Risolve i 5 disallineamenti documentati al Blocco 3 tra il modello TS
// (SyncableFavorite/SyncableHistory) e lo schema SQL (migration
// 0001_fase4_schema.sql). TUTTO lato client: la migration applicata e lo
// schema remoto NON vengono toccati.
//
// 1. `updatedAt` (epoch ms in TS) vs `updated_at` (timestamptz in SQL):
//    `epochMsToIso` in upload (ms -> ISO 8601 UTC), `isoToEpochMs` in
//    download (ISO -> ms). `updated_at` resta la chiave del merge
//    last-write-wins: non c'è trigger lato server che la sovrascriva.
// 2. `categoryId` NON ha colonna SQL: è metadata solo locale e viene
//    SCARTATA in upload; in download il preferito non ha categoria.
//    (Aggiungibile in futuro con una nuova migration, mai modificando
//    quella applicata.)
// 3. `series_name`/`season`/`episode` in `favorites`: il modello del
//    Blocco 2 non li popolava. Qui si popola SOLO `series_name`, e solo
//    quando il preferito È una serie (allora il titolo È il nome della
//    serie: non è un dato inventato, è lo stesso dato). `season` e
//    `episode` restano NULL: un preferito è dell'intera serie, non di
//    un singolo episodio.
// 4. Numerici SQL (`current_time`/`duration`/`percent`) vs interi TS:
//    in upload si inviano interi (floor); in download si coesionano a
//    numero con `Number()` (PostgREST restituisce numeric come numero)
//    e si clampano come nel modello locale.
// 5. `key` (TS) si chiama `content_key` (SQL): rinominata in entrambe
//    le direzioni. `user_id` non è nel modello TS (è l'owner della
//    riga, imposto dalla sessione): va passato a parte in upload.

/** Riga `favorites` come la restituisce PostgREST (campi JSON). */
export interface SupabaseFavoriteRow {
  content_key: string;
  type: MediaType;
  title: string;
  series_name: string | null;
  season: number | null;
  episode: number | null;
  updated_at: string;
}

/** Riga `watch_history` come la restituisce PostgREST (campi JSON). */
export interface SupabaseHistoryRow {
  content_key: string;
  type: 'vod' | 'series';
  title: string;
  series_name: string | null;
  season: number | null;
  episode: number | null;
  current_time: number;
  duration: number | null;
  percent: number;
  updated_at: string;
}

/** Epoch ms -> ISO 8601 UTC (timestamptz). */
export const epochMsToIso = (ms: number): string => new Date(ms).toISOString();

/** ISO 8601 (timestamptz) -> epoch ms; valori non validi -> 0. */
export const isoToEpochMs = (iso: string): number => {
  const t = Date.parse(iso ?? '');
  return Number.isFinite(t) ? t : 0;
};

/**
 * Preferito sincronizzabile -> riga `favorites` da inviare a Supabase.
 * `categoryId` viene scartata (disallineamento 2); `series_name` è il
 * titolo solo per i preferiti di serie (disallineamento 3).
 */
export const toSupabaseFavoriteRow = (
  sync: SyncableFavorite,
  userId: string,
): Record<string, unknown> => ({
  user_id: userId,
  content_key: sync.key,
  type: sync.type,
  title: sync.title,
  series_name: sync.type === 'series' ? sync.title : null,
  season: null,
  episode: null,
  updated_at: epochMsToIso(sync.updatedAt),
});

/** Riga `favorites` -> preferito sincronizzabile (download). */
export const fromSupabaseFavoriteRow = (row: SupabaseFavoriteRow): SyncableFavorite => ({
  key: row.content_key,
  type: row.type,
  title: row.title,
  updatedAt: isoToEpochMs(row.updated_at),
});

/**
 * Voce di cronologia sincronizzabile -> riga `watch_history`.
 * I numerici partono come interi (disallineamento 4).
 */
export const toSupabaseHistoryRow = (
  sync: SyncableHistory,
  userId: string,
): Record<string, unknown> => ({
  user_id: userId,
  content_key: sync.key,
  type: sync.type,
  title: sync.title,
  series_name: sync.seriesName ?? null,
  season: sync.seasonNum ?? null,
  episode: sync.episodeNum ?? null,
  current_time: Math.floor(sync.currentTime),
  duration: Math.floor(sync.duration),
  percent: Math.floor(sync.percent),
  updated_at: epochMsToIso(sync.updatedAt),
});

/** Riga `watch_history` -> voce di cronologia sincronizzabile (download). */
export const fromSupabaseHistoryRow = (row: SupabaseHistoryRow): SyncableHistory => {
  const duration = clampNumber(Number(row.duration ?? 0), 0, Number.MAX_SAFE_INTEGER, 0);
  const currentTime = duration > 0
    ? Math.min(clampNumber(Number(row.current_time ?? 0), 0, Number.MAX_SAFE_INTEGER, 0), duration)
    : clampNumber(Number(row.current_time ?? 0), 0, Number.MAX_SAFE_INTEGER, 0);
  return {
    key: row.content_key,
    type: row.type,
    title: row.title,
    ...(row.series_name ? { seriesName: row.series_name } : {}),
    ...(normalizeEpisodeNumber(row.season ?? undefined) !== undefined
      ? { seasonNum: normalizeEpisodeNumber(row.season ?? undefined) } : {}),
    ...(normalizeEpisodeNumber(row.episode ?? undefined) !== undefined
      ? { episodeNum: normalizeEpisodeNumber(row.episode ?? undefined) } : {}),
    currentTime,
    duration,
    percent: clampNumber(Number(row.percent ?? 0), 0, 100, 0),
    updatedAt: isoToEpochMs(row.updated_at),
  };
};
