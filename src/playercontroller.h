#pragma once

#include "account.h"
#include "catalogcontroller.h"
#include "historystore.h"
#include "mpvapi.h"
#include "playbacktypes.h"

#include <QElapsedTimer>
#include <QObject>
#include <QString>
#include <QStringList>
#include <QTimer>
#include <QVariantList>
#include <QVariantMap>

#include <algorithm>
#include <optional>

// Player libmpv (Blocco 4a live, 4b film/serie) esposto a QML come
// "Player". Possiede l'handle libmpv (caricato a runtime, vedi
// mpvapi.h) e lo stato di riproduzione; il rendering OpenGL nella
// scena QML lo fa MpvVideoItem, che riceve handle e tabella funzioni
// da qui.
//
// L'URL dello stream è costruito e custodito solo in C++: a QML
// arrivano titolo, stati, tempi e tracce, mai URL o credenziali.
class PlayerController : public QObject {
    Q_OBJECT

    Q_PROPERTY(bool open READ open NOTIFY stateChanged)
    Q_PROPERTY(QString kind READ kind NOTIFY stateChanged) // live|vod|series
    Q_PROPERTY(bool isLive READ isLive NOTIFY stateChanged)
    Q_PROPERTY(QString title READ title NOTIFY stateChanged)
    Q_PROPERTY(QString subtitle READ subtitle NOTIFY stateChanged)
    Q_PROPERTY(bool playing READ playing NOTIFY stateChanged)
    Q_PROPERTY(bool paused READ paused NOTIFY stateChanged)
    Q_PROPERTY(bool buffering READ buffering NOTIFY stateChanged)
    Q_PROPERTY(QString errorMessage READ errorMessage NOTIFY stateChanged)
    Q_PROPERTY(double volume READ volume NOTIFY volumeChanged)
    Q_PROPERTY(bool muted READ muted NOTIFY mutedChanged)
    // Dietro la diretta di oltre 10 s (come la web app): il badge
    // DIRETTA diventa il pulsante "Torna alla diretta". Solo live.
    Q_PROPERTY(bool behindLive READ behindLive NOTIFY stateChanged)
    Q_PROPERTY(int behindSeconds READ behindSeconds NOTIFY stateChanged)
    // Film/serie: posizione/durata/buffer per timeline e tempi.
    Q_PROPERTY(double position READ position NOTIFY positionChanged)
    Q_PROPERTY(double duration READ duration NOTIFY positionChanged)
    Q_PROPERTY(double bufferedPosition READ bufferedPosition NOTIFY positionChanged)
    // Prompt "Vuoi riprendere la visione?" (apertura senza posizione
    // esplicita ma con cronologia valida).
    Q_PROPERTY(bool resumePromptVisible READ resumePromptVisible NOTIFY stateChanged)
    Q_PROPERTY(double resumePromptTime READ resumePromptTime NOTIFY stateChanged)
    // Overlay auto-next episodi (ultimi 10 s, stessa stagione).
    Q_PROPERTY(bool autoNextVisible READ autoNextVisible NOTIFY stateChanged)
    Q_PROPERTY(int autoNextRemaining READ autoNextRemaining NOTIFY stateChanged)
    Q_PROPERTY(QString autoNextTitle READ autoNextTitle NOTIFY stateChanged)
    // Tracce native mpv: liste di {id, label, language, codec, selected}.
    Q_PROPERTY(QVariantList audioTracks READ audioTracks NOTIFY tracksChanged)
    Q_PROPERTY(QVariantList subtitleTracks READ subtitleTracks NOTIFY tracksChanged)
    Q_PROPERTY(int activeAudioTrack READ activeAudioTrack NOTIFY tracksChanged)
    Q_PROPERTY(int activeSubtitleTrack READ activeSubtitleTrack NOTIFY tracksChanged)
    Q_PROPERTY(double playbackSpeed READ playbackSpeed NOTIFY stateChanged)
    Q_PROPERTY(QString videoFit READ videoFit NOTIFY stateChanged) // contain|cover|fill
    // Zapping live (Blocco 8b): vero solo con una lista di almeno 2
    // canali (categoria del canale corrente), come la web app.
    Q_PROPERTY(bool canZap READ canZap NOTIFY stateChanged)
    // Mini-player (Blocco 8b): modalità esplicita nella stessa
    // finestra, in basso a destra sopra i cataloghi usabili. Il
    // player principale resta a tutto schermo nella stessa finestra.
    Q_PROPERTY(bool miniPlayer READ miniPlayer NOTIFY stateChanged)
    // Diagnostica (Blocco 8b): righe {label, value} con valori reali
    // libmpv, aggiornate con refreshDiagnostics(). Mai URL/credenziali.
    Q_PROPERTY(QVariantList diagnosticsRows READ diagnosticsRows NOTIFY diagnosticsChanged)
    Q_PROPERTY(QStringList diagnosticsErrors READ diagnosticsErrors NOTIFY diagnosticsChanged)

public:
    explicit PlayerController(HistoryStore *history = nullptr,
                              QObject *parent = nullptr);
    ~PlayerController() override;

    bool open() const { return m_open; }
    QString kind() const { return m_context.type; }
    bool isLive() const { return m_context.type == QStringLiteral("live"); }
    QString title() const { return m_context.title; }
    QString subtitle() const { return m_context.subtitle; }
    bool playing() const
    {
        return m_open && m_started && !m_paused && m_errorMessage.isEmpty();
    }
    bool paused() const { return m_paused; }
    bool buffering() const { return m_buffering; }
    QString errorMessage() const { return m_errorMessage; }
    double volume() const { return m_volume; }
    bool muted() const { return m_muted; }
    bool behindLive() const { return isLive() && m_behindSeconds > 10; }
    int behindSeconds() const { return m_behindSeconds; }
    double position() const { return m_position; }
    double duration() const { return m_duration; }
    double bufferedPosition() const { return m_bufferedPosition; }
    bool resumePromptVisible() const { return m_resumePromptTime.has_value(); }
    double resumePromptTime() const { return m_resumePromptTime.value_or(0); }
    bool autoNextVisible() const { return m_autoNextRemaining >= 0; }
    int autoNextRemaining() const { return std::max(0, m_autoNextRemaining); }
    QString autoNextTitle() const { return m_autoNextTitle; }
    QVariantList audioTracks() const { return m_audioTracks; }
    QVariantList subtitleTracks() const { return m_subtitleTracks; }
    int activeAudioTrack() const { return m_activeAudioTrack; }
    int activeSubtitleTrack() const { return m_activeSubtitleTrack; }
    double playbackSpeed() const { return m_playbackSpeed; }
    QString videoFit() const { return m_videoFit; }
    bool canZap() const { return isLive() && m_zapList.size() >= 2; }
    bool miniPlayer() const { return m_miniPlayer; }
    QVariantList diagnosticsRows() const { return m_diagnosticsRows; }
    QStringList diagnosticsErrors() const { return m_diagnosticsErrors; }

    // Apre un canale live: URL da M3U/direct_source o costruito dalle
    // credenziali Xtream, sempre solo in C++. liveCatalog è il
    // catalogo live completo (solo C++): serve allo zapping, che
    // scorre la categoria del canale come la web app.
    void openLive(const Account &account, const CatalogItem &item,
                  const QString &subtitle = QString(),
                  const QVector<CatalogItem> &liveCatalog = {});
    // Catalogo live aggiornato (refresh) mentre un canale è aperto:
    // la lista di zapping si riallinea, o sparisce se il canale non
    // è più nel catalogo (mai una lista inventata).
    void refreshZapList(const QVector<CatalogItem> &liveCatalog);
    // Sottotitolo programma EPG aggiornato dopo uno zapping.
    void setSubtitle(const QString &subtitle);

    // Apre film/episodio dal contesto costruito in C++ (dettaglio).
    // explicitSeek nullopt = nessuna posizione esplicita: se esiste
    // una cronologia valida compare il prompt di ripresa.
    void openPlayback(const PlaybackContext &context,
                      const std::optional<double> &explicitSeek);

    // URL stream come buildStreamUrl della web app. Vuoti se mancano
    // i dati. Statici per i test: i risultati non vanno mai mostrati
    // o loggati.
    static QString buildLiveUrl(const Account &account, const CatalogItem &item);
    static QString buildPlaybackUrl(const PlaybackContext &context);
    static QString buildMovieUrl(const Account &account, const CatalogItem &item);
    static QString buildEpisodeUrl(const Account &account, const EpisodeInfo &episode);

    // Parsing track-list mpv (nodo) in liste per QML: logica separata
    // e testabile con nodi costruiti a mano.
    static void parseTrackList(const mpv_node &node, QVariantList *audioTracks,
                               QVariantList *subtitleTracks, int *activeAudio,
                               int *activeSubtitle);
    static QString trackLabel(const QString &type, int id, const QString &title,
                              const QString &language, const QString &codec);

    // Zapping (porting di liveZap.ts): lista = categoria del canale
    // nel catalogo live completo, altrimenti intero catalogo; vuota
    // se il canale non è nel catalogo. Indice target con wrap-around,
    // -1 se lista <2 o canale assente. Logica pura testabile.
    static QVector<CatalogItem> resolveZapList(const QVector<CatalogItem> &allChannels,
                                               const QString &currentId,
                                               const QString &currentCategoryId);
    static int zapTargetIndex(const QVector<CatalogItem> &list,
                              const QString &currentId, int direction);

    // Watchdog anti-stallo live (porting di stallWatchdog.ts, soglie
    // web: controllo continuo, stallo = posizione ferma 15 s in
    // riproduzione). Cautela nativa: niente recupero in pausa, in
    // buffering dichiarato da mpv, in cambio canale/retry o a fine
    // riproduzione. Al massimo 2 recuperi per periodo di stallo.
    struct WatchdogState {
        qint64 stallStartedAt = -1;
        double lastPosition = 0;
        int recoveries = 0;
        qint64 lastRecoveryAt = -1;
        int stallsDetected = 0;
        bool stallCounted = false;
    };
    // Ritorna 0 = nessuna azione, 1 = recupero (reload stream),
    // 2 = recupero finale (reload stream, ultimo tentativo).
    static int evaluateWatchdog(WatchdogState *state, qint64 nowMs, bool paused,
                                bool buffering, bool switching, bool ended,
                                double position);
    static void watchdogOnRecovery(WatchdogState *state, qint64 nowMs);

    Q_INVOKABLE void togglePlayPause();
    Q_INVOKABLE void setVolume(double volume); // 0..1, persistito
    Q_INVOKABLE void adjustVolume(double delta);
    Q_INVOKABLE void toggleMute();
    Q_INVOKABLE void returnToLive();
    Q_INVOKABLE void seekTo(double seconds);
    Q_INVOKABLE void seekRelative(double deltaSeconds);
    Q_INVOKABLE void seekToPercent(double percent); // tasti 0-9
    Q_INVOKABLE void acceptResume();
    Q_INVOKABLE void dismissResume();
    Q_INVOKABLE void playNextEpisodeNow();
    Q_INVOKABLE void cancelAutoNext();
    Q_INVOKABLE void setAudioTrack(int id);
    Q_INVOKABLE void setSubtitleTrack(int id); // -1 = disattivati
    Q_INVOKABLE void cycleSubtitles();
    Q_INVOKABLE void setPlaybackSpeed(double speed);
    Q_INVOKABLE QString cycleVideoFit(); // ritorna etichetta feedback
    Q_INVOKABLE void zapPrevious();
    Q_INVOKABLE void zapNext();
    Q_INVOKABLE void setMiniPlayer(bool mini);
    Q_INVOKABLE void toggleMiniPlayer();
    // Rilegge i valori reali da libmpv per la modale diagnostica.
    Q_INVOKABLE void refreshDiagnostics();
    // Copia il report diagnostico negli appunti (senza URL né
    // credenziali). True se la copia è riuscita.
    Q_INVOKABLE bool copyDiagnosticsReport();
    Q_INVOKABLE void retry();
    Q_INVOKABLE void close();

    // Chiamati dal renderer (via coda sul thread interfaccia) quando
    // il contesto di rendering OpenGL è pronto o è fallito: il
    // caricamento dello stream aspetta il contesto, perché con
    // vo=libmpv mpv non può aprire l'uscita video senza.
    void setRenderContextReady();
    void setRenderContextFailed();

    // Per MpvVideoItem (solo C++): handle e funzioni libmpv. L'handle,
    // una volta creato, vive fino alla distruzione del controller,
    // così il contesto di rendering non resta mai senza handle.
    mpv_handle *mpvHandle() const { return m_mpv; }
    const MpvApi *mpvApi() const { return m_api.loaded() ? &m_api : nullptr; }

signals:
    void stateChanged();
    void volumeChanged();
    void mutedChanged();
    void positionChanged();
    void tracksChanged();
    void diagnosticsChanged();
    // Zapping riuscito: main.cpp aggiorna Guida TV e sottotitolo EPG
    // del nuovo canale. L'elemento resta in C++.
    void channelZapped(const CatalogItem &item);

private:
    bool ensureMpv();
    void startPlayback();
    void loadNow();
    void processEvents();
    void pollPlayback();
    void refreshTracks();
    void saveProgress();
    void updateAutoNext();
    void openContext(const PlaybackContext &context,
                     const std::optional<double> &explicitSeek);
    void resetPlaybackState();
    void setError(const QString &message);
    void applyVolumeToMpv();
    void zap(int direction);
    // Primo errore di un caricamento: 1 retry automatico dopo ~2 s
    // prima dell'overlay Errore, come la web app. True se schedulato.
    bool scheduleAutoRetry();
    void handleTerminalError(const QString &message);
    void checkWatchdog(double position, bool havePosition);
    void setBuffering(bool buffering);
    QString mpvStringProperty(const char *name) const;
    bool mpvDoubleProperty(const char *name, double *value) const;
    bool mpvIntProperty(const char *name, long long *value) const;
    QString diagnosticsReportText();
    QString contentNoun() const; // "questo canale" / "questo film" / ...
    static void wakeupCallback(void *ctx);

    HistoryStore *m_history = nullptr;
    MpvApi m_api;
    mpv_handle *m_mpv = nullptr;

    bool m_open = false;
    PlaybackContext m_context;
    QString m_currentUrl; // solo C++, mai esposto
    bool m_paused = false;
    bool m_buffering = false;
    bool m_started = false; // primo frame/file caricato
    bool m_renderReady = false;
    bool m_pendingLoad = false;
    QString m_errorMessage;
    double m_volume = 1.0;
    bool m_muted = false;
    int m_behindSeconds = 0;
    std::optional<double> m_liveEdge; // demuxer-cache-time

    double m_position = 0;
    double m_duration = 0;
    double m_bufferedPosition = 0;
    std::optional<double> m_pendingSeek;      // seek esplicito da applicare
    std::optional<double> m_resumePromptTime; // prompt ripresa visibile
    int m_autoNextRemaining = -1;             // -1 = overlay nascosto
    QString m_autoNextTitle;
    bool m_autoNextCancelled = false;
    bool m_autoNextTriggered = false;
    QVariantList m_audioTracks;
    QVariantList m_subtitleTracks;
    int m_activeAudioTrack = -1;
    int m_activeSubtitleTrack = -1;
    double m_playbackSpeed = 1.0;
    QString m_videoFit = QStringLiteral("contain");
    int m_pollTicks = 0;

    // Blocco 8b: zapping, mini-player, retry/watchdog, diagnostica.
    QVector<CatalogItem> m_zapList;
    QString m_currentCategoryId;
    bool m_miniPlayer = false;
    QTimer m_retryTimer;
    quint64 m_loadGeneration = 0;
    quint64 m_retryGeneration = 0;
    bool m_autoRetryUsed = false;
    bool m_pendingAutoRetry = false;
    WatchdogState m_watchdog;
    // Contatori diagnostica della sessione di riproduzione corrente.
    int m_autoRetries = 0;
    int m_bufferingEvents = 0;
    qint64 m_bufferingTimeMs = 0;
    QElapsedTimer m_bufferingTimer;
    bool m_bufferingTimerRunning = false;
    QElapsedTimer m_loadTimer;
    qint64 m_startupMs = -1;
    QVariantList m_diagnosticsRows;
    QStringList m_diagnosticsErrors;

    QTimer m_pollTimer;
};
