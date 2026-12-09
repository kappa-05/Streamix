import { Platform } from 'react-native';
import { Account, Category, LiveStream, MediaType, SeriesDetails, SeriesItem, VodStream } from '../types';
import { M3UParser } from './m3uParser';
import { StorageService } from './storage';
import { backendUrl } from '../config/runtime';

/**
 * Errore di una chiamata API al backend.
 *
 * `message` = titolo + (se presente) riga di dettaglio, così le UI che
 * mostrano solo `e.message` vedono comunque il dettaglio; `detail`
 * resta anche come campo separato per chi vuole renderlo in modo distinto
 * (es. titolo in evidenza e dettaglio in piccolo sotto).
 */
export class ApiError extends Error {
  status?: number;
  detail?: string;
  constructor(message: string, opts?: { status?: number; detail?: string }) {
    super(message);
    this.name = 'ApiError';
    this.status = opts?.status;
    this.detail = opts?.detail;
  }
}

/**
 * Rende sicuro un `detail` del backend prima di mostrarlo all'utente:
 * i valori attuali sono testi fissi (es. "Destinazione IP non pubblica"),
 * ma se in futuro un dettaglio contenesse un URL con credenziali o un
 * testo lunghissimo, qui viene mascherato e troncato.
 */
function sanitizeDetail(detail: unknown): string | undefined {
  if (typeof detail !== 'string') return undefined;
  let clean = detail.trim();
  if (!clean) return undefined;
  // Mai mostrare credenziali: maschera user:password negli URL.
  clean = clean.replace(/:\/\/[^/\s:@]+:[^/\s@]+@/g, '://…@');
  if (clean.length > 300) clean = clean.slice(0, 300).trimEnd() + '…';
  return clean;
}

/** Attesa in ms (backoff tra un tentativo e l'altro). */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Opzioni di retry per `fetchJSON`. Il retry è OPT-IN e vale solo per le
 * letture idempotenti dei cataloghi: 1 solo tentativo in più, solo su
 * errori di rete/timeout (fetch che fallisce o AbortError), mai su una
 * risposta HTTP ricevuta (4xx/5xx con corpo) e mai su login/POST.
 */
export interface FetchRetryOptions {
  retryOnTransient?: boolean;
  /** Attesa tra i tentativi in ms (default 1000). */
  retryDelayMs?: number;
}
function errorFromBody(errData: any, fallback: string, status?: number): ApiError {
  const title =
    (typeof errData?.error === 'string' && errData.error.trim()) ||
    (typeof errData?.message === 'string' && errData.message.trim()) ||
    fallback;
  const detail = sanitizeDetail(errData?.detail);
  const message = detail ? `${title}\n${detail}` : title;
  return new ApiError(message, { status, detail });
}

// Retry per le letture dei cataloghi (Blocco 7): 1 tentativo in più su
// errori di rete/timeout. Login e download M3U non lo usano: il login ha
// già il suo fallback http↔https e non va ritentato, il download M3U è
// il percorso di "login" degli account M3U.
const CATALOG_RETRY: FetchRetryOptions = { retryOnTransient: true };

export class XtreamAPI {
  static normalizeHost(host: string): string {
    let clean = (host || '').trim();
    if (!clean) return '';
    if (!clean.startsWith('http://') && !clean.startsWith('https://')) {
      clean = 'http://' + clean;
    }
    try {
      const url = new URL(clean);
      let pathname = url.pathname || '';
      pathname = pathname.replace(/\/(player_api\.php|get\.php|xmltv\.php|c|portal|stalker|client_area)$/i, '');
      pathname = pathname.replace(/\/+$/, '');
      return `${url.protocol}//${url.host}${pathname}`;
    } catch {
      return clean.replace(/\/+$/, '');
    }
  }

  /**
   * Toglie gli avvolgimenti `/api/proxy?url=...` (anche annidati) da un URL,
   * restituendo l'URL originale del media. Il proxy riscrive gli URL dentro
   * le playlist scaricate, quindi un `direct_source` M3U può arrivare già
   * avvolto; gli endpoint server-side (HLS, transcode) hanno bisogno
   * dell'URL originale, che FFmpeg scarica lato server.
   */
  static unwrapProxyUrl(targetUrl: string): string {
    let clean = (targetUrl || '').trim();
    while (clean.includes('/api/proxy?url=')) {
      const idx = clean.indexOf('/api/proxy?url=');
      clean = decodeURIComponent(clean.substring(idx + '/api/proxy?url='.length));
    }
    return clean;
  }

  static getProxyUrl(targetUrl: string, useProxy: boolean = true): string {
    const clean = this.unwrapProxyUrl(targetUrl);

    if (!useProxy && Platform.OS !== 'web') {
      return clean;
    }

    if (Platform.OS === 'web') {
      const isHttpsPage = typeof window !== 'undefined' && window.location?.protocol === 'https:';
      const isHttpTarget = clean.startsWith('http://');

      // Always proxy if useProxy is requested OR if the page is on HTTPS and target is HTTP (prevents Safari Mixed Content "Load failed")
      if (useProxy || (isHttpsPage && isHttpTarget)) {
        return backendUrl(`/api/proxy?url=${encodeURIComponent(clean)}`);
      }
      return clean;
    }

    return clean;
  }

  static getLiveTranscodeUrl(targetUrl: string): string {
    let sourceUrl = (targetUrl || '').trim();

    // The player may currently hold a local /api/proxy URL. Unwrap it so
    // FFmpeg receives the original IPTV URL, not a request back to this server.
    for (let i = 0; i < 5; i++) {
      try {
        const base = backendUrl('/');
        const parsed = new URL(sourceUrl, base);
        if (!parsed.pathname.endsWith('/api/proxy')) break;
        const nested = parsed.searchParams.get('url');
        if (!nested) break;
        sourceUrl = nested;
      } catch {
        break;
      }
    }

    const query = `url=${encodeURIComponent(sourceUrl)}`;
    return backendUrl(`/api/live_transcode?${query}`);
  }

  static extractDuration(item: any): number {
    if (!item) return 0;
    if (typeof item.duration_secs === 'number' && item.duration_secs > 0) return item.duration_secs;
    if (typeof item.duration_secs === 'string' && !isNaN(Number(item.duration_secs)) && Number(item.duration_secs) > 0) return Number(item.duration_secs);
    if (item.info && typeof item.info.duration_secs === 'number' && item.info.duration_secs > 0) return item.info.duration_secs;
    if (item.info && typeof item.info.duration_secs === 'string' && !isNaN(Number(item.info.duration_secs)) && Number(item.info.duration_secs) > 0) return Number(item.info.duration_secs);

    const durStr = item.duration || item.info?.duration;
    if (typeof durStr === 'string' && durStr.includes(':')) {
      const parts = durStr.trim().split(':').map(Number);
      if (parts.length === 3 && parts.every((p: number) => !isNaN(p))) {
        return parts[0] * 3600 + parts[1] * 60 + parts[2];
      } else if (parts.length === 2 && parts.every((p: number) => !isNaN(p))) {
        return parts[0] * 60 + parts[1];
      }
    } else if (typeof durStr === 'number' && durStr > 0) {
      return durStr;
    }
    return 0;
  }

  static getHlsUrl(targetUrl: string, itemOrDuration?: any, forceH264?: boolean): string {
    const clean = (targetUrl || '').trim();
    let dur = 0;
    if (typeof itemOrDuration === 'number') {
      dur = itemOrDuration;
    } else if (itemOrDuration && typeof itemOrDuration === 'object') {
      dur = this.extractDuration(itemOrDuration);
    }
    const params = new URLSearchParams();
    params.set('url', clean);
    if (dur > 0) params.set('duration', String(Math.floor(dur)));
    // Niente transcodifica forzata di default: decide il probe del backend
    // (Fase 1 Blocco 5): H.264 8-bit yuv420p -> video copiato, HEVC/10-bit/
    // probe fallito -> transcodifica. `h264=1` resta solo come fallback
    // dopo un errore di riproduzione (usePlayerCore), mai in prima battuta.
    if (forceH264) params.set('h264', '1');
    const qs = params.toString();
    return backendUrl(`/api/hls/master.m3u8?${qs}`);
  }

  static async fetchJSON<T = any>(
    url: string,
    useProxy: boolean = true,
    timeoutMs: number = 15000,
    opts?: FetchRetryOptions
  ): Promise<T> {
    const maxAttempts = opts?.retryOnTransient ? 2 : 1;
    const retryDelayMs = opts?.retryDelayMs ?? 1000;
    let lastError: unknown = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await this.fetchJSONOnce<T>(url, useProxy, timeoutMs);
      } catch (err) {
        lastError = err;
        // Mai ritentare una risposta HTTP ricevuta (ApiError: 4xx/5xx con
        // corpo del backend) né un corpo malformato (SyntaxError):
        // ritentare non aiuterebbe. Si ritenta solo un fallimento di
        // rete/timeout, e solo una volta.
        const retryable = !(err instanceof ApiError) && !(err instanceof SyntaxError);
        if (!retryable || attempt >= maxAttempts) throw err;
        await sleep(retryDelayMs);
      }
    }
    throw lastError;
  }

  /** Singolo tentativo di `fetchJSON` (senza retry). */
  private static async fetchJSONOnce<T = any>(url: string, useProxy: boolean = true, timeoutMs: number = 15000): Promise<T> {
    const finalUrl = this.getProxyUrl(url, useProxy);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(finalUrl, {
        signal: controller.signal,
        headers: {
          'Accept': 'application/json'
        }
      });

      if (!response.ok) {
        let err: ApiError | null = null;
        try {
          const errData = await response.json();
          err = errorFromBody(errData, `Errore HTTP ${response.status}`, response.status);
        } catch {}
        throw err || new ApiError(`Errore HTTP ${response.status}`, { status: response.status });
      }

      const data = await response.json();
      return data as T;

    } catch (err: any) {
      if (err.name === 'AbortError') {
        throw new Error(`Timeout richiesta (${timeoutMs / 1000}s). Il server non risponde.`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Ping di salute del backend (`GET /api/version`).
   * Ritorna true solo se il backend risponde 2xx entro il timeout.
   * Non ritenta mai: un ping deve essere veloce e dire se il backend
   * c'è *adesso*. Qualsiasi errore (rete, timeout, HTTP non-2xx) = false.
   */
  static async checkBackendHealth(timeoutMs: number = 5000): Promise<boolean> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(backendUrl('/api/version'), { signal: controller.signal });
      return response.ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  // --- XTREAM CODES LOGIN ---
  static async login(host: string, username: string, password: string, useProxy: boolean = true): Promise<Account> {
    const cleanHost = this.normalizeHost(host);
    if (!cleanHost) throw new Error('Inserisci un URL del server valido.');

    const buildUrl = (h: string) => `${h}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;
    const primaryUrl = buildUrl(cleanHost);

    let data: any = null;
    try {
      data = await this.fetchJSON(primaryUrl, useProxy);
    } catch (primaryErr) {
      let altHost = null;
      if (cleanHost.startsWith('http://')) {
        altHost = cleanHost.replace('http://', 'https://');
      } else if (cleanHost.startsWith('https://')) {
        altHost = cleanHost.replace('https://', 'http://');
      }

      if (altHost) {
        try {
          data = await this.fetchJSON(buildUrl(altHost), useProxy);
          return this.parseLoginResponse(data, altHost, username, password, useProxy);
        } catch {}
      }
      throw primaryErr;
    }

    return this.parseLoginResponse(data, cleanHost, username, password, useProxy);
  }

  private static parseLoginResponse(data: any, host: string, username: string, password: string, useProxy: boolean): Account {
    if (!data || typeof data !== 'object') {
      throw new Error('Risposta del server non valida. Verifica URL e credenziali.');
    }

    const userInfo = data.user_info || data.userInfo;
    if (!userInfo) {
      throw new Error(data.message || 'Dati utente non trovati.');
    }

    const isAuth = userInfo.auth === 1 || userInfo.auth === '1' || userInfo.auth === true || userInfo.status?.toLowerCase() === 'active';
    if (!isAuth) {
      const status = (userInfo.status || '').toLowerCase();
      if (status === 'expired') throw new Error('Account IPTV scaduto.');
      if (status === 'banned' || status === 'disabled') throw new Error('Account disabilitato dal fornitore.');
      throw new Error('Credenziali non valide o accesso non autorizzato.');
    }

    const accountId = `${username}@${new URL(host).hostname}`;
    return {
      id: accountId,
      name: userInfo.message || username,
      accountType: 'xtream',
      host,
      username,
      password,
      useProxy,
      expDate: userInfo.exp_date ? String(userInfo.exp_date) : undefined,
      isTrial: userInfo.is_trial,
      activeCons: userInfo.active_cons,
      maxCons: userInfo.max_connections,
      status: userInfo.status,
      createdAt: Date.now()
    };
  }

  // --- M3U PLAYLIST LOADER ---
  static async loadM3U(url: string, name?: string, useProxy: boolean = true): Promise<Account> {
    const cleanUrl = url.trim();
    if (!cleanUrl) throw new Error('Inserisci un URL M3U valido.');

    const finalUrl = this.getProxyUrl(cleanUrl, useProxy);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);

    let text = '';
    try {
      const response = await fetch(finalUrl, { signal: controller.signal });
      clearTimeout(timer);
      if (!response.ok) {
        // Il proxy può restituire un JSON con error + detail (es. 403
        // "Destinazione non consentita"): leggilo come fa fetchJSON,
        // altrimenti il motivo del rifiuto andrebbe perso.
        let err: Error | null = null;
        try {
          const errData = await response.json();
          if (errData && (errData.error || errData.message || errData.detail)) {
            err = errorFromBody(errData, `Errore caricamento M3U: HTTP ${response.status}`, response.status);
          }
        } catch {}
        throw err || new Error(`Errore caricamento M3U: HTTP ${response.status}`);
      }
      text = await response.text();
    } catch (err: any) {
      clearTimeout(timer);
      throw new Error(err.message || 'Impossibile scaricare la playlist M3U.');
    }

    if (!text || (!text.includes('#EXTM3U') && !text.includes('#EXTINF'))) {
      throw new Error('Il link fornito non contiene una playlist M3U valida (#EXTM3U mancante).');
    }

    const parsed = M3UParser.parse(text);

    let playlistName = (name || '').trim();
    if (!playlistName) {
      try {
        const u = new URL(cleanUrl);
        const filename = u.pathname.split('/').pop();
        playlistName = filename && filename.length > 2 ? filename : u.hostname;
      } catch {
        playlistName = 'Playlist M3U';
      }
    }

    const accountId = `m3u_${cleanUrl}`;
    const account: Account = {
      id: accountId,
      name: playlistName,
      accountType: 'm3u',
      m3uUrl: cleanUrl,
      host: cleanUrl,
      username: playlistName,
      useProxy,
      createdAt: Date.now()
    };

    // Cache categories & streams into StorageService
    await StorageService.cacheCategories(accountId, 'live', parsed.liveCategories);
    await StorageService.cacheCategories(accountId, 'vod', parsed.vodCategories);
    await StorageService.cacheCategories(accountId, 'series', parsed.seriesCategories);

    await StorageService.cacheStreams(accountId, 'live', 'all', parsed.liveStreams);
    await StorageService.cacheStreams(accountId, 'vod', 'all', parsed.vodStreams);
    await StorageService.cacheStreams(accountId, 'series', 'all', parsed.seriesStreams);

    // Cache per-category streams for instant filtering
    for (const cat of parsed.liveCategories) {
      const filtered = parsed.liveStreams.filter(s => s.category_id === cat.category_id);
      await StorageService.cacheStreams(accountId, 'live', cat.category_id, filtered);
    }
    for (const cat of parsed.vodCategories) {
      const filtered = parsed.vodStreams.filter(s => s.category_id === cat.category_id);
      await StorageService.cacheStreams(accountId, 'vod', cat.category_id, filtered);
    }
    for (const cat of parsed.seriesCategories) {
      const filtered = parsed.seriesStreams.filter(s => s.category_id === cat.category_id);
      await StorageService.cacheStreams(accountId, 'series', cat.category_id, filtered);
    }

    return account;
  }

  // --- CATEGORIES ---
  static async getCategories(account: Account, type: MediaType): Promise<Category[]> {
    if (account.accountType === 'm3u') {
      const cached = await StorageService.getCachedCategories(account.id, type);
      return cached || [];
    }

    const actionMap = {
      live: 'get_live_categories',
      vod: 'get_vod_categories',
      series: 'get_series_categories'
    };
    const url = `${account.host}/player_api.php?username=${encodeURIComponent(account.username)}&password=${encodeURIComponent(account.password || '')}&action=${actionMap[type]}`;
    const data = await this.fetchJSON<any[]>(url, account.useProxy, undefined, CATALOG_RETRY);
    return Array.isArray(data) ? data : [];
  }

  // --- STREAMS ---
  static async getStreams<T = any>(account: Account, type: MediaType, categoryId?: string): Promise<T[]> {
    if (account.accountType === 'm3u') {
      const targetCat = categoryId || 'all';
      const cached = await StorageService.getCachedStreams(account.id, type, targetCat);
      return (cached || []) as T[];
    }

    const actionMap = {
      live: 'get_live_streams',
      vod: 'get_vod_streams',
      series: 'get_series'
    };
    let url = `${account.host}/player_api.php?username=${encodeURIComponent(account.username)}&password=${encodeURIComponent(account.password || '')}&action=${actionMap[type]}`;
    if (categoryId && categoryId !== 'all') {
      url += `&category_id=${encodeURIComponent(categoryId)}`;
    }
    const data = await this.fetchJSON<T[]>(url, account.useProxy, undefined, CATALOG_RETRY);
    return Array.isArray(data) ? data : [];
  }

  static async getVodInfo(account: Account, vodId: string | number): Promise<any> {
    if (account.accountType === 'm3u') {
      const cached = await StorageService.getCachedStreams(account.id, 'vod', 'all');
      const item = (cached || []).find((s: any) => s.stream_id === vodId);
      return item ? { info: item, movie_data: item } : null;
    }

    const url = `${account.host}/player_api.php?username=${encodeURIComponent(account.username)}&password=${encodeURIComponent(account.password || '')}&action=get_vod_info&vod_id=${encodeURIComponent(String(vodId))}`;
    return await this.fetchJSON<any>(url, account.useProxy, undefined, CATALOG_RETRY);
  }

  static async getSeriesInfo(account: Account, seriesId: string | number): Promise<SeriesDetails> {
    if (account.accountType === 'm3u') {
      // In standalone M3U series, wrap series info from cached item
      const cached = await StorageService.getCachedStreams(account.id, 'series', 'all');
      const item = (cached || []).find((s: any) => s.series_id === seriesId);
      return {
        info: {
          name: item?.name || 'Serie',
          cover: item?.cover,
          plot: 'Riproduzione diretta da playlist M3U.',
          genre: item?.genre || 'Serie TV'
        },
        seasons: [{ id: 1, name: 'Stagione 1', season_number: 1 }],
        episodes: {
          '1': [{
            id: seriesId,
            episode_num: 1,
            title: item?.name || 'Episodio 1',
            direct_source: item?.direct_source
          }]
        }
      };
    }

    const url = `${account.host}/player_api.php?username=${encodeURIComponent(account.username)}&password=${encodeURIComponent(account.password || '')}&action=get_series_info&series_id=${encodeURIComponent(String(seriesId))}`;
    const data = await this.fetchJSON<SeriesDetails>(url, account.useProxy, undefined, CATALOG_RETRY);
    return data;
  }

  static buildStreamUrl(account: Account, item: any, type: MediaType, ext?: string): string {
    // If the stream object already carries a direct_source (e.g. from M3U playlist)
    if (item.direct_source) {
      if (Platform.OS === 'web') {
        if (type === 'vod' || type === 'series') {
          // ALL VOD/series on web go through the server HLS pipeline.
          // This handles MKV, HEVC, AC3/EAC3/DTS, and any other unsupported codec
          // transparently via FFmpeg remuxing (video copy + audioΓåÆAAC for H.264,
          // full transcode for HEVC when browser can't decode it).
          // Niente h264=1 forzato: decide il probe backend (Fase 1 Blocco 5).
          // Il direct_source puo' arrivare gia' avvolto in /api/proxy?url=...
          // (il proxy riscrive gli URL dentro le playlist M3U scaricate):
          // l'endpoint HLS vuole l'URL originale del media, che FFmpeg
          // scarica lato server - un URL proxy relativo darebbe 403.
          const rawSource = this.unwrapProxyUrl(item.direct_source);
          return this.getHlsUrl(rawSource, item);
        }
        if (account.useProxy) {
          return this.getProxyUrl(item.direct_source, true);
        }
      }
      return item.direct_source;
    }

    const { host, username, password, useProxy } = account;
    let cleanHost = this.normalizeHost(host);
    const pass = password || '';
    const sid = item.stream_id || item.id;

    let targetUrl = '';
    if (type === 'live') {
      const isApple = Platform.OS === 'ios' || Platform.OS === 'macos' || (Platform.OS === 'web' && typeof navigator !== 'undefined' && /Macintosh|iPhone|iPad|iPod/i.test(navigator.userAgent));
      const defaultExt = isApple ? 'm3u8' : 'ts';
      const extension = (ext || defaultExt).replace(/^\./, '');
      targetUrl = `${cleanHost}/live/${username}/${pass}/${sid}.${extension}`;
    } else if (type === 'vod') {
      const extension = (item.container_extension || ext || 'mp4').replace(/^\./, '').toLowerCase();
      targetUrl = `${cleanHost}/movie/${username}/${pass}/${sid}.${extension}`;
    } else if (type === 'series') {
      const extension = (item.container_extension || ext || 'mp4').replace(/^\./, '').toLowerCase();
      targetUrl = `${cleanHost}/series/${username}/${pass}/${sid}.${extension}`;
    }

    if (Platform.OS === 'web') {
      if (type === 'vod' || type === 'series') {
        // ALL VOD/series on web go through the server HLS pipeline.
        // The server will probe the stream: if H.264 ΓåÆ copy video, if HEVC ΓåÆ transcode.
        // Audio AC3/EAC3/DTS ΓåÆ always transcoded to AAC for browser compatibility.
        // Niente h264=1 forzato: decide il probe backend (Fase 1 Blocco 5).
        return this.getHlsUrl(targetUrl, item);
      }

      const isHttpsPage = typeof window !== 'undefined' && window.location?.protocol === 'https:';
      const isHttpTarget = targetUrl.startsWith('http://');

      if (type === 'live' || useProxy || (isHttpsPage && isHttpTarget)) {
        return this.getProxyUrl(targetUrl, true);
      }
    }

    return targetUrl;
  }
}
