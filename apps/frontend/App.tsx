import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
  Platform,
  SafeAreaView
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { colors } from './src/theme/colors';
import { DESKTOP_MIN_WIDTH } from './src/theme/breakpoints';
import {
  Account,
  Category,
  EPGChannelSchedule,
  FavoriteItem,
  LiveStream,
  MediaType,
  NavTab,
  PlayingStream,
  SeriesEpisode,
  SeriesItem,
  VodStream,
  WatchHistoryItem
} from './src/types';
import { XtreamAPI } from './src/services/api';
import { StorageService } from './src/services/storage';
import { getSupabaseClient, isSupabaseConfigured } from './src/services/supabaseClient';
import {
  hasSeenFirstRunPrompt,
  markFirstRunPromptSeen,
  shouldShowFirstRunPrompt,
} from './src/services/firstRunPrompt';
import {
  consumeVoluntaryStreamixSignOut,
  ensureStreamixProfile,
  handleStreamixAuthCallback,
  STREAMIX_SESSION_EXPIRED_MESSAGE,
  STREAMIX_SESSION_OFFLINE_MESSAGE,
  subscribeStreamixAuthChanges,
  type StreamixSessionNotice,
  type StreamixSessionUser,
} from './src/services/streamixAuth';
import { loadFullLiveCatalog } from './src/services/liveCatalog';
import { hashForTab, parseHash } from './src/services/hashRouting';
import { inferMediaType } from './src/services/mediaType';
import { getZapTarget, resolveZapList } from './src/services/liveZap';
import { EPGService } from './src/services/epgService';
import { NewContentService } from './src/services/NewContentService';
import { buildFavoriteKey, buildHistoryKey } from './src/services/syncModel';
import {
  StreamixSyncEngine,
  type CatalogCandidate,
  type SyncStatusInfo,
} from './src/services/syncService';

// Dedicated Desktop and Mobile UI Shells
import { DesktopApp } from './src/desktop/DesktopApp';
import { MobileApp } from './src/mobile/MobileApp';

// Global Shared Modals
import { LoginModal } from './src/components/LoginModal';
import { StreamixFirstRunModal } from './src/components/StreamixFirstRunModal';
import { StreamixSignUpModal } from './src/components/StreamixSignUpModal';
import { StreamixPasswordResetModal } from './src/components/StreamixPasswordResetModal';
import { StreamixSetPasswordModal } from './src/components/StreamixSetPasswordModal';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { ContentDetailsScreen } from './src/components/ContentDetailsScreen';
import { UniversalVideoPlayer } from './src/components/UniversalVideoPlayer';
import { EpgModal } from './src/components/EpgModal';
import { PwaInstallModal } from './src/components/PwaInstallModal';
import { PwaInstallService } from './src/services/pwa';

function App() {
  const { width } = useWindowDimensions();

  // Device Mode: 'auto' | 'mobile' | 'desktop'
  const [deviceMode, setDeviceMode] = useState<'auto' | 'mobile' | 'desktop'>('auto');
  const [pwaModalVisible, setPwaModalVisible] = useState(false);

  // Load saved preference
  useEffect(() => {
    if (typeof localStorage !== 'undefined') {
      try {
        const saved = localStorage.getItem('iptv_device_mode');
        if (saved === 'mobile' || saved === 'desktop') {
          setDeviceMode(saved);
        }
      } catch {}
    }
  }, []);

  const handleSetDeviceMode = (mode: 'auto' | 'mobile' | 'desktop') => {
    setDeviceMode(mode);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem('iptv_device_mode', mode);
      } catch {}
    }
  };

  // Detect whether device is phone/tablet or desktop
  const isMobileDetected = useMemo(() => {
    if (Platform.OS !== 'web') return true;
    if (typeof navigator !== 'undefined') {
      const ua = navigator.userAgent || '';
      const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|mobile|Tablet/i.test(ua);
      if (isMobileUA) return true;
    }
    return width < DESKTOP_MIN_WIDTH; // Fase 6: soglia desktop condivisa (900)
  }, [width]);

  const activeMode: 'mobile' | 'desktop' = deviceMode === 'auto'
    ? (isMobileDetected ? 'mobile' : 'desktop')
    : deviceMode;

  // Authentication State
  const [account, setAccount] = useState<Account | null>(null);
  const [loginModalVisible, setLoginModalVisible] = useState(false);

  // Account Streamix (Fase 4, Blocco 4): opzionale e separato dal
  // login IPTV. `streamixUser` è null in guest (nessuna sessione).
  const [streamixUser, setStreamixUser] = useState<StreamixSessionUser | null>(null);
  const [streamixSignUpVisible, setStreamixSignUpVisible] = useState(false);
  // Domanda di primo avvio sull'account Streamix (modifica Giuseppe,
  // 2026-12-11): prima del login IPTV, solo al primo avvio, solo con
  // Supabase configurato e solo senza sessione. La modale sta sopra il
  // login IPTV (già visibile sotto se non c'è account): non lo
  // sostituisce e non lo blocca, e "Continua senza account" porta al
  // login come oggi. La scelta è ricordata in AsyncStorage.
  const [firstRunPromptVisible, setFirstRunPromptVisible] = useState(false);
  // Avviso non bloccante sullo stato dell'account (Fase 4, Blocco 9):
  // sessione scaduta o non ripristinata all'avvio, errore del link di
  // conferma/recovery. Non blocca il player IPTV né la navigazione;
  // si chiude con la X e sparisce al login riuscito.
  const [streamixSessionNotice, setStreamixSessionNotice] = useState<StreamixSessionNotice | null>(null);
  // Sincronizzazione preferiti + cronologia (Fase 4, Blocco 8): attiva
  // solo con sessione Streamix; in guest il motore non esiste e non
  // parte nessuna chiamata. `syncStatus` alimenta l'indicatore in
  // Impostazioni (sezione "Account Streamix").
  const [syncStatus, setSyncStatus] = useState<SyncStatusInfo>({ status: 'idle', lastSyncAt: null });
  const syncEngineRef = useRef<StreamixSyncEngine | null>(null);
  // Ref specchio degli stati, perché i callback registrati una sola
  // volta (ascolto auth, debounce sync) non vedrebbero gli stati nuovi.
  // `accountRef` esiste già più sotto (listener hashchange) e viene
  // aggiornato a ogni render: lo riuso qui.
  const streamixUserRef = useRef<StreamixSessionUser | null>(null);
  const catalogRef = useRef<{ liveChannels: LiveStream[]; homeVod: VodStream[]; homeSeries: SeriesItem[] }>({
    liveChannels: [],
    homeVod: [],
    homeSeries: [],
  });
  useEffect(() => {
    streamixUserRef.current = streamixUser;
  }, [streamixUser]);
  // Il catalogo va specchiato a ogni render: i callback registrati una
  // sola volta (ascolto auth, debounce sync) costruiscono i candidati
  // per la risoluzione delle shell da qui.
  useEffect(() => {
    catalogRef.current = { liveChannels, homeVod, homeSeries };
  });

  const getSyncEngine = (): StreamixSyncEngine | null => {
    if (Platform.OS !== 'web' || !isSupabaseConfigured()) return null;
    if (!syncEngineRef.current) {
      syncEngineRef.current = new StreamixSyncEngine({
        getClient: () => getSupabaseClient(),
        onStatus: (info) => setSyncStatus(info),
        // Una sync (anche con debounce) può scaricare o cancellare voci
        // in locale da un altro dispositivo: in quel caso le liste in
        // App vanno ricaricate, altrimenti la UI resterebbe ferma ai
        // dati precedenti fino al prossimo reload. Le sync manuali
        // ricaricano già di loro (runSyncAfterLogin): la doppia lettura
        // è innocua (stesso storage).
        onSyncRun: (summary) => {
          if (
            summary.downloadedFav + summary.downloadedHist +
            summary.deletedLocalFav + summary.deletedLocalHist === 0
          ) return;
          const acc = accountRef.current;
          if (!acc) return;
          void loadFavorites(acc.id);
          void loadHistory(acc.id);
        },
      });
    }
    return syncEngineRef.current;
  };

  // Candidati per risolvere le shell scaricate contro il catalogo
  // locale: canali live completi, film e serie della Home.
  const buildSyncCandidates = (): CatalogCandidate[] => {
    const { liveChannels: full, homeVod: vod, homeSeries: series } = catalogRef.current;
    return [
      ...full.map((c) => ({
        type: 'live' as const,
        streamId: c.stream_id,
        title: c.name,
        icon: c.stream_icon,
        categoryId: c.category_id,
        rawItem: c,
      })),
      ...vod.map((v) => ({
        type: 'vod' as const,
        streamId: v.stream_id,
        title: v.name,
        icon: v.stream_icon,
        categoryId: v.category_id,
        rawItem: v,
      })),
      ...series.map((s) => ({
        type: 'series' as const,
        streamId: s.series_id,
        title: s.name,
        poster: s.cover,
        rawItem: s,
      })),
    ];
  };

  // Sync completa + ricarica delle liste locali (dopo login Streamix,
  // dopo il rilevamento della sessione all'avvio, da "Sincronizza ora").
  const runSyncAfterLogin = useCallback(async () => {
    const acc = accountRef.current;
    const engine = getSyncEngine();
    if (!acc || !engine) return;
    await engine.syncNow(acc.id, buildSyncCandidates(), { force: true });
    await loadFavorites(acc.id);
    await loadHistory(acc.id);
  }, []);

  // Sync con debounce dopo una modifica locale (solo se loggati).
  const scheduleSyncAfterLocalChange = useCallback(() => {
    const acc = accountRef.current;
    const engine = getSyncEngine();
    if (!acc || !engine || !streamixUserRef.current) return;
    engine.scheduleSync(acc.id, buildSyncCandidates());
  }, []);

  // "Sincronizza ora" da Impostazioni.
  const handleSyncNow = useCallback(async () => {
    await runSyncAfterLogin();
  }, [runSyncAfterLogin]);
  // Recupero password (Fase 4, Blocco 6): true quando l'avvio rileva
  // un callback di recovery (`handleStreamixAuthCallback` →
  // `isRecovery: true`): l'app mostra "Imposta la nuova password".
  // La modale si può chiudere senza impostare la password: l'utente
  // resta loggato (sessione di recovery) e può cambiarla dopo da
  // Impostazioni; non viene riaperta a ogni avvio (il recovery si
  // rileva solo dal callback, non dalla sessione persistente).
  const [streamixRecoveryVisible, setStreamixRecoveryVisible] = useState(false);
  // "Password dimenticata?" dalla schermata di primo avvio (modifica
  // Giuseppe, 2026-12-11): la modale di recupero vive in App perché
  // la schermata non è dentro Impostazioni (che ha la sua copia).
  const [streamixResetVisible, setStreamixResetVisible] = useState(false);

  // Boot gate: il primo render avviene solo dopo che initApp ha completato,
  // così non si vede mai il guscio vuoto prima che compaia la login.
  const [booted, setBooted] = useState(false);

  // Health check del backend (Blocco 7): true quando il ping a
  // /api/version fallisce. Non blocca login né navigazione: è solo un
  // banner con pulsante "Riprova" in cima allo schermo.
  const [backendDown, setBackendDown] = useState(false);
  const [checkingBackend, setCheckingBackend] = useState(false);

  // Navigation State
  // Routing hash (Blocco 8): il tab iniziale viene dall'URL (es. #/vod),
  // così refresh e link aprono la sezione corrente. Solo Web: su nativo
  // non c'è location.hash. I dati del tab iniziale vengono caricati
  // dall'effetto post-boot (initApp carica sempre la prima categoria live).
  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      return parseHash(window.location.hash).tab;
    }
    return 'home';
  });
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [categorySearchQuery, setCategorySearchQuery] = useState('');

  // Data State
  const [categories, setCategories] = useState<Category[]>([]);
  const [streams, setStreams] = useState<any[]>([]);
  const [liveChannels, setLiveChannels] = useState<LiveStream[]>([]);
  const [liveCategories, setLiveCategories] = useState<Category[]>([]);
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [homeVod, setHomeVod] = useState<any[]>([]);
  const [homeSeries, setHomeSeries] = useState<any[]>([]);
  const [newContent, setNewContent] = useState<any[]>([]);
  const [homeLoading, setHomeLoading] = useState(false);
  const [homeCatalogAccountId, setHomeCatalogAccountId] = useState<string | null>(null);
  const [contentError, setContentError] = useState<string | null>(null);

  // A late response must never overwrite the screen the user has already moved to.
  const contentRequestId = useRef(0);
  const homeRequestId = useRef(0);

  // Catalogo live completo ('all') per ricerca ed EPG: viene caricato in
  // background dopo il boot, una sola volta per account. `liveFullRequestId`
  // invalida un caricamento in corso quando il tab Live carica 'all' da sé
  // o quando cambia account (login/logout).
  const liveFullCatalogAccountId = useRef<string | null>(null);
  const liveFullCatalogRequestId = useRef(0);

  // Modals & Playback State
  const [playingStream, setPlayingStream] = useState<PlayingStream | null>(null);
  const [selectedSeries, setSelectedSeries] = useState<SeriesItem | null>(null);
  const [selectedVod, setSelectedVod] = useState<VodStream | null>(null);
  const [isMiniPlayer, setIsMiniPlayer] = useState(false);
  const [history, setHistory] = useState<WatchHistoryItem[]>([]);
  const [nextSeriesEpisode, setNextSeriesEpisode] = useState<{
    episode: SeriesEpisode;
    seasonNum: number | string;
    seriesName: string;
    cover?: string;
    seriesId: string | number;
  } | null>(null);
  const seriesEpisodeRequestId = useRef(0);

  // EPG / TV Guide State
  const [epgMap, setEpgMap] = useState<Record<string, EPGChannelSchedule>>({});
  const [selectedEpgSchedule, setSelectedEpgSchedule] = useState<EPGChannelSchedule | null>(null);
  const [activeEpgStream, setActiveEpgStream] = useState<LiveStream | null>(null);
  const [epgModalVisible, setEpgModalVisible] = useState(false);

  const loadHistory = useCallback(async (accountId: string) => {
    try {
      const h = await StorageService.getHistory(accountId);
      setHistory(h);
    } catch (e) {
      console.error('Failed to load history:', e);
    }
  }, []);

  // Initial Boot
  useEffect(() => {
    initApp();
  }, []);

  const checkBackendHealth = useCallback(async () => {
    setCheckingBackend(true);
    try {
      const ok = await XtreamAPI.checkBackendHealth();
      setBackendDown(!ok);
    } catch {
      setBackendDown(true);
    } finally {
      setCheckingBackend(false);
    }
  }, []);

  // Health check dopo il boot gate: il ping non blocca il login né il
  // primo render; se il backend non risponde compare solo il banner.
  useEffect(() => {
    if (booted) {
      void checkBackendHealth();
    }
  }, [booted, checkBackendHealth]);

  // Account Streamix (Fase 4, Blocco 4): rilevamento sessione all'avvio
  // e gestione del ritorno dalla conferma email. Non blocca il boot
  // gate né il login IPTV e non cambia nulla in guest: senza sessione
  // (e senza parametri di callback nell'URL) non succede niente.
  // Solo Web e solo con Supabase configurato. Se c'è una sessione,
  // la riga in `profiles` viene creata/aggiornata (upsert idempotente).
  // Recupero password (Fase 4, Blocco 6): se il callback è un link di
  // recovery (`result.isRecovery`), si apre "Imposta la nuova password".
  const streamixAuthChecked = useRef(false);
  useEffect(() => {
    if (!booted || streamixAuthChecked.current) return;
    streamixAuthChecked.current = true;
    if (Platform.OS !== 'web' || !isSupabaseConfigured()) return;
    void (async () => {
      try {
        const client = getSupabaseClient();
        if (!client) return;
        const result = await handleStreamixAuthCallback(client);
        if (result.sessionUser) {
          await ensureStreamixProfile(client, result.sessionUser);
          setStreamixUser(result.sessionUser);
          setStreamixSessionNotice(null);
          // Sync (Fase 4, Blocco 8): sessione rilevata all'avvio ->
          // download + upload con merge last-write-wins.
          const engine = getSyncEngine();
          if (engine) {
            engine.setUserId(result.sessionUser.id);
            await runSyncAfterLogin();
          }
          if (result.isRecovery) {
            setStreamixRecoveryVisible(true);
          }
        } else if (result.error) {
          // Link di conferma/recovery scaduto (Blocco 9): l'errore non
          // va più perso in silenzio, ma mostrato come avviso.
          setStreamixSessionNotice({ kind: 'callback-error', message: result.error });
        } else if (result.sessionStatus === 'expired') {
          // C'era una sessione salvata ma non è più valida (Blocco 9).
          setStreamixSessionNotice({ kind: 'expired', message: STREAMIX_SESSION_EXPIRED_MESSAGE });
        } else if (result.sessionStatus === 'offline') {
          // C'era una sessione salvata ma la rete non ha permesso di
          // verificarla (Blocco 9): i dati locali sono intatti.
          setStreamixSessionNotice({ kind: 'offline', message: STREAMIX_SESSION_OFFLINE_MESSAGE });
        }
        // Domanda di primo avvio (modifica Giuseppe, 2026-12-11):
        // solo senza sessione e solo se la rete ha permesso di
        // verificarlo (con sessione offline non si chiede nulla: la
        // sessione potrebbe tornare da sola). Il login IPTV resta
        // sotto, già visibile se non c'è account: la domanda gli sta
        // sopra, non lo sostituisce e non lo blocca.
        if (!result.sessionUser) {
          const seen = await hasSeenFirstRunPrompt();
          if (
            shouldShowFirstRunPrompt({
              supabaseConfigured: true,
              hasStreamixSession: false,
              sessionOffline: result.sessionStatus === 'offline',
              seen,
            })
          ) {
            setFirstRunPromptVisible(true);
          }
        }
      } catch (e) {
        console.warn('Streamix auth callback non riuscito:', e);
      }
    })();
  }, [booted]);

  // Account Streamix (Fase 4, Blocco 5): ascolto dei cambi di sessione
  // (login da Impostazioni, logout, refresh del token) così che
  // `streamixUser` si aggiorni ovunque senza ricaricare. Solo Web e
  // solo con Supabase configurato; in guest non succede niente. A
  // SIGNED_IN la riga in `profiles` viene creata/aggiornata (upsert
  // idempotente, come nell'effect di boot); a SIGNED_OUT si torna in
  // guest; a TOKEN_REFRESHED/INITIAL_SESSION si riallinea l'utente.
  // Profilo (Fase 4, Blocco 7): a USER_UPDATED (dopo `updateUser`,
  // es. cambio del nome visualizzato) si riallinea l'utente così che
  // la card in Impostazioni mostri il nuovo nome senza ricaricare.
  //
  // Domanda di primo avvio (modifica Giuseppe, 2026-12-11): se arriva
  // una sessione Streamix (login dalla schermata stessa o da
  // Impostazioni), la domanda sparisce e la scelta è ricordata:
  // l'utente ha scelto di avere un account.
  useEffect(() => {
    if (streamixUser) {
      setFirstRunPromptVisible(false);
      void markFirstRunPromptSeen();
    }
  }, [streamixUser]);
  const streamixListenerRegistered = useRef(false);
  useEffect(() => {
    if (!booted || streamixListenerRegistered.current) return;
    streamixListenerRegistered.current = true;
    if (Platform.OS !== 'web' || !isSupabaseConfigured()) return;
    const client = getSupabaseClient();
    if (!client) return;
    const unsubscribe = subscribeStreamixAuthChanges(client, (event, user) => {
      if (event === 'SIGNED_IN' && user) {
        void (async () => {
          await ensureStreamixProfile(client, user);
          setStreamixUser(user);
          setStreamixSessionNotice(null);
          // Sync (Fase 4, Blocco 8): login -> download + upload.
          const engine = getSyncEngine();
          if (engine) {
            engine.setUserId(user.id);
            await runSyncAfterLogin();
          }
        })();
        return;
      }
      if (event === 'SIGNED_OUT') {
        // Sync (Fase 4, Blocco 8): logout -> stop, nessun dato locale
        // toccato, nessuna sync dopo il logout.
        getSyncEngine()?.setUserId(null);
        // Sessione scaduta durante l'uso (Blocco 9): se il logout NON
        // è stato volontario (refresh fallito, token revocato) e c'era
        // una sessione, l'app torna in guest ma lo dice all'utente
        // invece di farlo in silenzio. I dati locali restano intatti.
        const wasVoluntary = consumeVoluntaryStreamixSignOut();
        const hadSession = streamixUserRef.current !== null;
        setStreamixUser(null);
        if (!wasVoluntary && hadSession) {
          setStreamixSessionNotice({ kind: 'expired', message: STREAMIX_SESSION_EXPIRED_MESSAGE });
        }
        return;
      }
      if ((event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION' || event === 'USER_UPDATED') && user) {
        setStreamixUser(user);
      }
    });
    return () => {
      unsubscribe();
    };
  }, [booted]);

  const initApp = async () => {
    try {
      const activeId = await StorageService.getActiveAccountId();
      const accounts = await StorageService.getAccounts();
      const current = accounts.find(a => a.id === activeId) || accounts[0];

      if (current) {
        setAccount(current);
        loadFavorites(current.id);
        loadHistory(current.id);
        loadCategoriesAndStreams(current, 'live');
        loadHomeCatalog(current);
        // Il catalogo live completo serve alla ricerca e all'EPG: viene
        // caricato in background senza bloccare il primo render (la
        // ricerca resta usabile sul catalogo parziale finché non arriva).
        loadFullLiveCatalogInBackground(current);
      } else {
        setLoginModalVisible(true);
      }
    } catch (e) {
      console.error('Init error:', e);
      setLoginModalVisible(true);
    } finally {
      setBooted(true);
    }
  };

  const loadFavorites = async (accountId: string) => {
    const favs = await StorageService.getFavorites(accountId);
    setFavorites(favs);
  };

  // Load the complete VOD and series catalogs for the Home dashboard.
  // This uses the existing API and cache without changing playback behavior.
  const loadHomeCatalog = async (targetAccount: Account, forceRefresh: boolean = false) => {
    const requestId = ++homeRequestId.current;
    setHomeLoading(true);
    let catalogFetched = forceRefresh;
    try {
      if (forceRefresh && targetAccount.accountType === 'm3u' && (targetAccount.m3uUrl || targetAccount.host)) {
        await XtreamAPI.loadM3U(targetAccount.m3uUrl || targetAccount.host, targetAccount.name, targetAccount.useProxy);
      }

      const loadType = async (type: MediaType) => {
        let items: any[] | null = null;
        if (!forceRefresh) {
          items = await StorageService.getCachedStreams(targetAccount.id, type, 'all');
        }
        if (!items || items.length === 0) {
          items = await XtreamAPI.getStreams(targetAccount, type);
          catalogFetched = true;
          await StorageService.cacheStreams(targetAccount.id, type, 'all', items);
        }
        return items;
      };

      const [vodItems, seriesItems] = await Promise.all([loadType('vod'), loadType('series')]);
      if (requestId !== homeRequestId.current) return;

      const recentItems = await NewContentService.updateCatalog(
        targetAccount,
        vodItems,
        seriesItems,
        catalogFetched
      );
      setNewContent(recentItems);

      if (requestId !== homeRequestId.current) return;
      setHomeVod(vodItems);
      setHomeSeries(seriesItems);
      setHomeCatalogAccountId(targetAccount.id);
    } catch (e: any) {
      console.warn('Failed to load Home catalog:', e?.message || e);
    } finally {
      if (requestId === homeRequestId.current) {
        setHomeLoading(false);
      }
    }
  };

  // Load Categories & Streams when tab or account changes
  const loadCategoriesAndStreams = async (
    targetAccount: Account,
    tab: MediaType | 'favorites',
    catId?: string,
    forceRefresh: boolean = false
  ) => {
    if (tab === 'favorites') {
      loadFavorites(targetAccount.id);
      return;
    }

    const requestId = ++contentRequestId.current;
    setContentError(null);
    setLoading(true);
    try {
      if (forceRefresh && targetAccount.accountType === 'm3u' && (targetAccount.m3uUrl || targetAccount.host)) {
        await XtreamAPI.loadM3U(targetAccount.m3uUrl || targetAccount.host, targetAccount.name, targetAccount.useProxy);
      }

      // 1. Fetch Categories
      let cats: Category[] | null = null;
      if (!forceRefresh) {
        cats = await StorageService.getCachedCategories(targetAccount.id, tab);
      }

      if (!cats || cats.length === 0) {
        cats = await XtreamAPI.getCategories(targetAccount, tab);
        await StorageService.cacheCategories(targetAccount.id, tab, cats);
      }
      // Determine initial category to select:
      // If catId was explicitly provided (e.g. user selected from sheet/sidebar), use it.
      // Otherwise, the user requested that the first category selected is NOT 'all', but the first available category right after it (cats[0])!
      let targetCatId = catId;
      if (!targetCatId) {
        if (cats && cats.length > 0) {
          targetCatId = String(cats[0].category_id);
        } else {
          targetCatId = 'all';
        }
      }
      // 2. Fetch Streams for Category
      let streamList: any[] | null = null;
      if (!forceRefresh) {
        streamList = await StorageService.getCachedStreams(targetAccount.id, tab, targetCatId);
      }

      if (!streamList || streamList.length === 0) {
        streamList = await XtreamAPI.getStreams(targetAccount, tab, targetCatId === 'all' ? undefined : targetCatId);
        await StorageService.cacheStreams(targetAccount.id, tab, targetCatId, streamList);
      }
      if (requestId !== contentRequestId.current) return;

      setCategories(cats);
      setSelectedCategoryId(targetCatId);
      setStreams(streamList);

      if (tab === 'live') {
        setLiveCategories(cats);
        // Non sovrascrivere mai il catalogo completo con una singola
        // categoria: il caricamento in background (Blocco 5) può aver già
        // messo in liveChannels il catalogo 'all' mentre questa chiamata
        // era in volo. Il vecchio controllo su liveChannels.length era
        // inaffidabile perché la closure cattura il valore del render in
        // cui la funzione è stata creata (stale): se il background
        // completava prima, la categoria singola vinceva la race e la
        // ricerca/EPG restavano parziali finché non si apriva il tab Live.
        // Il marcatore ref dice se il catalogo completo è già in
        // liveChannels per questo account.
        if (targetCatId === 'all' || liveFullCatalogAccountId.current !== targetAccount.id) {
          setLiveChannels(streamList as LiveStream[]);
        }
        if (targetCatId === 'all') {
          // Il catalogo completo è già caricato (tab Live o EPG): il
          // caricamento in background per la ricerca non deve ripartire
          // né duplicare la richiesta. Invalida anche un eventuale
          // caricamento in corso, che al completamento non farà nulla.
          liveFullCatalogAccountId.current = targetAccount.id;
          liveFullCatalogRequestId.current++;
        }
      }
    } catch (e: any) {
      console.warn('Failed to load data:', e.message);
      if (requestId === contentRequestId.current) {
        // Mostra il messaggio specifico dell'errore (titolo + dettaglio
        // del backend, quando presenti); il testo generico resta solo
        // come fallback quando non c'è un messaggio specifico.
        setContentError(e?.message || 'Impossibile caricare i contenuti. Verifica la playlist o riprova.');
      }
    } finally {
      if (requestId === contentRequestId.current) {
        setLoading(false);
      }
    }
  };

  // Carica in background il catalogo live completo ('all') per la ricerca
  // e l'EPG, senza bloccare il primo render. Una sola volta per account:
  // se il tab Live ha già caricato 'all', o se un caricamento è già
  // avvenuto, non riparte. Se fallisce, la ricerca continua sul catalogo
  // parziale (degrado graduale, nessun errore visibile). Rispetta la cache
  // (TTL 6 h): se il catalogo completo è già in cache, lo usa senza
  // rifare la richiesta.
  const loadFullLiveCatalogInBackground = useCallback(async (targetAccount: Account) => {
    if (liveFullCatalogAccountId.current === targetAccount.id) return;
    const requestId = ++liveFullCatalogRequestId.current;
    const full = await loadFullLiveCatalog(targetAccount, {
      getCachedStreams: StorageService.getCachedStreams,
      getStreams: (acc) => XtreamAPI.getStreams(acc, 'live'),
      cacheStreams: StorageService.cacheStreams,
    });
    // Nel frattempo l'utente può aver cambiato account o aperto il tab
    // Live: in quel caso il catalogo completo è già a posto e questo
    // risultato tardivo non deve sovrascrivere nulla.
    if (requestId !== liveFullCatalogRequestId.current) return;
    if (full && full.length > 0) {
      setLiveChannels(full);
      liveFullCatalogAccountId.current = targetAccount.id;
      // Sync (Fase 4, Blocco 8): il catalogo completo è arrivato, le
      // shell scaricate e non risolte possono risolversi ora.
      if (streamixUserRef.current) {
        void (async () => {
          const engine = getSyncEngine();
          if (!engine) return;
          const resolved = await engine.resolveShells(targetAccount.id, buildSyncCandidates());
          if (resolved > 0) {
            await loadFavorites(targetAccount.id);
            await loadHistory(targetAccount.id);
          }
        })();
      }
    }
  }, []);

  // --- Routing URL web con hash (Blocco 8) ---
  // Sincronizza activeTab con location.hash. pushState per i cambi di
  // tab (Indietro/Avanti naviga tra i tab); replaceState per la query
  // di ricerca (ogni tasto non deve creare una voce di cronologia).
  // Se l'hash è già quello desiderato non si tocca la cronologia.
  const syncTabHash = useCallback((tab: NavTab) => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const next = hashForTab(tab);
    if (window.location.hash === next) return;
    window.history.pushState(null, '', next);
  }, []);

  const syncSearchHash = useCallback((query: string) => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const next = hashForTab('search', query);
    if (window.location.hash === next) return;
    window.history.replaceState(null, '', next);
  }, []);

  // Il listener `hashchange` è registrato una sola volta e deve vedere
  // lo stato corrente; `handleTabChange` viene ricreata a ogni render,
  // quindi la si legge da questi ref (aggiornati a ogni render) per
  // non soffrire di closure stale.
  const activeTabRef = useRef<NavTab>(activeTab);
  const accountRef = useRef<Account | null>(null);
  const handleTabChangeRef = useRef<(newTab: NavTab, opts?: { searchQuery?: string }) => Promise<void>>(async () => {});

  const handleGlobalSearchChange = (value: string) => {
    setSearchQuery(value);
    if (value.trim().length > 0) {
      setActiveTab('search');
      // La query vive nell'URL (replaceState: digitare non crea voci di
      // cronologia); refresh e Indietro la ritrovano.
      syncSearchHash(value);
    } else if (activeTabRef.current === 'search') {
      syncSearchHash('');
    }
  };

  const handleTabChange = async (newTab: NavTab, opts?: { searchQuery?: string }) => {
    // Routing hash (Blocco 8): il cambio di tab aggiorna l'URL
    // (pushState: Indietro/Avanti naviga tra i tab). Se l'hash è già
    // quello giusto (es. arrivo da Indietro o da refresh) non si tocca
    // la cronologia. Per il tab search con query (arrivo da un hash con
    // ?q=...), l'hash mantiene la query e la query viene ripristinata
    // invece di essere azzerata.
    const searchQueryFromHash = newTab === 'search' ? opts?.searchQuery : undefined;
    if (searchQueryFromHash) {
      syncSearchHash(searchQueryFromHash);
    } else {
      syncTabHash(newTab);
    }
    setActiveTab(newTab);
    setSearchQuery(searchQueryFromHash ?? '');
    setCategorySearchQuery('');
    // Immediately clear state to prevent stale content from previous tab (e.g. movies showing in series tab)
    setStreams([]);
    setCategories([]);
    setSelectedCategoryId('all');

    // Home, Search and Settings are UI-only tabs and do not trigger a media-category request.
    if (newTab === 'home' || newTab === 'search' || newTab === 'settings') {
      if (newTab === 'home' && account && homeCatalogAccountId !== account.id) {
        await loadHomeCatalog(account);
      }
      return;
    }
    if (!account) return;
    if (newTab === 'epg') {
      if (liveChannels.length === 0) {
        await loadCategoriesAndStreams(account, 'live', 'all');
      }
    } else if (newTab === 'favorites') {
      loadFavorites(account.id);
    } else {
      await loadCategoriesAndStreams(account, newTab, 'all');
    }
  };

  // Routing hash (Blocco 8): tiene aggiornati i ref letti dal listener
  // `hashchange` (registrato una sola volta).
  useEffect(() => {
    activeTabRef.current = activeTab;
    accountRef.current = account;
    handleTabChangeRef.current = handleTabChange;
  });

  // All'avvio, se l'URL chiede un tab diverso dalla home, lo si apre
  // dopo il boot gate (una sola volta): il caricamento dei dati del tab
  // avviene qui perché initApp carica sempre la prima categoria live.
  // Senza account la modale di login resta prioritaria e il tab è
  // irrilevante (dopo il login, handleLoginSuccess carica i dati del
  // tab iniziale, già letto dall'hash).
  const initialHashApplied = useRef(false);
  useEffect(() => {
    if (!booted || initialHashApplied.current) return;
    initialHashApplied.current = true;
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const { tab, query } = parseHash(window.location.hash);
    if (tab === 'home') {
      // Hash sconosciuto o assente: normalizza l'URL alla home senza
      // creare voci di cronologia (replaceState, non pushState).
      if (window.location.hash !== '' && window.location.hash !== '#/') {
        window.history.replaceState(null, '', '#/');
      }
      return;
    }
    if (!account) return;
    void handleTabChange(tab, tab === 'search' ? { searchQuery: query } : undefined);
  }, [booted]);

  // Indietro/Avanti del browser, link incollato e refresh aprono il tab
  // dell'URL. pushState non genera hashchange, quindi non c'è loop con
  // handleTabChange (che aggiorna l'hash solo se diverso).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onHashChange = () => {
      const { tab, query } = parseHash(window.location.hash);
      if (tab === 'home' && window.location.hash !== '' && window.location.hash !== '#/') {
        // Hash sconosciuto: normalizza l'URL alla home senza creare
        // una voce di cronologia.
        window.history.replaceState(null, '', '#/');
      }
      if (tab === activeTabRef.current) {
        // Stesso tab, cambia solo la query di ricerca (es. Indietro tra
        // #/search?q=a e #/search?q=b, o tra #/search?q=a e #/search).
        if (tab === 'search') setSearchQuery(query ?? '');
        return;
      }
      if (!accountRef.current) return;
      void handleTabChangeRef.current(tab, tab === 'search' ? { searchQuery: query } : undefined);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const handleSelectCategory = (catId: string) => {
    setSelectedCategoryId(catId);
    if (account && activeTab !== 'home' && activeTab !== 'favorites' && activeTab !== 'epg' && activeTab !== 'search' && activeTab !== 'settings') {
      loadCategoriesAndStreams(account, activeTab, catId);
    }
  };

  const handleRefresh = async () => {
    if (!account) return;
    setRefreshing(true);
    await StorageService.clearCache(account.id);
    // La cache 'all' è stata svuotata: il catalogo live completo va
    // ricaricato in background dopo il refresh, altrimenti la ricerca
    // resterebbe sul catalogo parziale.
    liveFullCatalogAccountId.current = null;
    const targetTab = activeTab === 'epg' || activeTab === 'home' || activeTab === 'search' || activeTab === 'settings' ? 'live' : activeTab;
    await Promise.all([
      loadCategoriesAndStreams(account, targetTab, selectedCategoryId, true),
      loadHomeCatalog(account, true),
      loadFavorites(account.id)
    ]);
    loadFullLiveCatalogInBackground(account);
    setRefreshing(false);
  };

  const handleLoginSuccess = (newAccount: Account) => {
    setAccount(newAccount);
    loadFavorites(newAccount.id);
    loadHistory(newAccount.id);
    setHomeVod([]);
    setHomeSeries([]);
    setNewContent([]);
    setHomeCatalogAccountId(null);
    const targetTab = activeTab === 'epg' || activeTab === 'home' || activeTab === 'search' || activeTab === 'settings' ? 'live' : activeTab;
    loadCategoriesAndStreams(newAccount, targetTab, undefined, true);
    loadHomeCatalog(newAccount, true);
    // Nuovo account: il catalogo live completo va ricaricato in
    // background (il marcatore del vecchio account non vale più).
    liveFullCatalogAccountId.current = null;
    liveFullCatalogRequestId.current++;
    loadFullLiveCatalogInBackground(newAccount);
    // Sync (Fase 4, Blocco 8): se c'è una sessione Streamix, i dati
    // locali del nuovo account IPTV vanno sincronizzati.
    if (streamixUserRef.current) {
      scheduleSyncAfterLocalChange();
    }
  };

  const handleLogout = async () => {
    if (account) {
      await StorageService.deleteAccount(account.id);
    }
    setAccount(null);
    setStreams([]);
    setCategories([]);
    setLiveChannels([]);
    setLiveCategories([]);
    setHomeVod([]);
    setHomeSeries([]);
    setNewContent([]);
    setHomeCatalogAccountId(null);
    // Invalida un eventuale caricamento in background del vecchio
    // account, così non può popolare la ricerca dopo il logout.
    liveFullCatalogAccountId.current = null;
    liveFullCatalogRequestId.current++;
    setLoginModalVisible(true);
  };

  const handleToggleFavorite = async (item: any) => {
    if (!account) return;
    // Nei tab di contenuto il tipo è il tab stesso; altrove (Preferiti, Home,
    // Ricerca, Impostazioni, Guida TV) va inferito dall'oggetto: gli stream
    // Xtream/M3U non hanno il campo `type` e `item.type || 'live'` segnava
    // come "live" anche film e serie, così la rimozione dai Preferiti
    // aggiungeva un duplicato invece di rimuovere (Blocco 9 Fase 2).
    const type: MediaType = (activeTab === 'live' || activeTab === 'vod' || activeTab === 'series')
      ? activeTab
      : inferMediaType(item);
    const isNowFav = await StorageService.toggleFavorite(account.id, item, type);
    await loadFavorites(account.id);
    // Sync (Fase 4, Blocco 8): rimozione -> tombstone per propagarla
    // in cloud; aggiunta/rimozione -> sync con debounce.
    const engine = getSyncEngine();
    if (engine && streamixUserRef.current) {
      if (!isNowFav) {
        const key = buildFavoriteKey(type, item.name || item.title || '');
        if (key) engine.recordFavoriteDeleted(key);
      }
      scheduleSyncAfterLocalChange();
    }
  };

  const handleOpenEpg = async (stream: LiveStream) => {
    if (!account) return;
    setActiveEpgStream(stream);
    const sid = String(stream.stream_id);
    let sched = epgMap[sid];
    if (!sched) {
      sched = await EPGService.getChannelEPG(account, stream);
      setEpgMap(prev => ({ ...prev, [sid]: sched }));
    }
    setSelectedEpgSchedule(sched);
    setEpgModalVisible(true);
  };

  const handleLoadEpg = async (channel: LiveStream): Promise<EPGChannelSchedule | null> => {
    if (!account) return null;
    const sid = String(channel.stream_id);
    if (epgMap[sid]) return epgMap[sid];
    const sched = await EPGService.getChannelEPG(account, channel);
    if (sched) {
      setEpgMap(prev => ({ ...prev, [sid]: sched }));
    }
    return sched;
  };

  const handlePressItem = (
    item: any,
    typeOverride?: MediaType,
    initialSeekTime?: number
  ) => {
    if (!account) return;
    const raw = item.rawItem || item;
    const currentTab = typeOverride || (activeTab === 'epg' || activeTab === 'settings' || activeTab === 'home' ? 'live' : (activeTab === 'favorites' ? (item.type || 'live') : activeTab));

    // 1. Check if Series
    const isSeries = Boolean(
      typeOverride === 'series' ||
      item.type === 'series' ||
      raw.series_id ||
      (currentTab === 'series')
    );
    if (isSeries) {
      setSelectedSeries(raw as SeriesItem);
      return;
    }

    // 2. Check if Movie / VOD
    const isVod = Boolean(
      typeOverride === 'vod' ||
      item.type === 'vod' ||
      raw.stream_type === 'movie' ||
      raw.container_extension ||
      (typeof raw.direct_source === 'string' && (
        raw.direct_source.includes('/movie/') ||
        raw.direct_source.endsWith('.mp4') ||
        raw.direct_source.endsWith('.mkv') ||
        raw.direct_source.endsWith('.avi')
      )) ||
      (currentTab === 'vod')
    );

    // Apri i dettagli per i normali clic sui film.
    // La cronologia, che passa initialSeekTime, continua invece
    // ad avviare direttamente il video dal punto salvato.
    if (isVod && initialSeekTime === undefined) {
      setSelectedSeries(null);
      setSelectedVod(raw as VodStream);
      return;
    }

    const detectedType: MediaType = isVod ? 'vod' : (currentTab === 'live' ? 'live' : (activeTab === 'epg' ? 'live' : 'live'));
    const isApple = Platform.OS === 'ios' || Platform.OS === 'macos' || (Platform.OS === 'web' && typeof navigator !== 'undefined' && /Macintosh|iPhone|iPad|iPod/i.test(navigator.userAgent));
    const defaultLiveExt = isApple ? 'm3u8' : 'ts';
    const extension = raw.container_extension || (detectedType === 'live' ? defaultLiveExt : 'mp4');

    const streamUrl = XtreamAPI.buildStreamUrl(
      account,
      raw,
      detectedType,
      extension
    );

    const sid = String(raw.stream_id || raw.id || item.streamId || '');
    const epg = epgMap[sid];
    const subTitle = (detectedType === 'live' && epg?.current)
      ? `${epg.current.title} (${epg.current.start} - ${epg.current.end})`
      : undefined;

    setIsMiniPlayer(false);
    setPlayingStream({
      streamId: sid,
      title: raw.name || raw.title || item.title || 'Contenuto',
      subTitle,
      type: detectedType,
      streamUrl,
      poster: raw.stream_icon || raw.cover || item.icon,
      extension,
      rawItem: raw,
      initialSeekTime
    });
  };

  // Lista da scorrere con lo zapping (Fase 3, Blocco 6): la categoria
  // del canale in riproduzione nel catalogo live completo, altrimenti
  // l'intero catalogo; `null` se il canale non è nel catalogo (in
  // quel caso i pulsanti di zapping non vengono mostrati).
  const zapList = useMemo(() => {
    if (!playingStream || playingStream.type !== 'live') return null;
    return resolveZapList(liveChannels, String(playingStream.streamId), playingStream.rawItem?.category_id);
  }, [playingStream, liveChannels]);

  // Cambio canale da zapping (Fase 3, Blocco 6): passa dal percorso
  // normale di cambio canale (`handlePressItem` con typeOverride
  // 'live'), quindi con la guardia `streamSession` del Blocco 1 —
  // niente race sul cambio rapido.
  const handleZapChannel = useCallback((direction: 'prev' | 'next') => {
    if (!zapList || !playingStream) return;
    const target = getZapTarget(zapList, String(playingStream.streamId), direction);
    if (!target) return;
    handlePressItem(target, 'live');
  }, [zapList, playingStream]);

  const handlePlayVod = (item: VodStream, initialSeekTime?: number) => {
    if (!account) return;

    const extension = item.container_extension || 'mp4';
    const streamUrl = XtreamAPI.buildStreamUrl(
      account,
      item,
      'vod',
      extension
    );

    setIsMiniPlayer(false);
    setPlayingStream({
      streamId: String(item.stream_id),
      title: item.name || 'Film',
      type: 'vod',
      streamUrl,
      poster: item.stream_icon,
      extension,
      rawItem: item,
      initialSeekTime
    });
  };

  const handleToggleContentFavorite = async (
    item: any,
    type: MediaType
  ) => {
    if (!account) return;
    const isNowFav = await StorageService.toggleFavorite(account.id, item, type);
    await loadFavorites(account.id);
    // Sync (Fase 4, Blocco 8): come handleToggleFavorite.
    const engine = getSyncEngine();
    if (engine && streamixUserRef.current) {
      if (!isNowFav) {
        const key = buildFavoriteKey(type, item.name || item.title || '');
        if (key) engine.recordFavoriteDeleted(key);
      }
      scheduleSyncAfterLocalChange();
    }
  };

  const handlePlaySeriesEpisode = (
    episode: SeriesEpisode,
    seasonNum: number | string,
    seriesName: string,
    cover?: string,
    seriesId?: string | number,
    initialSeekTime?: number
  ) => {
    if (!account) return;

    // Chiudi il pannello serie prima di avviare l'episodio.
    setSelectedSeries(null);
    setNextSeriesEpisode(null);
    const requestId = ++seriesEpisodeRequestId.current;

    // The series detail endpoint is the source of truth for an in-season episode
    // sequence. This lookup is deliberately non-blocking: playback still starts
    // immediately and Auto Next stays hidden if the list is unavailable.
    if (seriesId !== undefined && seriesId !== null) {
      void XtreamAPI.getSeriesInfo(account, seriesId)
        .then((details) => {
          if (requestId !== seriesEpisodeRequestId.current) return;
          const seasonEpisodes = details?.episodes?.[String(seasonNum)] || [];
          const ordered = [...seasonEpisodes].sort((a, b) => {
            const orderA = Number(a.episode_num);
            const orderB = Number(b.episode_num);
            if (Number.isFinite(orderA) && Number.isFinite(orderB)) return orderA - orderB;
            return String(a.episode_num).localeCompare(String(b.episode_num), undefined, { numeric: true });
          });
          const currentIndex = ordered.findIndex((item) => String(item.id) === String(episode.id));
          const nextEpisode = currentIndex >= 0 ? ordered[currentIndex + 1] : undefined;
          if (nextEpisode) {
            setNextSeriesEpisode({ episode: nextEpisode, seasonNum, seriesName, cover, seriesId });
          }
        })
        .catch(() => {
          // The feature is optional; a failed metadata lookup must never affect playback.
        });
    }
    const streamUrl = XtreamAPI.buildStreamUrl(
      account,
      episode,
      'series',
      episode.container_extension || 'mp4'
    );

    setIsMiniPlayer(false);
    setPlayingStream({
      streamId: episode.id,
      title: episode.title || `Episodio ${episode.episode_num}`,
      subTitle: `${seriesName} • Stagione ${seasonNum}`,
      type: 'series',
      streamUrl,
      poster: cover,
      rawItem: episode,
      initialSeekTime,
      seriesName,
      seriesId,
      seasonNum,
      episodeNum: episode.episode_num
    });
  };

  const handlePressHistoryItem = useCallback((hItem: WatchHistoryItem) => {
    if (!account) return;
    if (hItem.type === 'series') {
      if (hItem.rawItem) {
        handlePlaySeriesEpisode(
          hItem.rawItem,
          hItem.seasonNum || 1,
          hItem.seriesName || hItem.title,
          hItem.poster,
          (hItem.rawItem as any)?.series_id,
          hItem.currentTime
        );
      }
    } else {
      const vodRaw = hItem.rawItem || {
        stream_id: hItem.id,
        name: hItem.title,
        stream_icon: hItem.poster,
        stream_type: 'movie',
        container_extension: 'mp4'
      };
      setSelectedSeries(null);
      setSelectedVod(vodRaw as VodStream);
    }
  }, [account]);

  const handleRemoveHistoryItem = useCallback(async (id: string) => {
    if (!account) return;
    // Sync (Fase 4, Blocco 8): rimozione -> tombstone per propagarla
    // in cloud (la chiave si ricava dalla voce prima di rimuoverla).
    const item = history.find((h) => h.id === id);
    await StorageService.removeHistoryItem(account.id, id);
    const engine = getSyncEngine();
    if (engine && streamixUserRef.current && item) {
      const key = buildHistoryKey(item);
      if (key) engine.recordHistoryDeleted(key);
      scheduleSyncAfterLocalChange();
    }
    loadHistory(account.id);
  }, [account, history, loadHistory]);

  const handleOpenInstallPwa = useCallback(async () => {
    const res = await PwaInstallService.promptInstall();
    if (res === 'ios_guide' || !PwaInstallService.canInstall()) {
      setPwaModalVisible(true);
    }
  }, []);

  // Boot gate: finché initApp non ha completato si mostra solo lo splash
  // con il logo, mai la shell dell'app (che senza account sarebbe vuota).
  if (!booted) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar style="light" />
        <View style={styles.bootSplash}>
          <Image
            source={require('./assets/iptv-player-logo.png')}
            style={styles.bootLogo}
            resizeMode="contain"
            accessibilityLabel="Streamix"
          />
          <ActivityIndicator size="small" color={colors.primary} style={styles.bootSpinner} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />

      {/* Banner backend non raggiungibile (Blocco 7): visibile in entrambe
          le shell, non blocca login né navigazione. */}
      {backendDown && (
        <View style={styles.backendBanner} accessibilityRole="alert">
          <View style={styles.backendBannerDot} />
          <View style={styles.backendBannerTexts}>
            <Text style={styles.backendBannerTitle}>Backend non raggiungibile</Text>
            <Text style={styles.backendBannerSub}>Controlla che il server sia avviato, poi riprova.</Text>
          </View>
          <TouchableOpacity
            style={styles.backendBannerButton}
            onPress={() => void checkBackendHealth()}
            disabled={checkingBackend}
            accessibilityLabel="Riprova connessione al backend"
          >
            <Text style={styles.backendBannerButtonText}>{checkingBackend ? 'Controllo…' : 'Riprova'}</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Avviso non bloccante sull'account Streamix (Fase 4, Blocco 9):
          sessione scaduta o non ripristinata all'avvio, errore del link
          di conferma/recovery. Non blocca il player né la navigazione:
          si chiude con "Chiudi" e sparisce al login riuscito. */}
      {streamixSessionNotice && (
        <View style={styles.backendBanner} accessibilityRole="alert">
          <View style={styles.backendBannerDot} />
          <View style={styles.backendBannerTexts}>
            <Text style={styles.backendBannerTitle}>
              {streamixSessionNotice.kind === 'offline' ? 'Connessione non disponibile' : 'Account Streamix'}
            </Text>
            <Text style={styles.backendBannerSub}>{streamixSessionNotice.message}</Text>
          </View>
          <TouchableOpacity
            style={styles.backendBannerButton}
            onPress={() => setStreamixSessionNotice(null)}
            accessibilityLabel="Chiudi avviso account Streamix"
          >
            <Text style={styles.backendBannerButtonText}>Chiudi</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Render Dedicated UI: Mobile or Desktop */}
      {activeMode === 'mobile' ? (
        <MobileApp
          account={account}
          activeTab={activeTab}
          onTabChange={handleTabChange}
          deviceMode={deviceMode}
          onSetDeviceMode={handleSetDeviceMode}
          searchQuery={searchQuery}
          onSearchChange={handleGlobalSearchChange}
          categories={categories}
          selectedCategoryId={selectedCategoryId}
          onSelectCategory={handleSelectCategory}
          streams={streams}
          liveChannels={liveChannels}
          liveCategories={liveCategories}
          favorites={favorites}
          history={history}
          homeVod={homeVod}
          homeSeries={homeSeries}
          newContent={newContent}
          homeLoading={homeLoading}
          onPressHistoryItem={handlePressHistoryItem}
          onRemoveHistoryItem={handleRemoveHistoryItem}
          epgMap={epgMap}
          loading={loading}
          contentError={contentError}
          refreshing={refreshing}
          onRefresh={handleRefresh}
          onPressItem={handlePressItem}
          onToggleFavorite={handleToggleFavorite}
          onOpenEpgModal={handleOpenEpg}
          onLoadEpg={handleLoadEpg}
          onOpenLogin={() => setLoginModalVisible(true)}
          onLogout={handleLogout}
          onToggleDesktopMode={() => handleSetDeviceMode('desktop')}
          onOpenInstallPwa={handleOpenInstallPwa}
          streamixUser={streamixUser}
          onOpenStreamixSignUp={isSupabaseConfigured() ? () => setStreamixSignUpVisible(true) : undefined}
          streamixSessionNotice={streamixSessionNotice}
          onDismissStreamixSessionNotice={() => setStreamixSessionNotice(null)}
          syncStatus={syncStatus}
          onSyncNow={handleSyncNow}
        />
      ) : (
        <DesktopApp
          account={account}
          activeTab={activeTab}
          onTabChange={handleTabChange}
          deviceMode={deviceMode}
          onSetDeviceMode={handleSetDeviceMode}
          searchQuery={searchQuery}
          onSearchChange={handleGlobalSearchChange}
          categories={categories}
          selectedCategoryId={selectedCategoryId}
          onSelectCategory={handleSelectCategory}
          categorySearchQuery={categorySearchQuery}
          onCategorySearchChange={setCategorySearchQuery}
          streams={streams}
          liveChannels={liveChannels}
          liveCategories={liveCategories}
          favorites={favorites}
          history={history}
          homeVod={homeVod}
          homeSeries={homeSeries}
          newContent={newContent}
          homeLoading={homeLoading}
          onPressHistoryItem={handlePressHistoryItem}
          onRemoveHistoryItem={handleRemoveHistoryItem}
          epgMap={epgMap}
          loading={loading}
          contentError={contentError}
          refreshing={refreshing}
          onRefresh={handleRefresh}
          onPressItem={handlePressItem}
          onToggleFavorite={handleToggleFavorite}
          onOpenEpgModal={handleOpenEpg}
          onLoadEpg={handleLoadEpg}
          onOpenLogin={() => setLoginModalVisible(true)}
          onLogout={handleLogout}
          onToggleMobileMode={() => handleSetDeviceMode('mobile')}
          onOpenInstallPwa={handleOpenInstallPwa}
          streamixUser={streamixUser}
          onOpenStreamixSignUp={isSupabaseConfigured() ? () => setStreamixSignUpVisible(true) : undefined}
          streamixSessionNotice={streamixSessionNotice}
          onDismissStreamixSessionNotice={() => setStreamixSessionNotice(null)}
          syncStatus={syncStatus}
          onSyncNow={handleSyncNow}
        />
      )}

      {/* Shared Modals */}
      <EpgModal
        visible={epgModalVisible}
        schedule={selectedEpgSchedule}
        onClose={() => setEpgModalVisible(false)}
        onPlayChannel={() => {
          if (activeEpgStream) {
            handlePressItem(activeEpgStream);
          }
        }}
      />

      <ContentDetailsScreen
        account={account}
        vodItem={selectedVod}
        seriesItem={selectedSeries}
        resumeTime={
          selectedVod
            ? history.find(h =>
                h.type === 'vod' &&
                String(h.id) === String(selectedVod.stream_id) &&
                h.currentTime > 15 &&
                h.duration > 0 &&
                h.currentTime < h.duration - 30
              )?.currentTime
            : undefined
        }
        resumePercent={
          selectedVod
            ? history.find(h =>
                h.type === 'vod' &&
                String(h.id) === String(selectedVod.stream_id) &&
                h.currentTime > 15 &&
                h.duration > 0 &&
                h.currentTime < h.duration - 30
              )?.percent
            : undefined
        }
        isFavorite={Boolean(
          selectedVod
            ? favorites.some(f => String(f.streamId) === String(selectedVod.stream_id))
            : selectedSeries
              ? favorites.some(f => String(f.streamId) === String(selectedSeries.series_id))
              : false
        )}
        onClose={() => {
          setSelectedVod(null);
          setSelectedSeries(null);
        }}
        onToggleFavorite={handleToggleContentFavorite}
        onPlayVod={handlePlayVod}
        onPlayEpisode={handlePlaySeriesEpisode}
      />

      <UniversalVideoPlayer
        visible={!!playingStream}
        stream={playingStream}
        account={account}
        isMinimized={isMiniPlayer}
        onZapPrev={() => handleZapChannel('prev')}
        onZapNext={() => handleZapChannel('next')}
        canZap={zapList !== null && zapList.length > 1}
        onToggleMinimize={() => setIsMiniPlayer((prev) => !prev)}
        onWatchProgressUpdated={async () => {
          if (account) {
            await loadHistory(account.id);
            // Sync (Fase 4, Blocco 8): posizione salvata -> sync con
            // debounce (solo se loggati; in guest non succede niente).
            scheduleSyncAfterLocalChange();
          }
        }}
        nextEpisode={nextSeriesEpisode}
        onPlayNextEpisode={() => {
          if (!nextSeriesEpisode) return;
          handlePlaySeriesEpisode(
            nextSeriesEpisode.episode,
            nextSeriesEpisode.seasonNum,
            nextSeriesEpisode.seriesName,
            nextSeriesEpisode.cover,
            nextSeriesEpisode.seriesId
          );
        }}
        onClose={() => {
          setPlayingStream(null);
          setIsMiniPlayer(false);
          if (account) {
            loadHistory(account.id);
            // Sync (Fase 4, Blocco 8): alla chiusura la posizione
            // finale va sincronizzata (con debounce).
            scheduleSyncAfterLocalChange();
          }
        }}
        onOpenEpg={() => {
          if (playingStream?.rawItem) {
            handleOpenEpg(playingStream.rawItem);
          }
        }}
      />

      <LoginModal
        visible={loginModalVisible}
        onClose={() => setLoginModalVisible(false)}
        onLoginSuccess={handleLoginSuccess}
        canClose={account !== null}
      />

      {/* Domanda di primo avvio (modifica Giuseppe, 2026-12-11):
          sta sopra il login IPTV (reso prima: la domanda è la prima
          cosa che si vede) e sotto registrazione/recupero, che si
          aprono da qui. "Continua senza account" rivela il login IPTV
          già visibile sotto; "Crea account" apre la registrazione. */}
      <StreamixFirstRunModal
        visible={firstRunPromptVisible}
        onCreateAccount={() => {
          void markFirstRunPromptSeen();
          setFirstRunPromptVisible(false);
          setStreamixSignUpVisible(true);
        }}
        onContinueWithoutAccount={() => {
          void markFirstRunPromptSeen();
          setFirstRunPromptVisible(false);
        }}
        onForgotPassword={() => setStreamixResetVisible(true)}
        onOpenSignUp={() => setStreamixSignUpVisible(true)}
      />

      <StreamixSignUpModal
        visible={streamixSignUpVisible}
        onClose={() => setStreamixSignUpVisible(false)}
      />

      <StreamixPasswordResetModal
        visible={streamixResetVisible}
        onClose={() => setStreamixResetVisible(false)}
      />

      <StreamixSetPasswordModal
        visible={streamixRecoveryVisible}
        mode="recovery"
        onClose={() => setStreamixRecoveryVisible(false)}
      />

      <PwaInstallModal
        visible={pwaModalVisible}
        onClose={() => setPwaModalVisible(false)}
        isIOS={PwaInstallService.isIOS()}
        onInstallNative={() => PwaInstallService.promptInstall()}
      />
    </SafeAreaView>
  );
}

// L'ErrorBoundary avvolge l'intera app: un errore di rendering in una
// schermata mostra il fallback con pulsante di ricarica invece di
// lasciare la pagina nera (su Web) o l'app bloccata.
export default function AppWithErrorBoundary() {
  return (
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    width: '100%',
    height: '100%'
  },
  bootSplash: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  bootLogo: {
    width: 220,
    height: 66
  },
  bootSpinner: {
    marginTop: 24
  },
  backendBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(233, 184, 91, 0.12)',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 10
  },
  backendBannerDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.accentAmber,
    marginRight: 10
  },
  backendBannerTexts: {
    flex: 1
  },
  backendBannerTitle: {
    color: colors.accentAmber,
    fontSize: 13,
    fontWeight: '600'
  },
  backendBannerSub: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 1
  },
  backendBannerButton: {
    borderWidth: 1,
    borderColor: colors.accentAmber,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginLeft: 10
  },
  backendBannerButtonText: {
    color: colors.accentAmber,
    fontSize: 13,
    fontWeight: '600'
  }
});
