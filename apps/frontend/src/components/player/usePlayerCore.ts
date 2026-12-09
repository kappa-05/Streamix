import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Platform } from 'react-native';
import { PlayingStream, Account, MediaTrack, QualityLevel, PlaybackSpeed } from '../../types';
import { createInitialDiagnostics, PlayerDiagnostics, sanitizePlayerDiagnosticMessage } from '../../services/PlayerDiagnosticsService';
import {
  accumulatePlaybackQualityStats,
  createInitialPlaybackQualityStats,
  PLAYBACK_QUALITY_SAMPLE_INTERVAL_MS,
} from '../../services/playbackQuality';
import { XtreamAPI } from '../../services/api';
import { StorageService } from '../../services/storage';
import { createStreamSessionGuard, StreamSessionGuard } from '../../services/streamSession';
import { computeLiveBehindSeconds, liveEdgeSeekTarget, resolveLiveEdge, type LiveEdgeInput } from '../../services/liveEdge';
import { resolveSubtitleSelection, resolveSubtitleTrackList } from '../../services/subtitleTracks';
import { extractRawLiveSourceUrl, mapMediaInfoAudioTracks, mapNativeAudioTracks, type NativeAudioTrackLike } from '../../services/audioTracks';
import { isLiveStream, mapHlsAudioTracks, mapHlsQualityLevels, resolvePlayerEngine } from '../../services/playerEngine';
import {
  classifyHlsError,
  classifyHtml5Error,
  classifyMpegtsError,
  decideFallbackRecovery,
  extractHlsMediaPlaylistUrl,
  html5ErrorLabel,
  isBackendHlsMasterUrl,
  isBackendHlsMediaPlaylistUrl,
  needsAudioTranscode,
  withQueryParam,
} from '../../services/playerFallback';
import {
  AUTO_RETRY_DELAY_MS,
  STALL_CHECK_INTERVAL_MS,
  createWatchdogState,
  evaluateWatchdog,
  shouldAutoRetryTerminalError,
  watchdogOnPlaying,
  watchdogOnProgress,
  watchdogOnRecovery,
  watchdogOnWaiting,
  type WatchdogState,
} from '../../services/stallWatchdog';
import { backendUrl } from '../../config/runtime';

let HlsClass: any = null;
let mpegts: any = null;

if (Platform.OS === 'web') {
  try {
    HlsClass = require('hls.js');
    if (HlsClass?.default) HlsClass = HlsClass.default;
  } catch {}
  try {
    mpegts = require('mpegts.js');
    if (mpegts?.default) mpegts = mpegts.default;
  } catch {}
}

export type VideoFitMode = 'contain' | 'cover' | 'fill';

export interface UsePlayerCoreOptions {
  visible: boolean;
  stream: PlayingStream | null;
  account?: Account | null;
  isMinimized?: boolean;
  onClose: () => void;
  onWatchProgressUpdated?: () => void | Promise<void>;
  onPlaybackEnded?: () => void;
}

export function usePlayerCore({
  visible,
  stream,
  account,
  isMinimized = false,
  onClose,
  onWatchProgressUpdated,
  onPlaybackEnded
}: UsePlayerCoreOptions) {
  // Video element refs
  const webVideoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<any>(null);
  const mpegtsRef = useRef<any>(null);
  const currentStreamUrlRef = useRef<string>('');
  const activeStreamIdRef = useRef<string>('');
  const hlsFallbackAttemptedRef = useRef(false);
  const manifestReloadAttemptedRef = useRef(false);
  const h264FallbackAttemptedRef = useRef(false);
  const liveFallbackAttemptedRef = useRef(false);
  const liveFormatFallbackAttemptedRef = useRef(false);
  const liveTranscodeFallbackAttemptedRef = useRef(false);
  const mediaRecoveryAttemptedRef = useRef(false);
  const pendingSeekRef = useRef<number | null>(null);
  const resumeSeekAppliedRef = useRef(false);
  const loadStreamRef = useRef<((url: string) => void) | null>(null);

  // Guardia di sessione anti-race (Fase 3, Blocco 1): ogni caricamento di un
  // canale apre una nuova sessione. I fallback programmati con setTimeout e
  // le continuazioni dopo un await appartengono alla sessione che li ha
  // creati: se nel frattempo l'utente cambia canale (o chiude il player),
  // la sessione viene invalidata e quei fallback non toccano più il player.
  // Senza questo controllo il timeout del vecchio canale scattava dopo il
  // cambio e ricaricava l'URL del vecchio canale, distruggendo il motore
  // del nuovo. L'oggetto guardia è creato una sola volta e non cambia mai.
  const streamSessionRef = useRef<StreamSessionGuard | null>(null);
  if (streamSessionRef.current === null) {
    streamSessionRef.current = createStreamSessionGuard();
  }
  const streamSession = streamSessionRef.current;

  // Watchdog stallo + retry automatico (Fase 3, Blocco 4): lo stato del
  // watchdog vive in un ref (logica pura in `stallWatchdog.ts`) e viene
  // azzerato a ogni cambio canale / retry. `autoRetryAttemptedRef` segna
  // che il retry automatico dopo errore terminale è già stato usato in
  // questa sessione di caricamento (al massimo 1). `loadGenerationRef`
  // conta i caricamenti: se un reload (fallback o manuale) avviene mentre
  // un retry automatico è in sospeso, il retry viene ignorato allo
  // scadere — il nuovo caricamento ha già preso il posto del vecchio.
  const watchdogStateRef = useRef<WatchdogState | null>(null);
  if (watchdogStateRef.current === null) {
    watchdogStateRef.current = createWatchdogState();
  }
  const autoRetryAttemptedRef = useRef(false);
  const autoRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadGenerationRef = useRef(0);
  const autoRetryRef = useRef<(() => void) | null>(null);

  // Qualità di riproduzione (Fase 3, Blocco 8): i campioni di
  // `getVideoPlaybackQuality()` vivono in un ref, non nello stato —
  // aggiornarli ogni 10 s non deve ri-renderizzare il player. La
  // sincronizzazione nella diagnostica avviene solo quando l'utente
  // apre la modale (vedi `syncPlaybackQualityDiagnostics`).
  const playbackQualityRef = useRef(createInitialPlaybackQualityStats());

  // Core playback states
  const [isPlaying, setIsPlaying] = useState(true);
  const [isBuffering, setIsBuffering] = useState(true);
  const [firstFrameRendered, setFirstFrameRendered] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferPercent, setBufferPercent] = useState(0);
  // Ritardo dalla diretta in secondi (solo live, Fase 3 Blocco 6):
  // null quando il bordo live non è misurabile. Il ref tiene il valore
  // arrotondato per aggiornare lo stato solo quando cambia davvero
  // (timeupdate scatta ~4 volte al secondo: senza questo filtro ogni
  // tick ri-renderizzerebbe il player).
  const [liveBehindSeconds, setLiveBehindSeconds] = useState<number | null>(null);
  const liveBehindRoundedRef = useRef<number | null>(null);
  const [diagnostics, setDiagnostics] = useState<PlayerDiagnostics>(createInitialDiagnostics);

  // Audio & Aspect Ratio
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [videoFit, setVideoFit] = useState<VideoFitMode>('contain');
  const [fitFeedback, setFitFeedback] = useState<string | null>(null);
  const [volumeFeedback, setVolumeFeedback] = useState<number | null>(null);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1.0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Tracks & Quality
  const [audioTracks, setAudioTracks] = useState<MediaTrack[]>([]);
  const [subtitleTracks, setSubtitleTracks] = useState<MediaTrack[]>([]);
  const [qualityLevels, setQualityLevels] = useState<QualityLevel[]>([]);
  const [activeAudioTrack, setActiveAudioTrack] = useState<number>(0);
  const [activeSubtitleTrack, setActiveSubtitleTrack] = useState<number>(-1);
  const [activeQualityLevel, setActiveQualityLevel] = useState<number>(-1);

  // Modals visibility
  const [trackModalVisible, setTrackModalVisible] = useState(false);
  const [qualityModalVisible, setQualityModalVisible] = useState(false);
  const [speedModalVisible, setSpeedModalVisible] = useState(false);
  const [shortcutsModalVisible, setShortcutsModalVisible] = useState(false);

  // Autoplay banner & Errors
  const [showMutedBanner, setShowMutedBanner] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Resume prompt
  const [resumePrompt, setResumePrompt] = useState<{ visible: boolean; time: number } | null>(null);

  // Timeouts
  const fitTimeoutRef = useRef<any>(null);
  const volumeTimeoutRef = useRef<any>(null);
  const lastSaveTimeRef = useRef(0);
  const isSwitchingRef = useRef(false);
  const diagnosticsSessionStartedAtRef = useRef<number | null>(null);
  const firstPlaybackAtRef = useRef<number | null>(null);
  const bufferingStartedAtRef = useRef<number | null>(null);

  const addDiagnosticError = useCallback((message: string) => {
    setDiagnostics(prev => ({
      ...prev,
      errors: [...prev.errors, sanitizePlayerDiagnosticMessage(message)].slice(-10),
    }));
  }, []);

  const recordFallback = useCallback(() => {
    setDiagnostics(prev => ({
      ...prev,
      fallbackAttempts: prev.fallbackAttempts + 1,
    }));
  }, []);

  const setTerminalError = useCallback((message: string) => {
    setErrorMsg(message);
    setDiagnostics(prev => ({ ...prev, status: 'Errore' }));
  }, []);

  // Sincronizza i campioni di qualità video (tenuti in un ref per non
  // ri-renderizzare a ogni campione) nella diagnostica: chiamato quando
  // l'utente apre la modale diagnostica, così i valori mostrati sono
  // quelli correnti. Se i valori non sono cambiati dall'ultima
  // sincronizzazione, lo stato resta lo stesso oggetto (niente render).
  const syncPlaybackQualityDiagnostics = useCallback(() => {
    setDiagnostics(prev => (prev.playbackQuality === playbackQualityRef.current
      ? prev
      : { ...prev, playbackQuality: playbackQualityRef.current }));
  }, []);

  const clearPendingAutoRetry = useCallback(() => {
    if (autoRetryTimerRef.current !== null) {
      clearTimeout(autoRetryTimerRef.current);
      autoRetryTimerRef.current = null;
    }
  }, []);

  // Errore terminale di riproduzione (Fase 3, Blocco 4): il PRIMO errore
  // terminale di una sessione di caricamento non mostra subito il
  // messaggio, ma programma 1 retry automatico dopo ~2 s (gli errori
  // transienti — rete, segmento mancante — si risolvono spesso da soli).
  // Il retry parte solo se nel frattempo non è successo altro: il token
  // di sessione copre cambio canale/chiusura, la generazione copre un
  // reload (fallback o manuale) avvenuto nel frattempo. Se anche il retry
  // fallisce con un errore terminale, o se arriva un secondo errore
  // terminale consecutivo, il messaggio viene mostrato (e un eventuale
  // retry in sospeso annullato): niente loop infiniti, niente errori che
  // compaiono e spariscono da soli. Durante l'attesa resta lo spinner
  // (niente flash di errore). NON usare per errori che non sono di
  // riproduzione (es. cambio traccia audio fallito): lì il retry
  // dell'intero stream sarebbe sbagliato.
  const handleTerminalError = useCallback((message: string) => {
    if (shouldAutoRetryTerminalError(autoRetryAttemptedRef.current)) {
      autoRetryAttemptedRef.current = true;
      setDiagnostics(prev => ({ ...prev, autoRetries: prev.autoRetries + 1 }));
      console.info('[PlayerCore] Errore terminale, retry automatico tra 2 s:', message);
      const sessionToken = streamSession.token;
      const generation = loadGenerationRef.current;
      clearPendingAutoRetry();
      autoRetryTimerRef.current = setTimeout(() => {
        autoRetryTimerRef.current = null;
        if (!streamSession.isCurrent(sessionToken)) return;
        if (loadGenerationRef.current !== generation) return;
        autoRetryRef.current?.();
      }, AUTO_RETRY_DELAY_MS);
      return;
    }
    clearPendingAutoRetry();
    setTerminalError(message);
    setIsBuffering(false);
  }, [setTerminalError, streamSession, clearPendingAutoRetry]);

  const applyPendingSeek = useCallback((video: HTMLVideoElement) => {
    const pending = pendingSeekRef.current;
    if (pending === null || resumeSeekAppliedRef.current) return;
    if (!Number.isFinite(pending) || pending <= 0) {
      pendingSeekRef.current = null;
      resumeSeekAppliedRef.current = true;
      return;
    }
    if (video.readyState < 1) return;
    const maxTime = Number.isFinite(video.duration) && video.duration > 0
      ? Math.max(0, video.duration - 2)
      : pending;
    const target = Math.min(pending, maxTime);
    try {
      video.currentTime = target;
      if (Math.abs(video.currentTime - target) < 2 || video.seeking) {
        pendingSeekRef.current = null;
        resumeSeekAppliedRef.current = true;
      }
    } catch {}
  }, []);

  // Stream type detection (logica pura in `playerEngine.ts`).
  const isLive = useMemo(() => isLiveStream(stream), [stream]);

  const isMovieOrSeries = !isLive;

  // Cleanup helper
  const destroyEngines = useCallback(() => {
    if (mpegtsRef.current) {
      try {
        mpegtsRef.current.pause();
        mpegtsRef.current.unload();
        mpegtsRef.current.detachMediaElement();
        mpegtsRef.current.destroy();
      } catch {}
      mpegtsRef.current = null;
    }
    if (hlsRef.current) {
      try {
        hlsRef.current.destroy();
      } catch {}
      hlsRef.current = null;
    }
    if (webVideoRef.current) {
      try {
        const v = webVideoRef.current;
        v.pause();
        v.removeAttribute('src');
        v.load();
      } catch {}
    }
  }, []);

  // Save watch progress to storage
  const saveProgress = useCallback(async () => {
    if (!isMovieOrSeries || !account?.id || !stream) return;
    const cur = webVideoRef.current?.currentTime || currentTime;
    const dur = webVideoRef.current?.duration || duration;
    if (cur > 10 && dur > 0) {
      const pct = Math.min(100, Math.floor((cur / dur) * 100));
      if (pct >= 96) {
        await StorageService.removeHistoryItem(account.id, String(stream.streamId));
      } else {
        await StorageService.saveWatchProgress(account.id, {
          id: String(stream.streamId),
          accountId: account.id,
          type: stream.type === 'series' ? 'series' : 'vod',
          title: stream.title || '',
          subTitle: stream.subTitle,
          seriesName: stream.seriesName,
          seasonNum: stream.seasonNum,
          episodeNum: stream.episodeNum,
          poster: stream.poster,
          currentTime: Math.floor(cur),
          duration: Math.floor(dur),
          percent: pct,
          rawItem: stream.rawItem
        });
      }
      await onWatchProgressUpdated?.();
    }
  }, [isMovieOrSeries, account, stream, currentTime, duration, onWatchProgressUpdated]);

  // Safe Play that handles browser autoplay policies smoothly
  const triggerPlay = useCallback(async (vid?: HTMLVideoElement) => {
    const v = vid || webVideoRef.current;
    if (!v) return;
    try {
      await v.play();
      setIsPlaying(true);
      setShowMutedBanner(false);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      if (err?.name === 'NotAllowedError') {
        // Autoplay policy: start muted and display subtle pill banner
        try {
          v.muted = true;
          setIsMuted(true);
          await v.play();
          setIsPlaying(true);
          setShowMutedBanner(true);
        } catch {}
      }
    }
  }, []);

  // Lettura del bordo live (Fase 3, Blocco 6): prima posizione valida
  // tra liveSyncPosition HLS.js, fine seekable e fine buffered (vedi
  // `liveEdge.ts`). La lettura è un accesso DOM puro, senza setState.
  const readLiveEdgeParts = useCallback((video: HTMLVideoElement): LiveEdgeInput => {
    const hls = hlsRef.current;
    const liveSync = hls && Number.isFinite(hls.liveSyncPosition) ? hls.liveSyncPosition : null;
    let seekableEnd: number | null = null;
    try {
      if (video.seekable && video.seekable.length > 0) {
        const end = video.seekable.end(video.seekable.length - 1);
        if (Number.isFinite(end)) seekableEnd = end;
      }
    } catch {}
    let bufferedEnd: number | null = null;
    try {
      if (video.buffered && video.buffered.length > 0) {
        const end = video.buffered.end(video.buffered.length - 1);
        if (Number.isFinite(end)) bufferedEnd = end;
      }
    } catch {}
    return { currentTime: video.currentTime, hlsLiveSyncPosition: liveSync, seekableEnd, bufferedEnd };
  }, []);

  // Aggiorna il ritardo dalla diretta (solo live): lo stato cambia
  // solo quando il valore arrotondato cambia, per non ri-renderizzare
  // a ogni timeupdate. Chiamato da timeupdate/progress e dal tick del
  // watchdog (ogni 5 s): quest'ultimo copre il caso in pausa, quando
  // timeupdate non scatta ma il buffer continua a riempirsi.
  const updateLiveBehind = useCallback((video: HTMLVideoElement) => {
    if (!isLive) return;
    const behind = computeLiveBehindSeconds(readLiveEdgeParts(video));
    const rounded = behind === null ? null : Math.round(behind);
    if (rounded !== liveBehindRoundedRef.current) {
      liveBehindRoundedRef.current = rounded;
      setLiveBehindSeconds(behind);
    }
  }, [isLive, readLiveEdgeParts]);

  // Torna alla diretta (Fase 3, Blocco 6): salta al bordo live meno
  // 1 s di margine e riprende la riproduzione se era in pausa (tornare
  // alla diretta significa guardare il live, non restare fermi dietro).
  // Non usa `seekTo`: per i live `duration` è 0/NaN e `seekTo` non fa
  // niente. Se il bordo non è misurabile, non fa niente.
  const seekToLiveEdge = useCallback(() => {
    const video = webVideoRef.current;
    if (!video || !isLive) return;
    const edge = resolveLiveEdge(readLiveEdgeParts(video));
    if (edge === null) return;
    const target = liveEdgeSeekTarget(edge);
    try { video.currentTime = target; } catch {}
    setCurrentTime(target);
    liveBehindRoundedRef.current = 0;
    setLiveBehindSeconds(0);
    void triggerPlay(video);
  }, [isLive, readLiveEdgeParts, triggerPlay]);

  // Stream Loader
  const loadStream = useCallback((targetUrl: string) => {
    destroyEngines();
    // Ogni caricamento è una nuova generazione: un retry automatico
    // programmato prima di questo caricamento non deve più partire.
    loadGenerationRef.current += 1;
    // Token della sessione di questo caricamento: le fetch asincrone
    // (es. media_info qui sotto) appartengono a questa sessione e vanno
    // ignorate se nel frattempo l'utente ha cambiato canale o chiuso.
    const sessionToken = streamSession.token;
    const video = webVideoRef.current;
    if (!video || !targetUrl) return;

    currentStreamUrlRef.current = targetUrl;
    setIsBuffering(true);
    setFirstFrameRendered(false);
    setErrorMsg(null);
    setIsPlaying(true);
    // Nuovo caricamento: il ritardo dalla diretta riparte da zero.
    liveBehindRoundedRef.current = null;
    setLiveBehindSeconds(null);

    const cleanUrl = targetUrl.toLowerCase();
    let path = cleanUrl;
    try { path = new URL(targetUrl, typeof window !== 'undefined' ? window.location.href : 'http://localhost').pathname.toLowerCase(); } catch {}
    // Scelta del motore (logica pura in `playerEngine.ts`): la
    // decisione dipende solo da URL/estensione e dal supporto delle
    // librerie; l'istanziazione resta qui sotto, ramo per ramo.
    const engine = resolvePlayerEngine(targetUrl, stream?.extension, {
      hlsSupported: Boolean(HlsClass && HlsClass.isSupported()),
      mpegtsSupported: Boolean(mpegts && mpegts.isSupported()),
    });

    // 1. HLS Engine (Hls.js)
    if (engine === 'hls') {
      setDiagnostics(prev => ({ ...prev, engine: 'HLS.js' }));
      const hls = new HlsClass({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 30,
        maxBufferLength: 60,
        maxMaxBufferLength: 120,
        maxBufferHole: 1.0,
        nudgeOffset: 0.1,
        nudgeMaxRetry: 10,
        fragLoadingTimeOut: 30000,
        fragLoadingMaxRetry: 6,
        manifestLoadingTimeOut: 20000,
        manifestLoadingMaxRetry: 4,
        autoStartLoad: true
      });
      hlsRef.current = hls;

      hls.loadSource(targetUrl);
      hls.attachMedia(video);

      hls.on(HlsClass.Events.MANIFEST_PARSED, () => {
        setIsBuffering(false);
        triggerPlay(video);

        // Quality levels (mappatura pura in `playerEngine.ts`).
        if (hls.levels && hls.levels.length > 1) {
          setQualityLevels(mapHlsQualityLevels(hls.levels));
        }

        // Audio tracks (mappatura pura in `playerEngine.ts`).
        if (hls.audioTracks && hls.audioTracks.length > 0) {
          setAudioTracks(mapHlsAudioTracks(hls.audioTracks, hls.audioTrack ?? 0));
          setActiveAudioTrack(hls.audioTrack ?? 0);
        } else if (targetUrl.includes('/api/hls/')) {
          let rawMediaUrl = '';
          try {
            rawMediaUrl = new URL(targetUrl, window.location.href).searchParams.get('url') || '';
          } catch {}
          if (rawMediaUrl) {
            fetch(backendUrl(`/api/media_info?url=${encodeURIComponent(rawMediaUrl)}`), { cache: 'no-store' })
              .then(res => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json(); })
              .then(info => {
                if (hlsRef.current !== hls || currentStreamUrlRef.current !== targetUrl) return;
                const selectedAudio = Number(new URL(targetUrl, window.location.href).searchParams.get('audio_track') || 0);
                if (info?.audio_tracks?.length > 0) {
                  // Stessa mappatura del ramo mpegts (servizio
                  // `audioTracks.ts`, già testato nel Blocco 5).
                  setAudioTracks(mapMediaInfoAudioTracks(info.audio_tracks, selectedAudio));
                  setActiveAudioTrack(selectedAudio);
                }
                // I sottotitoli NON vengono presi da qui: `info.subtitle_tracks`
                // contiene gli indici di stream della sorgente (es. 2, 3), non
                // gli indici delle rendition HLS. Se sovrascrivessero la lista
                // impostata qui sotto da `hls.subtitleTracks`, la selezione
                // non troverebbe nessuna rendition e diventerebbe un fantasma
                // in UI (traccia segnata attiva, sottotitoli mai visibili).
                // La lista mostrata è sempre quella delle rendition HLS
                // (vedi `resolveSubtitleTrackList`); senza rendition non si
                // offre niente, anche se media_info ha trovato tracce.
              })
              .catch(() => {});
          }
        }

        // Sottotitoli: fonte autorevole = rendition HLS del master.
        // `resolveSubtitleTrackList` mappa le rendition (id = indice
        // rendition) e ignora le tracce sorgente da /api/media_info, che
        // non sono riproducibili senza rendition.
        setSubtitleTracks(resolveSubtitleTrackList(hls.subtitleTracks, null, hls.subtitleTrack ?? -1));
        setActiveSubtitleTrack(hls.subtitleTrack ?? -1);
      });

      // Le rendition possono arrivare o aggiornarsi anche dopo
      // MANIFEST_PARSED: la lista in UI resta sempre quella HLS, con lo
      // stato attivo reale (niente sovrascritture da media_info).
      hls.on(HlsClass.Events.SUBTITLE_TRACKS_UPDATED, () => {
        if (hlsRef.current !== hls) return;
        if (!hls.subtitleTracks || hls.subtitleTracks.length === 0) return;
        setSubtitleTracks(resolveSubtitleTrackList(hls.subtitleTracks, null, hls.subtitleTrack ?? -1));
        setActiveSubtitleTrack(hls.subtitleTrack ?? -1);
      });

      hls.on(HlsClass.Events.ERROR, (_event: any, data: any) => {
        if (!data?.fatal || hlsRef.current !== hls) return;

        addDiagnosticError(`HLS ${String(data.type || 'errore')}: ${String(data.details || 'dettaglio non disponibile')}`);

        // Decisione del recupero (logica pura in `playerFallback.ts`):
        // qui restano solo gli effetti (reload, recovery, destroy,
        // fallback programmato, errore terminale).
        const action = classifyHlsError({
          type: String(data.type || ''),
          details: String(data.details || ''),
          isLive,
          path,
          targetUrl,
          isSwitching: isSwitchingRef.current,
          manifestReloadAttempted: manifestReloadAttemptedRef.current,
          hlsFallbackAttempted: hlsFallbackAttemptedRef.current,
          mediaRecoveryAttempted: mediaRecoveryAttemptedRef.current,
        });
        switch (action.kind) {
          case 'manifest-reload':
            // Errore di rete sul manifest: si ricarica con `loadSource()`
            // (`startLoad()` da solo non lo ricarica: il loader non è in
            // STOPPED e il player resterebbe fermo sullo spinner per
            // sempre, senza mai arrivare all'errore terminale).
            manifestReloadAttemptedRef.current = true;
            hls.loadSource(targetUrl);
            break;
          case 'start-load':
            hlsFallbackAttemptedRef.current = true;
            hls.startLoad();
            break;
          case 'media-recovery':
            mediaRecoveryAttemptedRef.current = true;
            hls.recoverMediaError();
            break;
          case 'live-ts-fallback':
          case 'h264-fallback':
            isSwitchingRef.current = true;
            streamSession.schedule(() => {
              isSwitchingRef.current = false;
              recordFallback();
              loadStreamRef.current?.(action.url);
            }, 200);
            break;
          case 'terminal':
            handleTerminalError(action.message);
            if (action.destroyHls) {
              hls.destroy();
              if (hlsRef.current === hls) hlsRef.current = null;
            }
            break;
        }
      });
      return;
    }

    // 2. MPEG-TS Engine (mpegts.js) for TS live streams
    if (engine === 'mpegts') {
      setDiagnostics(prev => ({ ...prev, engine: 'MPEG-TS' }));
      try {
        const player = mpegts.createPlayer({
          type: 'mse',
          isLive: true,
          url: targetUrl
        }, {
          enableWorker: true,
          lazyLoad: false,
          // Restore the previously stable Live startup buffer.
          stashInitialSize: 512 * 1024,
          autoCleanupSourceBuffer: true,
          autoCleanupMaxBackwardDuration: 60,
          autoCleanupMinBackwardDuration: 30,
          liveBufferLatencyChasing: false
        });
        mpegtsRef.current = player;
        player.attachMediaElement(video);
        player.load();

        // Tracce audio live TS (Fase 3, Blocco 5): mpegts.js non espone
        // le tracce audio del flusso, ma `/api/media_info` le elenca
        // (id = stream_index). La lista serve alla modale e al cambio
        // traccia via pipeline HLS (vedi `handleSelectAudioTrack`): la
        // fetch è parallela alla riproduzione e non la blocca; se
        // fallisce, il pulsante tracce resta nascosto come prima. La
        // sorgente probata è quella grezza (non il proxy né il
        // live_transcode, che mappa sempre solo 0:a:0): anche dopo il
        // fallback transcode la lista resta quella della sorgente, ed è
        // quella giusta perché il cambio traccia ricarica dalla sorgente.
        const rawSourceForInfo = extractRawLiveSourceUrl(targetUrl);
        if (rawSourceForInfo) {
          fetch(backendUrl(`/api/media_info?url=${encodeURIComponent(rawSourceForInfo)}`), { cache: 'no-store' })
            .then(res => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json(); })
            .then(info => {
              if (mpegtsRef.current !== player || currentStreamUrlRef.current !== targetUrl) return;
              if (!streamSession.isCurrent(sessionToken)) return;
              const tracks = mapMediaInfoAudioTracks(info?.audio_tracks, 0);
              if (tracks.length > 0) {
                setAudioTracks(tracks);
                setActiveAudioTrack(0);
              }
            })
            .catch(() => {});
        }

        player.on(mpegts.Events.MEDIA_INFO, (info: any) => {
          const audioCodec = String(
            info?.audioCodec || info?.audio_codec || info?.audioCodecName || ''
          );
          // Codec audio che il browser non decodifica (logica pura in
          // `playerFallback.ts`): passa alla transcodifica AAC.
          const needsAacTranscode = needsAudioTranscode(audioCodec);

          if (
            isLive &&
            needsAacTranscode &&
            !cleanUrl.includes('/api/live_transcode') &&
            !liveFallbackAttemptedRef.current
          ) {
            liveFallbackAttemptedRef.current = true;
            liveTranscodeFallbackAttemptedRef.current = true;
            console.info(`[Live] Audio ${audioCodec} rilevato: attivo remux audio AAC tramite FFmpeg.`);
            const transcodedUrl = XtreamAPI.getLiveTranscodeUrl(targetUrl);
            streamSession.schedule(() => {
              recordFallback();
              loadStreamRef.current?.(transcodedUrl);
            }, 0);
            return;
          }

          setIsBuffering(false);
          setFirstFrameRendered(true);
        });

        const p = player.play();
        if (p && typeof p.then === 'function') {
          p.catch(() => triggerPlay(video));
        }

        player.on(mpegts.Events.ERROR, (errType: any, errDetail: any, errInfo: any) => {
          console.warn('mpegts error:', errType, errDetail);
          if (mpegtsRef.current !== player) return;

          addDiagnosticError(`MPEG-TS ${String(errType || 'errore')}: ${String(errDetail || 'dettaglio non disponibile')}`);
          // Codec rifiutato dal browser (es. HEVC o AC3: "Can't play type" /
          // MediaMSEError) oppure flusso illeggibile: prima di arrendersi,
          // passa alla transcodifica server, che converte video non-H.264 in
          // H.264 e audio non-AAC in AAC. Il ripiego scatta una sola volta
          // per canale; se fallisce anche quello, l'errore è definitivo.
          // Decisione del recupero (logica pura in `playerFallback.ts`).
          const action = classifyMpegtsError({
            isLive,
            cleanUrl,
            targetUrl,
            liveTranscodeFallbackAttempted: liveTranscodeFallbackAttemptedRef.current,
            liveFormatFallbackAttempted: liveFormatFallbackAttemptedRef.current,
          });
          if (action.kind === 'transcode-fallback') {
            liveTranscodeFallbackAttemptedRef.current = true;
            const transcodedUrl = XtreamAPI.getLiveTranscodeUrl(targetUrl);
            console.info('[Live] MPEG-TS non riproducibile dal browser, passo alla transcodifica server.');
            isSwitchingRef.current = true;
            streamSession.schedule(() => {
              isSwitchingRef.current = false;
              recordFallback();
              loadStreamRef.current?.(transcodedUrl);
            }, 250);
            return;
          }
          if (action.kind === 'format-fallback') {
            liveFormatFallbackAttemptedRef.current = true;
            isSwitchingRef.current = true;
            streamSession.schedule(() => {
              isSwitchingRef.current = false;
              recordFallback();
              loadStreamRef.current?.(action.url);
            }, 250);
            return;
          }
          handleTerminalError(action.message);
        });
        return;
      } catch (e) {
        console.warn('mpegts failed, trying live transcode fallback:', e);
        // Il lettore MPEG-TS non si è avviato (codec rifiutato dal browser):
        // per i live passa subito alla transcodifica server, che converte
        // in H.264/AAC. Per gli altri casi resta il percorso HTML5 diretto.
        if (isLive && !liveTranscodeFallbackAttemptedRef.current && !cleanUrl.includes('/api/live_transcode')) {
          liveTranscodeFallbackAttemptedRef.current = true;
          const transcodedUrl = XtreamAPI.getLiveTranscodeUrl(targetUrl);
          isSwitchingRef.current = true;
          streamSession.schedule(() => {
            isSwitchingRef.current = false;
            recordFallback();
            loadStreamRef.current?.(transcodedUrl);
          }, 250);
          return;
        }
      }
    }

    // 3. Direct HTML5 Video (Native MP4, Apple Safari HLS)
    setDiagnostics(prev => ({ ...prev, engine: 'HTML5' }));
    video.src = targetUrl;
    video.load();
    triggerPlay(video);
  }, [addDiagnosticError, destroyEngines, recordFallback, setTerminalError, handleTerminalError, stream, triggerPlay, isLive, streamSession]);

  loadStreamRef.current = loadStream;

  // Recupero leggero da stallo (Fase 3, Blocco 4): riavvia il caricamento
  // dei frammenti senza distruggere il motore né ricaricare lo stream.
  // Per HLS.js `stopLoad()` abortisce la richiesta di frammento in corso
  // (bloccata) e `startLoad()` la riemette; per mpegts `unload()` +
  // `load()` + `play()` ripartono dal live edge; per HTML5 `load()` +
  // play ricaricano l'elemento video. Non tocca `currentTime`: per un
  // VOD la ripresa è dal punto di stallo, per un live dal live edge.
  const attemptSoftRecovery = useCallback(() => {
    if (hlsRef.current) {
      try { hlsRef.current.stopLoad(); } catch {}
      try { hlsRef.current.startLoad(); } catch {}
      return;
    }
    if (mpegtsRef.current) {
      try {
        mpegtsRef.current.unload();
        mpegtsRef.current.load();
        const p = mpegtsRef.current.play();
        if (p && typeof p.then === 'function') {
          p.catch(() => triggerPlay(webVideoRef.current ?? undefined));
        }
      } catch {}
      return;
    }
    const video = webVideoRef.current;
    if (video) {
      try { video.load(); } catch {}
      void triggerPlay(video);
    }
  }, [triggerPlay]);

  // Recupero pesante da stallo (Fase 3, Blocco 4): passa al fallback
  // esistente, con la stessa logica dei gestori di errore — transcode
  // per i live, `h264=1` per VOD/serie via HLS, pipeline HLS per i
  // VOD diretti; come ultima spiaggia ricarica lo stesso URL (motore
  // ricreato da zero). Imposta i flag di fallback già tentato, così la
  // catena non ripete lo stesso passaggio; il passaggio per la guardia
  // di sessione invalida il recupero se nel frattempo l'utente ha
  // cambiato canale o chiuso il player. Per VOD/serie preserva la
  // posizione: senza di essa il reload ripartirebbe da 0 dopo uno
  // stallo a metà film (per i live non serve: si riparte dal live edge).
  const attemptFallbackRecovery = useCallback(() => {
    const activeUrl = currentStreamUrlRef.current || stream?.streamUrl || '';
    if (!activeUrl || isSwitchingRef.current) return;
    if (!isLive) {
      const video = webVideoRef.current;
      if (video && Number.isFinite(video.currentTime) && video.currentTime > 2) {
        pendingSeekRef.current = video.currentTime;
        resumeSeekAppliedRef.current = false;
      }
    }
    const reloadWithFallback = (fallbackUrl: string) => {
      isSwitchingRef.current = true;
      streamSession.schedule(() => {
        isSwitchingRef.current = false;
        recordFallback();
        loadStreamRef.current?.(fallbackUrl);
      }, 0);
    };
    // Decisione del fallback (logica pura in `playerFallback.ts`): qui
    // restano solo la costruzione degli URL che richiedono `XtreamAPI`
    // e l'impostazione dei flag di fallback già tentato.
    const action = decideFallbackRecovery({
      isLive,
      activeUrl,
      liveTranscodeFallbackAttempted: liveTranscodeFallbackAttemptedRef.current,
      h264FallbackAttempted: h264FallbackAttemptedRef.current,
    });
    if (action.kind === 'transcode') {
      liveTranscodeFallbackAttemptedRef.current = true;
      reloadWithFallback(XtreamAPI.getLiveTranscodeUrl(activeUrl));
      return;
    }
    if (action.kind === 'h264') {
      h264FallbackAttemptedRef.current = true;
      reloadWithFallback(action.url);
      return;
    }
    if (action.kind === 'hls-pipeline') {
      reloadWithFallback(XtreamAPI.getHlsUrl(activeUrl, stream?.rawItem, true));
      return;
    }
    reloadWithFallback(action.url);
  }, [isLive, stream, recordFallback, streamSession]);

  // Main lifecycle when stream changes
  useEffect(() => {
    if (visible && stream) {
      // Nuova sessione di caricamento: invalida i fallback programmati dal
      // canale precedente (e li cancella) prima di caricare il nuovo.
      streamSession.bump();
      const sessionStartedAt = Date.now();
      diagnosticsSessionStartedAtRef.current = sessionStartedAt;
      firstPlaybackAtRef.current = null;
      bufferingStartedAtRef.current = null;
      playbackQualityRef.current = createInitialPlaybackQualityStats();
      setDiagnostics({
        ...createInitialDiagnostics(),
        sessionStartedAt,
      });

      activeStreamIdRef.current = String(stream.streamId);
      isSwitchingRef.current = false;
      hlsFallbackAttemptedRef.current = false;
      manifestReloadAttemptedRef.current = false;
      h264FallbackAttemptedRef.current = false;
      liveFallbackAttemptedRef.current = false;
      liveFormatFallbackAttemptedRef.current = false;
      liveTranscodeFallbackAttemptedRef.current = false;
      mediaRecoveryAttemptedRef.current = false;
      // Nuova sessione di caricamento: watchdog e retry automatico
      // ripartono da zero (un eventuale retry programmato dal canale
      // precedente viene annullato).
      watchdogStateRef.current = createWatchdogState();
      autoRetryAttemptedRef.current = false;
      clearPendingAutoRetry();
      pendingSeekRef.current = Number.isFinite(stream.initialSeekTime) && (stream.initialSeekTime || 0) > 0
        ? Number(stream.initialSeekTime)
        : null;
      resumeSeekAppliedRef.current = pendingSeekRef.current === null;
      lastSaveTimeRef.current = 0;
      setAudioTracks([]);
      setSubtitleTracks([]);
      setQualityLevels([]);
      setActiveAudioTrack(0);
      setActiveSubtitleTrack(-1);
      setActiveQualityLevel(-1);
      setCurrentTime(0);
      setDuration(0);
      setBufferPercent(0);
      setErrorMsg(null);
      setResumePrompt(null);

      // Check VOD history for resume
      if (
        isMovieOrSeries &&
        account?.id &&
        stream.initialSeekTime === undefined
      ) {
        const requestedStreamId = String(stream.streamId);
        StorageService.getHistory(account.id).then(hist => {
          if (!visible || activeStreamIdRef.current !== requestedStreamId) return;
          const match = hist.find(h => String(h.id) === requestedStreamId);
          if (match && match.currentTime > 15 && match.currentTime < match.duration - 30) {
            setResumePrompt({ visible: true, time: match.currentTime });
          }
        }).catch(() => {});
      }

      if (Platform.OS === 'web') {
        loadStream(stream.streamUrl);
      }
    } else {
      destroyEngines();
    }

    return () => {
      // Cambio canale o chiusura/unmount: invalida la sessione in corso e
      // cancella i fallback in sospeso, così non possono ricaricare il
      // vecchio canale dopo che il nuovo è partito. Annulla anche un
      // eventuale retry automatico in sospeso.
      clearPendingAutoRetry();
      streamSession.bump();
      destroyEngines();
    };
  }, [visible, stream, isMovieOrSeries, account, loadStream, destroyEngines, streamSession, clearPendingAutoRetry]);

  // Tracce audio native (Fase 3, Blocco 5): su Safari (HLS nativo,
  // percorso HTML5) le tracce arrivano da `video.audioTracks`, non da
  // HLS.js né da media_info. La lettura avviene solo quando NESSUN
  // motore è attivo: con HLS.js o mpegts le tracce arrivano dai
  // rispettivi motori. Se `audioTracks` non esiste (es. Chromium) non
  // si offre niente (niente tracce finte in UI). Definita qui, prima
  // dell'effect degli eventi video che la usa.
  const refreshNativeAudioTracks = useCallback(() => {
    const video = webVideoRef.current as (HTMLVideoElement & { audioTracks?: ArrayLike<NativeAudioTrackLike> }) | null;
    if (!video) return;
    if (hlsRef.current || mpegtsRef.current) return;
    const native = video.audioTracks;
    if (!native || native.length === 0) return;
    const mapped = mapNativeAudioTracks(native);
    if (mapped.length === 0) return;
    setAudioTracks(mapped);
    const activeIdx = mapped.findIndex(t => t.active);
    setActiveAudioTrack(activeIdx >= 0 ? activeIdx : 0);
  }, []);

  // Apertura modale tracce: rilegge le tracce native prima di aprire,
  // perché su Safari possono comparire dopo `loadedmetadata`.
  const openTrackModal = useCallback(() => {
    refreshNativeAudioTracks();
    setTrackModalVisible(true);
  }, [refreshNativeAudioTracks]);

  // Video Element Events Attachment
  useEffect(() => {
    const video = webVideoRef.current;
    if (!video || Platform.OS !== 'web') return;

    const onPlay = () => setIsPlaying(true);
    const onPause = () => {
      setIsPlaying(false);
      setDiagnostics(prev => ({ ...prev, status: 'In pausa' }));
    };
    const onWaiting = () => {
      setIsBuffering(true);
      const now = Date.now();
      const ws = watchdogStateRef.current;
      if (ws) watchdogOnWaiting(ws, now);

      if (bufferingStartedAtRef.current === null) {
        bufferingStartedAtRef.current = now;
        setDiagnostics(prev => ({
          ...prev,
          status: 'Buffering',
          bufferingEvents: prev.bufferingEvents + 1,
        }));
      }
    };
    const onPlaying = () => {
      const now = Date.now();
      const ws = watchdogStateRef.current;
      if (ws) watchdogOnPlaying(ws, now, video.currentTime);
      const bufferingStartedAt = bufferingStartedAtRef.current;
      bufferingStartedAtRef.current = null;

      if (firstPlaybackAtRef.current === null) {
        firstPlaybackAtRef.current = now;
      }

      setDiagnostics(prev => ({
        ...prev,
        status: 'In riproduzione',
        startupTimeMs: prev.startupTimeMs === null && diagnosticsSessionStartedAtRef.current !== null
          ? now - diagnosticsSessionStartedAtRef.current
          : prev.startupTimeMs,
        bufferingTimeMs: prev.bufferingTimeMs + (
          bufferingStartedAt !== null ? now - bufferingStartedAt : 0
        ),
      }));

      setIsBuffering(false);
      setFirstFrameRendered(true);
      setIsPlaying(true);
    };
    const onCanPlay = () => {
      setIsBuffering(false);
      applyPendingSeek(video);
      // Su Safari le tracce audio native possono comparire dopo
      // `loadedmetadata`: rileggile anche qui (Fase 3, Blocco 5).
      refreshNativeAudioTracks();
    };
    const onLoadedMetadata = () => {
      applyPendingSeek(video);
      refreshNativeAudioTracks();
    };
    const onLoadedData = () => {
      if (video.readyState >= 2) setFirstFrameRendered(true);
      applyPendingSeek(video);
    };
    const onTimeUpdate = () => {
      if (video.currentTime > 0) setFirstFrameRendered(true);
      setCurrentTime(video.currentTime);
      const ws = watchdogStateRef.current;
      if (ws) watchdogOnProgress(ws, Date.now(), video.currentTime);
      // Ritardo dalla diretta (solo live, Fase 3 Blocco 6).
      if (isLive) updateLiveBehind(video);
      // Auto-save history every 5 seconds for VOD
      if (isMovieOrSeries && account?.id && video.currentTime > 10) {
        const now = Date.now();
        if (now - lastSaveTimeRef.current >= 5000) {
          lastSaveTimeRef.current = now;
          void saveProgress();
        }
      }
    };
    const onDurationChange = () => {
      if (video.duration && isFinite(video.duration)) setDuration(video.duration);
      applyPendingSeek(video);
    };
    const onProgress = () => {
      if (video.buffered.length > 0 && video.duration > 0) {
        const end = video.buffered.end(video.buffered.length - 1);
        setBufferPercent(Math.min(100, (end / video.duration) * 100));
      }
      // Ritardo dalla diretta (solo live, Fase 3 Blocco 6): `progress`
      // scatta anche in pausa, quando il buffer continua a riempirsi.
      if (isLive) updateLiveBehind(video);
    };
    const onVolumeChange = () => {
      setVolume(video.volume);
      setIsMuted(video.muted);
    };
    const onError = () => {
      const code = video.error ? video.error.code : 0;
      console.warn('HTML5 Video Error code:', code);
      addDiagnosticError(`HTML5 codice ${code}: ${html5ErrorLabel(code)}`);
      const activeUrl = currentStreamUrlRef.current || stream?.streamUrl || '';
      // Decisione del recupero (logica pura in `playerFallback.ts`):
      // qui restano solo gli effetti (ricarica, flag, log).
      const action = classifyHtml5Error({
        isLive,
        activeUrl,
        isSwitching: isSwitchingRef.current,
        h264FallbackAttempted: h264FallbackAttemptedRef.current,
      });
      if (action.kind === 'live-m3u8-fallback') {
        isSwitchingRef.current = true;
        streamSession.schedule(() => {
          isSwitchingRef.current = false;
          recordFallback();
          loadStream(action.url);
        }, 300);
        return;
      }
      if (action.kind === 'hls-pipeline-fallback') {
        // VOD / Movie / Series Error (Code 3: MEDIA_ERR_DECODE or Code 4:
        // MEDIA_ERR_SRC_NOT_SUPPORTED): se lo stream non passava ancora
        // dalla pipeline HLS del server, passa a quella con forceH264.
        isSwitchingRef.current = true;
        console.log('[PlayerCore] Video error code', code, 'on movie/series. Falling back to server HLS remuxer...');
        const fallbackUrl = XtreamAPI.getHlsUrl(activeUrl, stream?.rawItem, true);
        streamSession.schedule(() => {
          isSwitchingRef.current = false;
          recordFallback();
          loadStream(fallbackUrl);
        }, 200);
        return;
      }
      if (action.kind === 'h264-fallback') {
        // Retry HLS once with forced H.264, preserving existing query parameters.
        h264FallbackAttemptedRef.current = true;
        isSwitchingRef.current = true;
        console.log('[PlayerCore] HLS error code', code, 'on movie/series. Retrying with forced H.264 transcode...');
        streamSession.schedule(() => {
          isSwitchingRef.current = false;
          recordFallback();
          loadStream(action.url);
        }, 200);
        return;
      }
      handleTerminalError(action.message);
    };
    const onEnded = () => {
      setIsPlaying(false);
      setIsBuffering(false);
      onPlaybackEnded?.();
    };

    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('canplay', onCanPlay);
    video.addEventListener('loadedmetadata', onLoadedMetadata);
    video.addEventListener('loadeddata', onLoadedData);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('durationchange', onDurationChange);
    video.addEventListener('progress', onProgress);
    video.addEventListener('volumechange', onVolumeChange);
    video.addEventListener('error', onError);
    video.addEventListener('ended', onEnded);

    // Fullscreen events: standard browsers plus Safari/iOS native video fullscreen.
    const syncFullscreenState = () => {
      const doc = document as any;
      const active = Boolean(
        document.fullscreenElement ||
        doc.webkitFullscreenElement ||
        doc.webkitIsFullScreen ||
        (video as any).webkitDisplayingFullscreen
      );
      setIsFullscreen(active);
      if (!active) video.controls = false;
    };
    const onNativeFullscreenBegin = () => setIsFullscreen(true);
    const onNativeFullscreenEnd = () => {
      video.controls = false;
      setIsFullscreen(false);
    };

    document.addEventListener('fullscreenchange', syncFullscreenState);
    document.addEventListener('webkitfullscreenchange', syncFullscreenState as EventListener);
    video.addEventListener('webkitbeginfullscreen', onNativeFullscreenBegin as EventListener);
    video.addEventListener('webkitendfullscreen', onNativeFullscreenEnd as EventListener);

    // Safari (Fase 3, Blocco 5): le tracce audio native possono
    // arrivare o cambiare dopo `loadedmetadata`: ascolta i cambiamenti
    // della lista, se l'API è disponibile (su Chromium `audioTracks`
    // non esiste e non si fa niente).
    const nativeAudioTrackList = (video as any).audioTracks as { addEventListener?: (type: string, listener: () => void) => void; removeEventListener?: (type: string, listener: () => void) => void } | undefined;
    const onNativeAudioTracksChange = () => refreshNativeAudioTracks();
    if (nativeAudioTrackList && typeof nativeAudioTrackList.addEventListener === 'function') {
      nativeAudioTrackList.addEventListener('change', onNativeAudioTracksChange);
      nativeAudioTrackList.addEventListener('addtrack', onNativeAudioTracksChange);
    }

    // Watchdog stallo (Fase 3, Blocco 4): ogni 5 s controlla se la
    // riproduzione è ferma senza avanzamento e, se serve, tenta il
    // recupero (leggero, poi fallback). Il controllo è solo una lettura
    // di `currentTime` e stato: a riproduzione fluida non costa niente.
    // L'intervallo vive finché il player è montato su questo stream e
    // viene fermato dal cleanup qui sotto (cambio canale / chiusura /
    // unmount). Lo stato si legge dal ref a ogni tick, così un reset
    // da `retry()` o dal lifecycle non lascia un intervallo stantio.
    const watchdogInterval = setInterval(() => {
      const videoEl = webVideoRef.current;
      const ws = watchdogStateRef.current;
      if (!videoEl || !ws) return;
      const action = evaluateWatchdog(ws, {
        now: Date.now(),
        // `paused` vale come pausa volontaria solo se la riproduzione è
        // già partita almeno una volta: prima del primo `playing`
        // (es. manifest fallito o appeso) `paused` è lo stato iniziale,
        // non una scelta dell'utente — e un avvio che non parte mai è
        // uno stallo, non una pausa.
        paused: videoEl.paused && firstPlaybackAtRef.current !== null,
        seeking: videoEl.seeking,
        ended: videoEl.ended,
        switching: isSwitchingRef.current,
        currentTime: videoEl.currentTime,
      });
      // Sincronizza il contatore stalli in diagnostica (solo se cambiato,
      // per non ri-renderizzare a ogni tick).
      setDiagnostics(prev => (prev.stallsDetected === ws.stallsDetected ? prev : { ...prev, stallsDetected: ws.stallsDetected }));
      // Ritardo dalla diretta (solo live, Fase 3 Blocco 6): il tick
      // ogni 5 s copre il caso in pausa, quando `timeupdate` non scatta
      // ma il buffer continua a riempirsi e il ritardo cresce.
      if (isLive) updateLiveBehind(videoEl);
      if (action === 'soft-recovery') {
        watchdogOnRecovery(ws, Date.now());
        console.info('[PlayerCore] Watchdog: stallo rilevato, tentativo di recupero leggero.');
        attemptSoftRecovery();
      } else if (action === 'fallback-recovery') {
        watchdogOnRecovery(ws, Date.now());
        console.info('[PlayerCore] Watchdog: stallo persistente, passo al fallback.');
        attemptFallbackRecovery();
      }
    }, STALL_CHECK_INTERVAL_MS);

    return () => {
      clearInterval(watchdogInterval);
      if (nativeAudioTrackList && typeof nativeAudioTrackList.removeEventListener === 'function') {
        nativeAudioTrackList.removeEventListener('change', onNativeAudioTracksChange);
        nativeAudioTrackList.removeEventListener('addtrack', onNativeAudioTracksChange);
      }
      document.removeEventListener('fullscreenchange', syncFullscreenState);
      document.removeEventListener('webkitfullscreenchange', syncFullscreenState as EventListener);
      video.removeEventListener('webkitbeginfullscreen', onNativeFullscreenBegin as EventListener);
      video.removeEventListener('webkitendfullscreen', onNativeFullscreenEnd as EventListener);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('canplay', onCanPlay);
      video.removeEventListener('loadedmetadata', onLoadedMetadata);
      video.removeEventListener('loadeddata', onLoadedData);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('durationchange', onDurationChange);
      video.removeEventListener('progress', onProgress);
      video.removeEventListener('volumechange', onVolumeChange);
      video.removeEventListener('error', onError);
      video.removeEventListener('ended', onEnded);
    };
  }, [stream, isMovieOrSeries, account, isLive, loadStream, saveProgress, applyPendingSeek, addDiagnosticError, recordFallback, setTerminalError, onPlaybackEnded, streamSession, attemptSoftRecovery, attemptFallbackRecovery, refreshNativeAudioTracks, updateLiveBehind]);

  // Campionamento qualità video (Fase 3, Blocco 8): ogni 10 s, solo
  // durante la riproduzione, legge `getVideoPlaybackQuality()` e
  // aggrega i contatori in un ref — niente setState, niente ri-render
  // del player. Se l'API non esiste (browser vecchi, Safari nativo)
  // non succede niente: i campi restano non supportati.
  // L'intervallo vive in un effect SEPARATO da quello dei listener
  // video: quell'effect dipende da `saveProgress`, che cambia identità
  // a ogni `timeupdate` (dipende da `currentTime`), quindi verrebbe
  // ricreato ~4 volte al secondo e l'intervallo non scatterebbe mai
  // durante la riproduzione normale — proprio quando deve campionare.
  // Qui le dipendenze sono vuote: il callback legge solo ref stabili,
  // quindi l'intervallo parte al mount e si ferma all'unmount; il ref
  // dei campioni si azzera a ogni nuovo caricamento nell'effect di
  // lifecycle. Il campionamento non tocca la riproduzione: una lettura
  // sincrona di due contatori.
  useEffect(() => {
    const qualityInterval = setInterval(() => {
      const videoEl = webVideoRef.current;
      if (!videoEl) return;
      if (videoEl.paused || videoEl.ended) return;
      if (firstPlaybackAtRef.current === null) return;
      const getQuality = (videoEl as any).getVideoPlaybackQuality;
      if (typeof getQuality !== 'function') return;
      let quality: { droppedVideoFrames?: number; totalVideoFrames?: number } | null = null;
      try {
        quality = getQuality.call(videoEl);
      } catch {
        return;
      }
      if (!quality) return;
      playbackQualityRef.current = accumulatePlaybackQualityStats(playbackQualityRef.current, {
        droppedVideoFrames: quality.droppedVideoFrames ?? 0,
        totalVideoFrames: quality.totalVideoFrames ?? 0,
      });
    }, PLAYBACK_QUALITY_SAMPLE_INTERVAL_MS);
    return () => clearInterval(qualityInterval);
  }, []);

  // Controls Handlers
  const togglePlayPause = useCallback(() => {
    const video = webVideoRef.current;
    if (!video) return;
    if (showMutedBanner) {
      video.muted = false;
      setIsMuted(false);
      setShowMutedBanner(false);
    }
    if (video.paused) {
      triggerPlay(video);
    } else {
      video.pause();
      setIsPlaying(false);
    }
  }, [showMutedBanner, triggerPlay]);

  const toggleMute = useCallback(() => {
    const video = webVideoRef.current;
    if (!video) return;
    const next = !video.muted;
    video.muted = next;
    setIsMuted(next);
    setShowMutedBanner(false);
  }, []);

  const changeVolume = useCallback((val: number) => {
    const video = webVideoRef.current;
    const clamped = Math.max(0, Math.min(1, val));
    setVolume(clamped);
    setIsMuted(clamped === 0);
    if (video) {
      video.volume = clamped;
      video.muted = clamped === 0;
    }
    setVolumeFeedback(Math.round(clamped * 100));
    if (volumeTimeoutRef.current) clearTimeout(volumeTimeoutRef.current);
    volumeTimeoutRef.current = setTimeout(() => setVolumeFeedback(null), 1200);
  }, []);

  const seekTo = useCallback((sec: number) => {
    const video = webVideoRef.current;
    if (!video || duration <= 0) return;
    const clamped = Math.max(0, Math.min(duration, sec));
    video.currentTime = clamped;
    setCurrentTime(clamped);
  }, [duration]);

  const seekRelative = useCallback((offset: number) => {
    const video = webVideoRef.current;
    if (!video) return;
    const target = Math.max(0, Math.min(duration > 0 ? duration : 86400, video.currentTime + offset));
    video.currentTime = target;
    setCurrentTime(target);
  }, [duration]);

  const cycleVideoFit = useCallback(() => {
    setVideoFit(prev => {
      let next: VideoFitMode = 'contain';
      let label = 'Originale (Adatta)';
      if (prev === 'contain') {
        next = 'cover';
        label = 'Riempi (Zoom)';
      } else if (prev === 'cover') {
        next = 'fill';
        label = 'Allunga (100%)';
      }
      setFitFeedback(label);
      if (fitTimeoutRef.current) clearTimeout(fitTimeoutRef.current);
      fitTimeoutRef.current = setTimeout(() => setFitFeedback(null), 1500);
      return next;
    });
  }, []);

  const toggleFullscreen = useCallback(() => {
    const video = webVideoRef.current as (HTMLVideoElement & {
      webkitEnterFullscreen?: () => void;
      webkitExitFullscreen?: () => void;
      webkitDisplayingFullscreen?: boolean;
    }) | null;

    const container = document.getElementById('iptv-universal-player') as (HTMLElement & {
      webkitRequestFullscreen?: () => void;
    }) | null;

    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitIsFullScreen?: boolean;
      webkitExitFullscreen?: () => void;
    };

    const isNativeVideoFullscreen = Boolean(video?.webkitDisplayingFullscreen);
    const isDocumentFullscreen = Boolean(
      document.fullscreenElement ||
      doc.webkitFullscreenElement ||
      doc.webkitIsFullScreen
    );

    if (isNativeVideoFullscreen) {
      video?.webkitExitFullscreen?.();
      return;
    }

    if (isDocumentFullscreen) {
      if (document.exitFullscreen) {
        void document.exitFullscreen().catch(() => {});
      } else {
        doc.webkitExitFullscreen?.();
      }
      return;
    }

    if (!container) return;

    const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const isIOS =
      /iPhone|iPad|iPod/i.test(userAgent) ||
      (/Macintosh/i.test(userAgent) &&
        typeof navigator !== 'undefined' &&
        navigator.maxTouchPoints > 1);

    if (isIOS && video?.webkitEnterFullscreen) {
      video.controls = true;
      try {
        video.webkitEnterFullscreen();
        setIsFullscreen(true);
      } catch {
        video.controls = false;
      }
      return;
    }

    if (video) {
      video.controls = false;
    }

    if (typeof container.requestFullscreen === 'function') {
      void container.requestFullscreen()
        .then(() => setIsFullscreen(true))
        .catch(() => {});
    } else if (typeof container.webkitRequestFullscreen === 'function') {
      container.webkitRequestFullscreen();
      setIsFullscreen(true);
    }
  }, []);

  const togglePictureInPicture = useCallback(async () => {
    const video = webVideoRef.current as any;
    if (!video) return;
    try {
      if (document.pictureInPictureElement) {
        await (document as any).exitPictureInPicture();
      } else if (typeof video.requestPictureInPicture === 'function') {
        await video.requestPictureInPicture();
      }
    } catch {}
  }, []);

  const handleSelectAudioTrack = useCallback(async (idx: number) => {
    // Token della sessione corrente: se l'utente cambia canale (o chiude il
    // player) mentre la fetch del master è in corso, la sessione viene
    // invalidata e il ricaricamento qui sotto va saltato, altrimenti
    // caricherebbe la traccia del vecchio canale sopra il nuovo.
    const sessionToken = streamSession.token;
    const hls = hlsRef.current;
    if (hls && Array.isArray(hls.audioTracks) && hls.audioTracks.length > 0) {
      hls.audioTrack = idx;
      setActiveAudioTrack(idx);
      setAudioTracks(prev => prev.map(track => ({ ...track, active: track.id === idx })));
      setTrackModalVisible(false);
      return;
    }

    const currentUrl = currentStreamUrlRef.current || '';
    const isBackendMaster = isBackendHlsMasterUrl(currentUrl);
    const isBackendMediaPlaylist = isBackendHlsMediaPlaylistUrl(currentUrl);
    if (isBackendMaster || isBackendMediaPlaylist) {
      const video = webVideoRef.current;
      pendingSeekRef.current = video && Number.isFinite(video.currentTime) ? video.currentTime : currentTime;
      resumeSeekAppliedRef.current = pendingSeekRef.current <= 0;
      try {
        let mediaPlaylistUrl = currentUrl;
        if (isBackendMaster) {
          // Resolve the generated media playlist. audio_track must be attached
          // to /{sid}/index.m3u8, because the master endpoint only creates the session.
          const masterResponse = await fetch(currentUrl, { cache: 'no-store' });
          if (!masterResponse.ok) throw new Error(`HTTP ${masterResponse.status}`);
          const masterText = await masterResponse.text();
          // Estrazione della media playlist (logica pura in
          // `playerFallback.ts`): null = master senza media playlist.
          const extracted = extractHlsMediaPlaylistUrl(masterText, currentUrl);
          if (!extracted) throw new Error('Playlist HLS media non trovata');
          mediaPlaylistUrl = extracted;
        }
        if (!streamSession.isCurrent(sessionToken)) return;
        const nextUrl = withQueryParam(mediaPlaylistUrl, 'audio_track', String(idx));
        loadStreamRef.current?.(nextUrl);
        setActiveAudioTrack(idx);
        setAudioTracks(prev => prev.map(track => ({ ...track, active: track.id === idx })));
      } catch (error) {
        // Se la sessione è cambiata, l'errore appartiene al vecchio canale:
        // non mostrare un errore terminale sul nuovo.
        if (!streamSession.isCurrent(sessionToken)) return;
        console.warn('[PlayerCore] Impossibile cambiare traccia audio:', error);
        pendingSeekRef.current = null;
        resumeSeekAppliedRef.current = true;
        setTerminalError('Impossibile cambiare la traccia audio. Riprova.');
      }
    } else if (!hlsRef.current && !mpegtsRef.current && webVideoRef.current && (webVideoRef.current as any).audioTracks?.length > 0) {
      // HLS nativo Safari (Fase 3, Blocco 5): il percorso HTML5 non ha
      // motori attivi e il video espone `audioTracks`. Abilitare una
      // traccia disattiva le altre da solo (una sola attiva per lista).
      // Indice fuori intervallo: non segnare niente in UI.
      const video = webVideoRef.current as HTMLVideoElement & { audioTracks: ArrayLike<{ enabled: boolean }> };
      if (idx < 0 || idx >= video.audioTracks.length) {
        setTrackModalVisible(false);
        return;
      }
      for (let i = 0; i < video.audioTracks.length; i++) {
        try { video.audioTracks[i].enabled = i === idx; } catch {}
      }
      setActiveAudioTrack(idx);
      setAudioTracks(prev => prev.map(track => ({ ...track, active: track.id === idx })));
    } else if (mpegtsRef.current) {
      // Live TS via mpegts.js (Fase 3, Blocco 5): il motore non può
      // cambiare traccia audio (mpegts.js non espone tracce e
      // /api/live_transcode mappa sempre solo 0:a:0). Si passa alla
      // pipeline HLS del backend, che serve varianti per `audio_track`:
      // si costruisce il master dalla sorgente grezza, se ne ricava la
      // media playlist e si ricarica con `audio_track=idx` (stessa
      // logica del ramo backend HLS qui sopra). La traccia 0 è già
      // quella in riproduzione su mpegts: selezionarla non ricarica
      // niente. Per i live non si preserva la posizione: la sessione
      // HLS nasce al momento del cambio, quindi il segmento 0 è il
      // live edge; per i VOD (raro .ts diretto) si preserva come nel
      // ramo backend HLS. Da qui in poi il canale resta sulla pipeline
      // HLS finché non viene riaperto: i cambi successivi usano il
      // ramo backend HLS.
      if (idx === 0) {
        setActiveAudioTrack(0);
        setAudioTracks(prev => prev.map(track => ({ ...track, active: track.id === 0 })));
        setTrackModalVisible(false);
        return;
      }
      const rawSource = extractRawLiveSourceUrl(currentUrl || stream?.streamUrl || '');
      if (!rawSource) {
        setTerminalError('Impossibile cambiare la traccia audio. Riprova.');
        setTrackModalVisible(false);
        return;
      }
      const video = webVideoRef.current;
      if (!isLive) {
        pendingSeekRef.current = video && Number.isFinite(video.currentTime) ? video.currentTime : currentTime;
        resumeSeekAppliedRef.current = pendingSeekRef.current <= 0;
      } else {
        pendingSeekRef.current = null;
        resumeSeekAppliedRef.current = true;
      }
      try {
        const masterUrl = XtreamAPI.getHlsUrl(rawSource, stream?.rawItem);
        const masterResponse = await fetch(masterUrl, { cache: 'no-store' });
        if (!masterResponse.ok) throw new Error(`HTTP ${masterResponse.status}`);
        const masterText = await masterResponse.text();
        // Estrazione della media playlist (logica pura in
        // `playerFallback.ts`): null = master senza media playlist.
        const extracted = extractHlsMediaPlaylistUrl(masterText, masterUrl);
        if (!extracted) throw new Error('Playlist HLS media non trovata');
        const mediaPlaylistUrl = extracted;
        if (!streamSession.isCurrent(sessionToken)) return;
        const nextUrl = withQueryParam(mediaPlaylistUrl, 'audio_track', String(idx));
        loadStreamRef.current?.(nextUrl);
        setActiveAudioTrack(idx);
        setAudioTracks(prev => prev.map(track => ({ ...track, active: track.id === idx })));
      } catch (error) {
        // Se la sessione è cambiata, l'errore appartiene al vecchio canale:
        // non mostrare un errore terminale sul nuovo.
        if (!streamSession.isCurrent(sessionToken)) return;
        console.warn('[PlayerCore] Impossibile cambiare traccia audio (live TS):', error);
        pendingSeekRef.current = null;
        resumeSeekAppliedRef.current = true;
        setTerminalError('Impossibile cambiare la traccia audio. Riprova.');
      }
    } else {
      setActiveAudioTrack(idx);
      setAudioTracks(prev => prev.map(track => ({ ...track, active: track.id === idx })));
    }
    setTrackModalVisible(false);
  }, [currentTime, setTerminalError, streamSession, isLive, stream]);

  const handleSelectSubtitleTrack = useCallback((idx: number) => {
    const hls = hlsRef.current;
    if (hls && Array.isArray(hls.subtitleTracks)) {
      // `null` = nessuna rendition corrispondente (es. id sorgente da
      // media_info): non segnare niente in UI e non chiudere la modale.
      // Senza questa guardia la traccia risultava attiva in UI mentre
      // `hls.subtitleTrack` restava invariato e non appariva niente.
      const selected = resolveSubtitleSelection(hls.subtitleTracks, idx);
      if (selected === null) return;
      hls.subtitleTrack = selected;
      setActiveSubtitleTrack(idx);
      setSubtitleTracks(prev => prev.map(t => ({ ...t, active: t.id === idx })));
      setTrackModalVisible(false);
      return;
    }
    if (webVideoRef.current?.textTracks) {
      const tracks = Array.from(webVideoRef.current.textTracks);
      if (idx !== -1 && !tracks[idx]) return;
      tracks.forEach((track, trackIndex) => {
        track.mode = idx !== -1 && trackIndex === idx ? 'showing' : 'disabled';
      });
      setActiveSubtitleTrack(idx);
      setSubtitleTracks(prev => prev.map(t => ({ ...t, active: t.id === idx })));
      setTrackModalVisible(false);
    }
  }, []);

  const handleSelectQualityLevel = useCallback((levelId: number) => {
    setActiveQualityLevel(levelId);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = levelId;
    }
    setQualityModalVisible(false);
  }, []);

  const handleSelectPlaybackSpeed = useCallback((speed: PlaybackSpeed) => {
    setPlaybackSpeed(speed);
    if (webVideoRef.current) {
      webVideoRef.current.playbackRate = speed;
    }
    setSpeedModalVisible(false);
  }, []);

  const dismissMutedBanner = useCallback(() => {
    if (webVideoRef.current) {
      webVideoRef.current.muted = false;
      setIsMuted(false);
    }
    setShowMutedBanner(false);
  }, []);

  const handleClose = useCallback(async () => {
    await saveProgress();
    destroyEngines();
    // Invalida la sessione: nessun fallback in sospeso deve ripartire dopo
    // la chiusura. Annulla anche un eventuale retry automatico in sospeso.
    clearPendingAutoRetry();
    streamSession.bump();
    onClose();
  }, [saveProgress, destroyEngines, onClose, streamSession, clearPendingAutoRetry]);

  // Nuovo tentativo sullo stesso canale (Fase 3, Blocco 4: il retry
  // automatico dopo errore terminale passa da qui). Invalida la sessione
  // precedente così un fallback in sospeso del tentativo fallito non può
  // sovrascrivere il nuovo caricamento. Il retry automatico NON azzera
  // `autoRetryAttemptedRef`: altrimenti il tentativo ritentato otterrebbe
  // un altro retry automatico e il loop non finirebbe mai. Quello manuale
  // sì: è un nuovo tentativo voluto dall'utente, che ha diritto a 1 retry
  // automatico se fallisce di nuovo. In entrambi i casi il watchdog
  // riparte da zero.
  const performRetry = useCallback((isAutoRetry: boolean) => {
    if (stream?.streamUrl) {
      clearPendingAutoRetry();
      streamSession.bump();
      hlsFallbackAttemptedRef.current = false;
      manifestReloadAttemptedRef.current = false;
      h264FallbackAttemptedRef.current = false;
      liveFallbackAttemptedRef.current = false;
      liveFormatFallbackAttemptedRef.current = false;
      liveTranscodeFallbackAttemptedRef.current = false;
      mediaRecoveryAttemptedRef.current = false;
      watchdogStateRef.current = createWatchdogState();
      if (!isAutoRetry) {
        autoRetryAttemptedRef.current = false;
      }
      isSwitchingRef.current = false;
      loadStream(stream.streamUrl);
    }
  }, [stream, loadStream, streamSession, clearPendingAutoRetry]);

  const retry = useCallback(() => {
    performRetry(false);
  }, [performRetry]);

  autoRetryRef.current = () => performRetry(true);

  return {
    webVideoRef,
    isPlaying,
    isBuffering,
    firstFrameRendered,
    currentTime,
    duration,
    bufferPercent,
    diagnostics,
    syncPlaybackQualityDiagnostics,
    volume,
    isMuted,
    videoFit,
    fitFeedback,
    volumeFeedback,
    playbackSpeed,
    isFullscreen,
    isLive,
    isMovieOrSeries,
    audioTracks,
    subtitleTracks,
    qualityLevels,
    activeAudioTrack,
    activeSubtitleTrack,
    activeQualityLevel,
    trackModalVisible,
    setTrackModalVisible,
    openTrackModal,
    qualityModalVisible,
    setQualityModalVisible,
    speedModalVisible,
    setSpeedModalVisible,
    shortcutsModalVisible,
    setShortcutsModalVisible,
    showMutedBanner,
    errorMsg,
    resumePrompt,
    setResumePrompt,
    togglePlayPause,
    toggleMute,
    changeVolume,
    seekTo,
    seekRelative,
    liveBehindSeconds,
    seekToLiveEdge,
    cycleVideoFit,
    toggleFullscreen,
    togglePictureInPicture,
    handleSelectAudioTrack,
    handleSelectSubtitleTrack,
    handleSelectQualityLevel,
    handleSelectPlaybackSpeed,
    dismissMutedBanner,
    handleClose,
    retry
  };
}
