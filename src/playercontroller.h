#pragma once

#include "account.h"
#include "catalogcontroller.h"
#include "historystore.h"
#include "keepawake.h"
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

// L'URL dello stream è costruito e custodito solo in C++: a QML
// arrivano titolo, stati, tempi e tracce, mai URL o credenziali.
class PlayerController : public QObject {
    Q_OBJECT

    Q_PROPERTY(bool open READ open NOTIFY stateChanged)
    Q_PROPERTY(QString kind READ kind NOTIFY stateChanged)
    Q_PROPERTY(bool isLive READ isLive NOTIFY stateChanged)
    Q_PROPERTY(QString title READ title NOTIFY stateChanged)
    Q_PROPERTY(QString subtitle READ subtitle NOTIFY stateChanged)
    Q_PROPERTY(bool playing READ playing NOTIFY stateChanged)
    Q_PROPERTY(bool paused READ paused NOTIFY stateChanged)
    Q_PROPERTY(bool buffering READ buffering NOTIFY stateChanged)
    Q_PROPERTY(QString errorMessage READ errorMessage NOTIFY stateChanged)
    Q_PROPERTY(double volume READ volume NOTIFY volumeChanged)
    Q_PROPERTY(bool muted READ muted NOTIFY mutedChanged)
    Q_PROPERTY(bool behindLive READ behindLive NOTIFY stateChanged)
    Q_PROPERTY(int behindSeconds READ behindSeconds NOTIFY stateChanged)
    Q_PROPERTY(double position READ position NOTIFY positionChanged)
    Q_PROPERTY(double duration READ duration NOTIFY positionChanged)
    Q_PROPERTY(double bufferedPosition READ bufferedPosition NOTIFY positionChanged)
    Q_PROPERTY(bool resumePromptVisible READ resumePromptVisible NOTIFY stateChanged)
    Q_PROPERTY(double resumePromptTime READ resumePromptTime NOTIFY stateChanged)
    Q_PROPERTY(bool autoNextVisible READ autoNextVisible NOTIFY stateChanged)
    Q_PROPERTY(int autoNextRemaining READ autoNextRemaining NOTIFY stateChanged)
    Q_PROPERTY(QString autoNextTitle READ autoNextTitle NOTIFY stateChanged)
    Q_PROPERTY(QVariantList audioTracks READ audioTracks NOTIFY tracksChanged)
    Q_PROPERTY(QVariantList subtitleTracks READ subtitleTracks NOTIFY tracksChanged)
    Q_PROPERTY(int activeAudioTrack READ activeAudioTrack NOTIFY tracksChanged)
    Q_PROPERTY(int activeSubtitleTrack READ activeSubtitleTrack NOTIFY tracksChanged)
    Q_PROPERTY(double playbackSpeed READ playbackSpeed NOTIFY stateChanged)
    Q_PROPERTY(QString videoFit READ videoFit NOTIFY stateChanged)
    Q_PROPERTY(bool canZap READ canZap NOTIFY stateChanged)
    Q_PROPERTY(bool miniPlayer READ miniPlayer NOTIFY stateChanged)
    Q_PROPERTY(QString liveStreamFormat READ liveStreamFormat NOTIFY stateChanged)
    Q_PROPERTY(bool subtitlesOnByDefault READ subtitlesOnByDefault NOTIFY stateChanged)
    Q_PROPERTY(QString subtitleLanguage READ subtitleLanguage NOTIFY stateChanged)
    Q_PROPERTY(bool reconnecting READ reconnecting NOTIFY stateChanged)
    Q_PROPERTY(int reconnectAttempt READ reconnectAttempt NOTIFY stateChanged)
    Q_PROPERTY(int reconnectMaxAttempts READ reconnectMaxAttempts CONSTANT)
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
    QString liveStreamFormat() const { return m_liveStreamFormat; }
    bool subtitlesOnByDefault() const { return m_subtitlesOnByDefault; }
    QString subtitleLanguage() const { return m_subtitleLanguage; }
    bool reconnecting() const { return m_pendingAutoRetry; }
    int reconnectAttempt() const { return m_reconnectAttempt; }
    int reconnectMaxAttempts() const { return 5; }
    void setLiveFormatAccount(const std::optional<Account> &account);
    QVariantList diagnosticsRows() const { return m_diagnosticsRows; }
    QStringList diagnosticsErrors() const { return m_diagnosticsErrors; }

    void openLive(const Account &account, const CatalogItem &item,
                  const QString &subtitle = QString(),
                  const QVector<CatalogItem> &liveCatalog = {});
    void refreshZapList(const QVector<CatalogItem> &liveCatalog);
    void setSubtitle(const QString &subtitle);

    void openPlayback(const PlaybackContext &context,
                      const std::optional<double> &explicitSeek);

    // URL stream come buildStreamUrl della web app. Vuoti se mancano
    // i dati. Statici per i test: i risultati non vanno mai mostrati
    // o loggati.
    static QString buildLiveUrl(const Account &account, const CatalogItem &item);
    static QString buildLiveUrl(const Account &account, const CatalogItem &item,
                                const QString &format, bool useFallback);
    static QString normalizeLiveStreamFormat(const QString &format);
    static bool shouldUseLiveFallback(const QString &format,
                                      const QString &accountType,
                                      const QString &streamUrl, bool started,
                                      bool fallbackUsed);
    static QString buildPlaybackUrl(const PlaybackContext &context);
    static QString buildMovieUrl(const Account &account, const CatalogItem &item);
    static QString buildEpisodeUrl(const Account &account, const EpisodeInfo &episode);

    static void parseTrackList(const mpv_node &node, QVariantList *audioTracks,
                               QVariantList *subtitleTracks, int *activeAudio,
                               int *activeSubtitle);
    static QString normalizeSubtitleLanguage(const QString &language);
    static int chooseSubtitleTrack(const QVariantList &tracks, bool enabled,
                                   const QString &language);
    static int reconnectDelayMs(int attempt);
    static bool shouldResetReconnect(int attempt, qint64 stableMs);
    static QString trackLabel(const QString &type, int id, const QString &title,
                              const QString &language, const QString &codec);

    static QVector<CatalogItem> resolveZapList(const QVector<CatalogItem> &allChannels,
                                               const QString &currentId,
                                               const QString &currentCategoryId);
    static int zapTargetIndex(const QVector<CatalogItem> &list,
                              const QString &currentId, int direction);

    struct WatchdogState {
        qint64 stallStartedAt = -1;
        double lastPosition = 0;
        int recoveries = 0;
        qint64 lastRecoveryAt = -1;
        int stallsDetected = 0;
        bool stallCounted = false;
    };
    static int evaluateWatchdog(WatchdogState *state, qint64 nowMs, bool paused,
                                bool buffering, bool switching, bool ended,
                                double position);
    static void watchdogOnRecovery(WatchdogState *state, qint64 nowMs);

    Q_INVOKABLE void togglePlayPause();
    Q_INVOKABLE void setVolume(double volume);
    Q_INVOKABLE void adjustVolume(double delta);
    Q_INVOKABLE void toggleMute();
    Q_INVOKABLE void returnToLive();
    Q_INVOKABLE void seekTo(double seconds);
    Q_INVOKABLE void seekRelative(double deltaSeconds);
    Q_INVOKABLE void seekToPercent(double percent);
    Q_INVOKABLE void acceptResume();
    Q_INVOKABLE void dismissResume();
    Q_INVOKABLE void playNextEpisodeNow();
    Q_INVOKABLE void cancelAutoNext();
    Q_INVOKABLE void setAudioTrack(int id);
    Q_INVOKABLE void setSubtitleTrack(int id);
    Q_INVOKABLE void cycleSubtitles();
    Q_INVOKABLE void setPlaybackSpeed(double speed);
    Q_INVOKABLE QString cycleVideoFit();
    Q_INVOKABLE void zapPrevious();
    Q_INVOKABLE void zapNext();
    Q_INVOKABLE void setMiniPlayer(bool mini);
    Q_INVOKABLE void toggleMiniPlayer();
    Q_INVOKABLE void setLiveStreamFormat(const QString &format);
    Q_INVOKABLE void setSubtitlesOnByDefault(bool enabled);
    Q_INVOKABLE void setSubtitleLanguage(const QString &language);
    Q_INVOKABLE void cancelReconnect();
    Q_INVOKABLE void refreshDiagnostics();
    Q_INVOKABLE bool copyDiagnosticsReport();
    Q_INVOKABLE void retry();
    Q_INVOKABLE void close();

    void setRenderContextReady();
    void setRenderContextFailed();

    mpv_handle *mpvHandle() const { return m_mpv; }
    const MpvApi *mpvApi() const { return m_api.loaded() ? &m_api : nullptr; }

signals:
    void stateChanged();
    void volumeChanged();
    void mutedChanged();
    void positionChanged();
    void tracksChanged();
    void diagnosticsChanged();
    void channelZapped(const CatalogItem &item);
    void liveOpened(const CatalogItem &item);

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
    bool scheduleReconnect(bool liveFallback = false);
    bool scheduleLiveFallback();
    void applySubtitleDefault();
    void setSubtitleTrackInternal(int id, bool manual);
    QString liveFormatSettingsKey() const;
    void handleTerminalError(const QString &message);
    void checkWatchdog(double position, bool havePosition);
    void setBuffering(bool buffering);
    void updateKeepAwake();
    QString mpvStringProperty(const char *name) const;
    bool mpvDoubleProperty(const char *name, double *value) const;
    bool mpvIntProperty(const char *name, long long *value) const;
    QString diagnosticsReportText();
    QString contentNoun() const;
    static void wakeupCallback(void *ctx);

    HistoryStore *m_history = nullptr;
    KeepAwake m_keepAwake;
    MpvApi m_api;
    mpv_handle *m_mpv = nullptr;

    bool m_open = false;
    PlaybackContext m_context;
    QString m_currentUrl; // solo C++, mai esposto
    bool m_paused = false;
    bool m_buffering = false;
    bool m_started = false;
    bool m_renderReady = false;
    bool m_renderFailed = false;
    bool m_pendingLoad = false;
    QString m_errorMessage;
    double m_volume = 1.0;
    bool m_muted = false;
    int m_behindSeconds = 0;
    std::optional<double> m_liveEdge;

    double m_position = 0;
    double m_duration = 0;
    double m_bufferedPosition = 0;
    std::optional<double> m_pendingSeek;
    std::optional<double> m_resumePromptTime;
    int m_autoNextRemaining = -1;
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

    QVector<CatalogItem> m_zapList;
    std::optional<CatalogItem> m_currentLiveItem;
    bool m_liveOpenedEmitted = false;
    QString m_currentCategoryId;
    bool m_miniPlayer = false;
    QTimer m_retryTimer;
    quint64 m_loadGeneration = 0;
    quint64 m_retryGeneration = 0;
    int m_reconnectAttempt = 0;
    bool m_pendingAutoRetry = false;
    bool m_subtitlesOnByDefault = false;
    QString m_subtitleLanguage = QStringLiteral("auto");
    bool m_subtitleDefaultApplied = false;
    std::optional<int> m_manualSubtitleTrack;
    qint64 m_stableSinceMs = -1;
    QString m_liveStreamFormat = QStringLiteral("auto");
    QString m_liveFormatAccountId;
    QString m_liveFormatUsed;
    bool m_liveFallbackUsed = false;
    bool m_pendingLiveFallback = false;
    QTimer m_startupTimer;
    quint64 m_startupGeneration = 0;
    WatchdogState m_watchdog;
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
