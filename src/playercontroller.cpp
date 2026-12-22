#include "playercontroller.h"
#include "appversion.h"

#include "xtreamclient.h"

#include <QClipboard>
#include <QCryptographicHash>
#include <QDateTime>
#include <QGuiApplication>
#include <QHash>
#include <QRegularExpression>
#include <QSettings>
#include <QUrl>
#include <QVariantMap>

#include <algorithm>
#include <climits>
#include <cmath>

namespace {

constexpr int kPollIntervalMs = 500;
constexpr int kMaxReconnectAttempts = 5;
constexpr qint64 kStablePlaybackResetMs = 30000;
constexpr qint64 kStallThresholdMs = 15000;
constexpr int kStartupTimeoutMs = 20000;

QString formatBitrate(double bitsPerSecond)
{
    if (!(bitsPerSecond > 0) || !std::isfinite(bitsPerSecond))
        return QStringLiteral("Non disponibile");
    if (bitsPerSecond >= 1000000)
        return QStringLiteral("%1 Mbps")
            .arg(bitsPerSecond / 1000000.0, 0, 'f', 2);
    return QStringLiteral("%1 kbps").arg(bitsPerSecond / 1000.0, 0, 'f', 0);
}

QString renderErrorMessage()
{
    return QStringLiteral(
        "Impossibile inizializzare il rendering video.\n"
        "Verifica i driver della scheda video e riprova.");
}

QString missingLibraryMessage()
{
    return QStringLiteral(
        "Componente video libmpv non trovato.\n"
        "Verifica che libmpv-2.dll sia accanto a Streamix.exe "
        "(in sviluppo viene copiata lì da third_party\\mpv in "
        "compilazione), poi premi Riprova.");
}

QString cleanExtension(const QString &extension)
{
    QString clean;
    for (const QChar ch : extension.trimmed().toLower()) {
        if ((ch >= QLatin1Char('a') && ch <= QLatin1Char('z'))
            || (ch >= QLatin1Char('0') && ch <= QLatin1Char('9')))
            clean.append(ch);
        if (clean.size() >= 16)
            break;
    }
    return clean.isEmpty() ? QStringLiteral("mp4") : clean;
}

QString encodePathSegment(const QString &segment)
{
    return QString::fromLatin1(QUrl::toPercentEncoding(segment));
}

bool isSupportedStreamUrl(const QString &url)
{
    const QString clean = url.trimmed();
    for (const QChar ch : clean) {
        if (ch.unicode() < 0x20 || ch.unicode() == 0x7f)
            return false;
    }
    const QString lower = clean.toLower();
    qsizetype authorityStart = -1;
    if (lower.startsWith(QStringLiteral("http://")))
        authorityStart = 7;
    else if (lower.startsWith(QStringLiteral("https://")))
        authorityStart = 8;
    else
        return false;
    const QString rest = clean.mid(authorityStart);
    const qsizetype authorityEnd = rest.indexOf(QRegularExpression(
        QStringLiteral("[/\\?#]")));
    const QString authority =
        authorityEnd < 0 ? rest : rest.left(authorityEnd);
    return !authority.isEmpty() && !authority.contains(QLatin1Char(' '));
}

QString supportedStreamUrl(const QString &url)
{
    const QString clean = url.trimmed();
    return isSupportedStreamUrl(clean) ? clean : QString();
}

QString xtreamBaseUrl(const QString &host)
{
    QString base = host.trimmed();
    while (base.endsWith(QLatin1Char('/')))
        base.chop(1);
    return isSupportedStreamUrl(base + QLatin1Char('/')) ? base : QString();
}

double clampFinite(double value, double low, double high, double fallback)
{
    return std::isfinite(value) ? std::clamp(value, low, high) : fallback;
}

QString nodeString(const mpv_node &node)
{
    if (node.format == MPV_FORMAT_STRING && node.u.string)
        return QString::fromUtf8(node.u.string).trimmed();
    return {};
}

}

PlayerController::PlayerController(HistoryStore *history, QObject *parent)
    : QObject(parent)
    , m_history(history)
{
    QSettings settings;
    bool volumeOk = false;
    const double storedVolume =
        settings.value(QStringLiteral("player/volume"), 1.0)
            .toDouble(&volumeOk);
    m_volume = volumeOk ? clampFinite(storedVolume, 0.0, 1.0, 1.0) : 1.0;
    m_muted = settings.value(QStringLiteral("player/muted"), false).toBool();
    m_subtitlesOnByDefault =
        settings.value(QStringLiteral("player/subtitlesOnByDefault"), false)
            .toBool();
    m_subtitleLanguage = normalizeSubtitleLanguage(
        settings.value(QStringLiteral("player/subtitleLanguage"),
                       QStringLiteral("auto"))
            .toString());
    m_context.type = QStringLiteral("live");

    connect(this, &PlayerController::stateChanged, this,
            &PlayerController::updateKeepAwake);
    m_pollTimer.setInterval(kPollIntervalMs);
    connect(&m_pollTimer, &QTimer::timeout, this, &PlayerController::pollPlayback);
    m_retryTimer.setSingleShot(true);
    m_retryTimer.setInterval(reconnectDelayMs(1));
    connect(&m_retryTimer, &QTimer::timeout, this, [this]() {
        if (!m_open || m_retryGeneration != m_loadGeneration)
            return;
        m_pendingAutoRetry = false;
        if (m_pendingLiveFallback) {
            m_pendingLiveFallback = false;
            CatalogItem item;
            item.id = m_context.contentId;
            item.name = m_context.title;
            item.streamUrl = m_context.streamUrl;
            m_currentUrl = buildLiveUrl(m_context.account, item,
                                        m_liveStreamFormat, true);
            m_liveFormatUsed = QStringLiteral("m3u8");
        }
        if (!isLive() && m_position > 0)
            m_pendingSeek = m_position;
        startPlayback();
        emit stateChanged();
    });
    m_startupTimer.setSingleShot(true);
    m_startupTimer.setInterval(kStartupTimeoutMs);
    connect(&m_startupTimer, &QTimer::timeout, this, [this]() {
        if (!m_open || m_startupGeneration != m_loadGeneration || m_started
            || !m_errorMessage.isEmpty())
            return;
        setBuffering(false);
        handleTerminalError(QStringLiteral(
            "Timeout di avvio dello stream.\n"
            "Verifica la connessione e riprova."));
        emit stateChanged();
    });
}

PlayerController::~PlayerController()
{
    m_keepAwake.setActive(false);
    m_pollTimer.stop();
    m_retryTimer.stop();
    m_startupTimer.stop();
    if (m_mpv) {
        m_api.setWakeupCallback(m_mpv, nullptr, nullptr);
        m_api.terminateDestroy(m_mpv);
        m_mpv = nullptr;
    }
}

QString PlayerController::normalizeLiveStreamFormat(const QString &format)
{
    const QString clean = format.trimmed().toLower();
    if (clean == QStringLiteral("ts") || clean == QStringLiteral("hls"))
        return clean;
    return QStringLiteral("auto");
}

bool PlayerController::shouldUseLiveFallback(const QString &format,
                                             const QString &accountType,
                                             const QString &streamUrl,
                                             bool started, bool fallbackUsed)
{
    return normalizeLiveStreamFormat(format) == QStringLiteral("auto")
        && accountType != QStringLiteral("m3u")
        && streamUrl.trimmed().isEmpty() && !started && !fallbackUsed;
}

QString PlayerController::buildLiveUrl(const Account &account,
                                       const CatalogItem &item)
{
    return buildLiveUrl(account, item, QStringLiteral("auto"), false);
}

QString PlayerController::buildLiveUrl(const Account &account,
                                       const CatalogItem &item,
                                       const QString &format, bool useFallback)
{
    if (!item.streamUrl.trimmed().isEmpty())
        return supportedStreamUrl(item.streamUrl);
    if (account.accountType == QStringLiteral("m3u"))
        return {};
    const QString base = xtreamBaseUrl(account.host);
    if (base.isEmpty() || account.username.isEmpty() || item.id.isEmpty())
        return {};
    const bool hls = useFallback
        || normalizeLiveStreamFormat(format) == QStringLiteral("hls");
    return base + QStringLiteral("/live/") + encodePathSegment(account.username)
        + QLatin1Char('/') + encodePathSegment(account.password)
        + QLatin1Char('/') + encodePathSegment(item.id)
        + (hls ? QStringLiteral(".m3u8") : QStringLiteral(".ts"));
}

QString PlayerController::liveFormatSettingsKey() const
{
    if (m_liveFormatAccountId.isEmpty())
        return {};
    const QString hash = QString::fromLatin1(
        QCryptographicHash::hash(m_liveFormatAccountId.toUtf8(),
                                 QCryptographicHash::Sha256).toHex());
    return QStringLiteral("player/liveFormat/") + hash;
}

void PlayerController::setLiveFormatAccount(
    const std::optional<Account> &account)
{
    m_liveFormatAccountId = account
        ? (account->id.isEmpty()
               ? account->host + QLatin1Char('|') + account->username
               : account->id)
        : QString();
    const QString key = liveFormatSettingsKey();
    m_liveStreamFormat = key.isEmpty()
        ? QStringLiteral("auto")
        : normalizeLiveStreamFormat(
              QSettings().value(key, QStringLiteral("auto")).toString());
    emit stateChanged();
}

void PlayerController::setLiveStreamFormat(const QString &format)
{
    const QString clean = normalizeLiveStreamFormat(format);
    if (m_liveStreamFormat == clean)
        return;
    m_liveStreamFormat = clean;
    const QString key = liveFormatSettingsKey();
    if (!key.isEmpty())
        QSettings().setValue(key, clean);
    emit stateChanged();
}


QString PlayerController::normalizeSubtitleLanguage(const QString &language)
{
    const QString clean = language.trimmed().toLower();
    static const QStringList supported = {
        QStringLiteral("it"), QStringLiteral("en"), QStringLiteral("fr"),
        QStringLiteral("de"), QStringLiteral("es"), QStringLiteral("pt")};
    return supported.contains(clean) ? clean : QStringLiteral("auto");
}

int PlayerController::chooseSubtitleTrack(const QVariantList &tracks,
                                          bool enabled,
                                          const QString &language)
{
    if (!enabled || tracks.isEmpty())
        return -1;
    const QString wanted = normalizeSubtitleLanguage(language);
    if (wanted == QStringLiteral("auto"))
        return tracks.first().toMap().value(QStringLiteral("id")).toInt();

    static const QHash<QString, QStringList> aliases = {
        {QStringLiteral("it"),
         {QStringLiteral("it"), QStringLiteral("ita"),
          QStringLiteral("italian"), QStringLiteral("italiano")}},
        {QStringLiteral("en"),
         {QStringLiteral("en"), QStringLiteral("eng"),
          QStringLiteral("english"), QStringLiteral("inglese")}},
        {QStringLiteral("fr"),
         {QStringLiteral("fr"), QStringLiteral("fra"),
          QStringLiteral("fre"), QStringLiteral("french"),
          QStringLiteral("francais"), QStringLiteral("français"),
          QStringLiteral("francese")}},
        {QStringLiteral("de"),
         {QStringLiteral("de"), QStringLiteral("deu"),
          QStringLiteral("ger"), QStringLiteral("german"),
          QStringLiteral("deutsch"), QStringLiteral("tedesco")}},
        {QStringLiteral("es"),
         {QStringLiteral("es"), QStringLiteral("spa"),
          QStringLiteral("spanish"), QStringLiteral("espanol"),
          QStringLiteral("español"), QStringLiteral("spagnolo")}},
        {QStringLiteral("pt"),
         {QStringLiteral("pt"), QStringLiteral("por"),
          QStringLiteral("portuguese"), QStringLiteral("portugues"),
          QStringLiteral("português"), QStringLiteral("portoghese")}}};
    const QStringList wantedAliases = aliases.value(wanted);
    for (const QVariant &track : tracks) {
        const QVariantMap map = track.toMap();
        QString code = map.value(QStringLiteral("language"))
                           .toString()
                           .trimmed()
                           .toLower();
        code = code.split(QLatin1Char('-')).first()
                   .split(QLatin1Char('_'))
                   .first();
        if (wantedAliases.contains(code))
            return map.value(QStringLiteral("id")).toInt();
    }
    for (const QVariant &track : tracks) {
        const QVariantMap map = track.toMap();
        const QString label = map.value(QStringLiteral("label"))
                                  .toString()
                                  .toLower();
        for (const QString &alias : wantedAliases) {
            if (alias.size() > 3 && label.contains(alias))
                return map.value(QStringLiteral("id")).toInt();
        }
    }
    return tracks.first().toMap().value(QStringLiteral("id")).toInt();
}

void PlayerController::setSubtitlesOnByDefault(bool enabled)
{
    if (m_subtitlesOnByDefault == enabled)
        return;
    m_subtitlesOnByDefault = enabled;
    QSettings().setValue(QStringLiteral("player/subtitlesOnByDefault"),
                         enabled);
    emit stateChanged();
}

void PlayerController::setSubtitleLanguage(const QString &language)
{
    const QString clean = normalizeSubtitleLanguage(language);
    if (m_subtitleLanguage == clean)
        return;
    m_subtitleLanguage = clean;
    QSettings().setValue(QStringLiteral("player/subtitleLanguage"), clean);
    emit stateChanged();
}

int PlayerController::reconnectDelayMs(int attempt)
{
    static const int delays[] = {2000, 4000, 8000, 15000, 30000};
    if (attempt < 1)
        return delays[0];
    if (attempt > kMaxReconnectAttempts)
        return delays[kMaxReconnectAttempts - 1];
    return delays[attempt - 1];
}

bool PlayerController::shouldResetReconnect(int attempt, qint64 stableMs)
{
    return attempt > 0 && stableMs >= kStablePlaybackResetMs;
}

QString PlayerController::buildMovieUrl(const Account &account, const CatalogItem &item)
{
    if (!item.streamUrl.trimmed().isEmpty())
        return supportedStreamUrl(item.streamUrl);
    const QString base = xtreamBaseUrl(account.host);
    if (account.accountType == QStringLiteral("m3u") || base.isEmpty()
        || account.username.isEmpty() || item.id.isEmpty())
        return {};
    return base + QStringLiteral("/movie/") + encodePathSegment(account.username)
        + QLatin1Char('/') + encodePathSegment(account.password)
        + QLatin1Char('/') + encodePathSegment(item.id)
        + QLatin1Char('.') + cleanExtension(item.containerExtension);
}

QString PlayerController::buildEpisodeUrl(const Account &account,
                                          const EpisodeInfo &episode)
{
    if (!episode.streamUrl.trimmed().isEmpty())
        return supportedStreamUrl(episode.streamUrl);
    const QString base = xtreamBaseUrl(account.host);
    if (account.accountType == QStringLiteral("m3u") || base.isEmpty()
        || account.username.isEmpty() || episode.id.isEmpty())
        return {};
    return base + QStringLiteral("/series/")
        + encodePathSegment(account.username) + QLatin1Char('/')
        + encodePathSegment(account.password) + QLatin1Char('/')
        + encodePathSegment(episode.id) + QLatin1Char('.')
        + cleanExtension(episode.containerExtension);
}

QString PlayerController::buildPlaybackUrl(const PlaybackContext &context)
{
    if (!context.streamUrl.trimmed().isEmpty())
        return supportedStreamUrl(context.streamUrl);
    const Account &account = context.account;
    const QString base = xtreamBaseUrl(account.host);
    if (account.accountType == QStringLiteral("m3u") || base.isEmpty()
        || account.username.isEmpty() || context.contentId.isEmpty())
        return {};
    const QString section = context.type == QStringLiteral("series")
        ? QStringLiteral("/series/")
        : QStringLiteral("/movie/");
    return base + section + encodePathSegment(account.username)
        + QLatin1Char('/') + encodePathSegment(account.password)
        + QLatin1Char('/') + encodePathSegment(context.contentId)
        + QLatin1Char('.') + cleanExtension(context.containerExtension);
}

void PlayerController::openLive(const Account &account, const CatalogItem &item,
                                const QString &subtitle,
                                const QVector<CatalogItem> &liveCatalog)
{
    m_currentCategoryId = item.categoryId;
    m_zapList = resolveZapList(liveCatalog, item.id, item.categoryId);
    PlaybackContext context;
    context.account = account;
    context.type = QStringLiteral("live");
    context.title = item.name;
    context.subtitle = subtitle;
    context.contentId = item.id;
    context.streamUrl = item.streamUrl;
    m_currentLiveItem = item;
    m_liveOpenedEmitted = false;
    openContext(context, std::nullopt);
}

void PlayerController::refreshZapList(const QVector<CatalogItem> &liveCatalog)
{
    if (!m_open || !isLive())
        return;
    m_zapList = resolveZapList(liveCatalog, m_context.contentId,
                               m_currentCategoryId);
    emit stateChanged();
}

void PlayerController::setSubtitle(const QString &subtitle)
{
    if (m_context.subtitle == subtitle)
        return;
    m_context.subtitle = subtitle;
    emit stateChanged();
}

QVector<CatalogItem> PlayerController::resolveZapList(
    const QVector<CatalogItem> &allChannels, const QString &currentId,
    const QString &currentCategoryId)
{
    if (allChannels.isEmpty() || currentId.isEmpty())
        return {};
    const CatalogItem *found = nullptr;
    for (const CatalogItem &channel : allChannels) {
        if (channel.id == currentId) {
            found = &channel;
            break;
        }
    }
    if (!found)
        return {};
    const QString category =
        currentCategoryId.isEmpty() ? found->categoryId : currentCategoryId;
    if (!category.isEmpty() && category == found->categoryId) {
        QVector<CatalogItem> inCategory;
        for (const CatalogItem &channel : allChannels) {
            if (channel.categoryId == category)
                inCategory.append(channel);
        }
        if (!inCategory.isEmpty())
            return inCategory;
    }
    return allChannels;
}

int PlayerController::zapTargetIndex(const QVector<CatalogItem> &list,
                                     const QString &currentId, int direction)
{
    if (list.size() < 2)
        return -1;
    for (int i = 0; i < list.size(); ++i) {
        if (list.at(i).id == currentId) {
            const int next = direction >= 0
                ? (i + 1) % list.size()
                : (i - 1 + list.size()) % list.size();
            return next;
        }
    }
    return -1;
}

void PlayerController::zap(int direction)
{
    if (!m_open || !isLive())
        return;
    const int target =
        zapTargetIndex(m_zapList, m_context.contentId, direction);
    if (target < 0)
        return;
    const CatalogItem item = m_zapList.at(target);
    const Account account = m_context.account;
    openLive(account, item, QString(), m_zapList);
    emit channelZapped(item);
}

void PlayerController::zapPrevious()
{
    zap(-1);
}

void PlayerController::zapNext()
{
    zap(1);
}

void PlayerController::setMiniPlayer(bool mini)
{
    if (!m_open)
        mini = false;
    if (m_miniPlayer == mini)
        return;
    m_miniPlayer = mini;
    if (mini)
        m_autoNextRemaining = -1;
    emit stateChanged();
}

void PlayerController::toggleMiniPlayer()
{
    setMiniPlayer(!m_miniPlayer);
}

void PlayerController::openPlayback(const PlaybackContext &context,
                                    const std::optional<double> &explicitSeek)
{
    openContext(context, explicitSeek);
}

void PlayerController::resetPlaybackState()
{
    m_paused = false;
    m_buffering = false;
    m_started = false;
    m_errorMessage.clear();
    m_behindSeconds = 0;
    m_liveEdge.reset();
    m_position = 0;
    m_duration = 0;
    m_bufferedPosition = 0;
    m_pendingSeek.reset();
    m_resumePromptTime.reset();
    m_autoNextRemaining = -1;
    m_autoNextTitle.clear();
    m_autoNextCancelled = false;
    m_autoNextTriggered = false;
    m_audioTracks.clear();
    m_subtitleTracks.clear();
    m_activeAudioTrack = -1;
    m_activeSubtitleTrack = -1;
    m_pollTicks = 0;
    m_reconnectAttempt = 0;
    m_pendingAutoRetry = false;
    m_subtitleDefaultApplied = false;
    m_manualSubtitleTrack.reset();
    m_stableSinceMs = -1;
    m_liveFallbackUsed = false;
    m_pendingLiveFallback = false;
    m_watchdog = WatchdogState{};
    m_autoRetries = 0;
    m_bufferingEvents = 0;
    m_bufferingTimeMs = 0;
    m_bufferingTimerRunning = false;
    m_startupMs = -1;
    if (!m_diagnosticsErrors.isEmpty()) {
        m_diagnosticsErrors.clear();
        emit diagnosticsChanged();
    }
    emit positionChanged();
    emit tracksChanged();
}

void PlayerController::openContext(const PlaybackContext &context,
                                   const std::optional<double> &explicitSeek)
{
    if (m_open && !isLive())
        saveProgress();

    ++m_loadGeneration;
    m_retryTimer.stop();
    if (context.type != QStringLiteral("live")) {
        m_currentLiveItem.reset();
        m_liveOpenedEmitted = false;
        m_zapList.clear();
        m_currentCategoryId.clear();
    }
    m_context = context;
    m_open = true;
    resetPlaybackState();
    if (isLive()) {
        CatalogItem item;
        item.id = context.contentId;
        item.name = context.title;
        item.streamUrl = context.streamUrl;
        m_currentUrl = buildLiveUrl(context.account, item,
                                    m_liveStreamFormat, false);
        m_liveFormatUsed = context.account.accountType == QStringLiteral("m3u")
                || !context.streamUrl.trimmed().isEmpty()
            ? QString()
            : (m_liveStreamFormat == QStringLiteral("hls")
                   ? QStringLiteral("m3u8") : QStringLiteral("ts"));
    } else {
        m_currentUrl = buildPlaybackUrl(context);
        m_liveFormatUsed.clear();
    }

    if (!isLive()) {
        if (explicitSeek && std::isfinite(*explicitSeek) && *explicitSeek > 0)
            m_pendingSeek = *explicitSeek;
        else if (!explicitSeek && m_history && !context.historyKey.isEmpty()) {
            if (const auto entry = m_history->find(context.historyKey)) {
                if (HistoryStore::isResumeValid(entry->position, entry->duration))
                    m_resumePromptTime = entry->position;
            }
        }
    }

    if (m_currentUrl.isEmpty()) {
        if (m_mpv) {
            const char *args[] = {"stop", nullptr};
            m_api.command(m_mpv, args);
        }
        setError(QStringLiteral("Impossibile riprodurre %1.\n"
                                "Dati dello stream mancanti o non supportati "
                                "nella playlist.")
                     .arg(contentNoun()));
        emit stateChanged();
        return;
    }
    startPlayback();
    emit stateChanged();
}

QString PlayerController::contentNoun() const
{
    if (m_context.type == QStringLiteral("vod"))
        return QStringLiteral("questo film");
    if (m_context.type == QStringLiteral("series"))
        return QStringLiteral("questo episodio");
    return QStringLiteral("questo canale");
}

bool PlayerController::ensureMpv()
{
    if (m_mpv)
        return true;
    QString detail;
    if (!m_api.load(&detail))
        return false;

    m_mpv = m_api.create();
    if (!m_mpv)
        return false;

    const auto option = [this](const char *name, const char *value) {
        m_api.setOptionString(m_mpv, name, value);
    };
    option("vo", "libmpv");
    option("config", "no");
    option("load-scripts", "no");
    option("terminal", "no");
    option("osc", "no");
    option("input-default-bindings", "no");
    option("input-vo-keyboard", "no");
    option("hwdec", "auto-safe");
    option("cache", "yes");
    option("demuxer-max-bytes", "64MiB");
    option("demuxer-max-back-bytes", "32MiB");
    option("network-timeout", "20");
    option("user-agent", STREAMIX_USER_AGENT);
    option("ytdl", "no");
    option("audio-display", "no");
    option("scale", "bilinear");
    option("cscale", "bilinear");
    option("dscale", "bilinear");

    if (m_api.initialize(m_mpv) < 0) {
        m_api.terminateDestroy(m_mpv);
        m_mpv = nullptr;
        return false;
    }

    m_api.setWakeupCallback(m_mpv, &PlayerController::wakeupCallback, this);
    m_api.observeProperty(m_mpv, 0, "pause", MPV_FORMAT_FLAG);
    m_api.observeProperty(m_mpv, 0, "paused-for-cache", MPV_FORMAT_FLAG);
    m_api.observeProperty(m_mpv, 0, "volume", MPV_FORMAT_DOUBLE);
    m_api.observeProperty(m_mpv, 0, "mute", MPV_FORMAT_FLAG);
    m_api.observeProperty(m_mpv, 0, "track-list", MPV_FORMAT_NODE);
    applyVolumeToMpv();
    return true;
}

void PlayerController::setBuffering(bool buffering)
{
    if (m_buffering == buffering)
        return;
    m_buffering = buffering;
    if (buffering) {
        ++m_bufferingEvents;
        m_bufferingTimer.start();
        m_bufferingTimerRunning = true;
    } else if (m_bufferingTimerRunning) {
        m_bufferingTimeMs += m_bufferingTimer.elapsed();
        m_bufferingTimerRunning = false;
    }
}

void PlayerController::updateKeepAwake()
{
    m_keepAwake.setActive(KeepAwake::shouldKeepAwake(
        m_open, m_started, m_paused, !m_errorMessage.isEmpty()));
}

void PlayerController::startPlayback()
{
    m_errorMessage.clear();
    setBuffering(true);
    m_started = false;
    m_paused = false;
    m_behindSeconds = 0;
    m_liveEdge.reset();

    if (!ensureMpv()) {
        setBuffering(false);
        setError(missingLibraryMessage());
        return;
    }
    if (!m_renderReady) {
        m_pendingLoad = true;
        return;
    }
    loadNow();
}

void PlayerController::setRenderContextReady()
{
    const bool wasFailed = m_renderFailed;
    m_renderFailed = false;
    m_renderReady = true;
    if (!m_open)
        return;
    if (m_pendingLoad) {
        m_pendingLoad = false;
        loadNow();
        emit stateChanged();
    } else if (wasFailed && !m_currentUrl.isEmpty()
               && m_errorMessage == renderErrorMessage()) {
        m_errorMessage.clear();
        loadNow();
        emit stateChanged();
    }
}

void PlayerController::setRenderContextFailed()
{
    m_renderFailed = true;
    m_renderReady = false;
    if (!m_open)
        return;
    m_pendingLoad = false;
    setBuffering(false);
    setError(renderErrorMessage());
    emit stateChanged();
}

void PlayerController::loadNow()
{
    if (!isSupportedStreamUrl(m_currentUrl)) {
        m_pendingLoad = false;
        setBuffering(false);
        setError(QStringLiteral("Impossibile riprodurre %1.\n"
                                "Dati dello stream mancanti o non supportati "
                                "nella playlist.")
                     .arg(contentNoun()));
        emit stateChanged();
        return;
    }
    m_subtitleDefaultApplied = false;
    m_stableSinceMs = -1;
    setBuffering(true);
    m_startupGeneration = m_loadGeneration;
    m_startupTimer.start();
    m_loadTimer.start();
    m_startupMs = -1;
    int pauseFlag = 0;
    m_api.setProperty(m_mpv, "pause", MPV_FORMAT_FLAG, &pauseFlag);
    applyVolumeToMpv();
    double speed = m_playbackSpeed;
    m_api.setProperty(m_mpv, "speed", MPV_FORMAT_DOUBLE, &speed);
    m_api.setPropertyString(m_mpv, "aid", "auto");
    m_api.setPropertyString(m_mpv, "sid", "no");
    double panscan = m_videoFit == QStringLiteral("cover") ? 1.0 : 0.0;
    m_api.setProperty(m_mpv, "panscan", MPV_FORMAT_DOUBLE, &panscan);
    int keepAspect = m_videoFit == QStringLiteral("fill") ? 0 : 1;
    m_api.setProperty(m_mpv, "keepaspect", MPV_FORMAT_FLAG, &keepAspect);

    const QByteArray url = m_currentUrl.toUtf8();
    const char *args[] = {"loadfile", url.constData(), "replace", nullptr};
    if (m_api.command(m_mpv, args) < 0) {
        setBuffering(false);
        handleTerminalError(
            QStringLiteral("Impossibile riprodurre %1.").arg(contentNoun()));
        return;
    }
    m_pollTimer.start();
}

void PlayerController::wakeupCallback(void *ctx)
{
    auto *self = static_cast<PlayerController *>(ctx);
    QMetaObject::invokeMethod(self, [self]() { self->processEvents(); },
                              Qt::QueuedConnection);
}

void PlayerController::processEvents()
{
    if (!m_mpv)
        return;
    while (true) {
        mpv_event *event = m_api.waitEvent(m_mpv, 0);
        if (!event || event->event_id == MPV_EVENT_NONE)
            break;
        switch (event->event_id) {
        case MPV_EVENT_START_FILE:
            if (m_open) {
                setBuffering(true);
                m_started = false;
            }
            break;
        case MPV_EVENT_FILE_LOADED: {
            if (!m_open)
                break;
            m_startupTimer.stop();
            m_started = true;
            if (isLive() && m_currentLiveItem && !m_liveOpenedEmitted) {
                m_liveOpenedEmitted = true;
                emit liveOpened(*m_currentLiveItem);
            }
            if (m_startupMs < 0 && m_loadTimer.isValid())
                m_startupMs = m_loadTimer.elapsed();
            if (!m_paused)
                setBuffering(false);
            pollPlayback();
            refreshTracks();
            if (m_pendingSeek && !isLive()) {
                const double target =
                    HistoryStore::resumeSeekTarget(*m_pendingSeek, m_duration);
                m_pendingSeek.reset();
                if (target > 0) {
                    const QByteArray arg = QByteArray::number(target, 'f', 3);
                    const char *args[] = {"seek", arg.constData(), "absolute+exact",
                                          nullptr};
                    m_api.command(m_mpv, args);
                }
            }
            break;
        }
        case MPV_EVENT_PLAYBACK_RESTART:
            if (m_open) {
                m_startupTimer.stop();
                m_started = true;
                if (isLive() && m_currentLiveItem && !m_liveOpenedEmitted) {
                    m_liveOpenedEmitted = true;
                    emit liveOpened(*m_currentLiveItem);
                }
                if (!m_paused)
                    setBuffering(false);
            }
            break;
        case MPV_EVENT_AUDIO_RECONFIG:
            if (m_open)
                refreshTracks();
            break;
        case MPV_EVENT_END_FILE: {
            if (!m_open || !event->data)
                break;
            const auto *end = static_cast<const mpv_event_end_file *>(event->data);
            if (end->reason == MPV_END_FILE_REASON_ERROR) {
                if (!isLive())
                    saveProgress();
                setBuffering(false);
                QString detail;
                if (end->error != 0 && m_api.errorString)
                    detail = QString::fromUtf8(m_api.errorString(end->error));
                detail.remove(m_currentUrl);
                detail = XtreamClient::sanitizeDetail(detail);
                handleTerminalError(
                    detail.isEmpty()
                        ? QStringLiteral("Impossibile riprodurre %1.\n"
                                         "Verifica la connessione e riprova.")
                              .arg(contentNoun())
                        : QStringLiteral("Impossibile riprodurre %1.\n")
                                  .arg(contentNoun())
                              + detail);
            } else if (end->reason == MPV_END_FILE_REASON_EOF) {
                setBuffering(false);
                m_startupTimer.stop();
                if (isLive() || !m_started || !(m_duration > 0)
                    || m_position < m_duration * 0.90) {
                    if (!isLive())
                        saveProgress();
                    handleTerminalError(
                        QStringLiteral("Lo stream si è interrotto."));
                } else {
                    if (m_position != m_duration) {
                        m_position = m_duration;
                        emit positionChanged();
                    }
                    saveProgress();
                    const int next = nextEpisodeIndex(m_context.seasonEpisodes,
                                                      m_context.episodeIndex);
                    if (next >= 0 && !m_autoNextCancelled && !m_autoNextTriggered
                        && !m_miniPlayer) {
                        m_autoNextTriggered = true;
                        playNextEpisodeNow();
                    } else {
                        m_paused = true;
                        m_autoNextRemaining = -1;
                    }
                }
            }
            break;
        }
        case MPV_EVENT_PROPERTY_CHANGE: {
            if (!event->data || !m_open)
                break;
            const auto *prop = static_cast<const mpv_event_property *>(event->data);
            if (!prop->name)
                break;
            const QString name = QString::fromUtf8(prop->name);
            if (name == QStringLiteral("track-list")
                && prop->format == MPV_FORMAT_NODE && prop->data) {
                parseTrackList(*static_cast<const mpv_node *>(prop->data),
                               &m_audioTracks, &m_subtitleTracks,
                               &m_activeAudioTrack, &m_activeSubtitleTrack);
                applySubtitleDefault();
                emit tracksChanged();
                break;
            }
            if (!prop->data)
                break;
            if (name == QStringLiteral("pause") && prop->format == MPV_FORMAT_FLAG) {
                const bool paused = *static_cast<const int *>(prop->data) != 0;
                if (paused && !m_paused && !isLive())
                    saveProgress();
                m_paused = paused;
            } else if (name == QStringLiteral("paused-for-cache")
                       && prop->format == MPV_FORMAT_FLAG) {
                const bool forCache = *static_cast<const int *>(prop->data) != 0;
                setBuffering(forCache
                             || (m_open && !m_started
                                 && m_errorMessage.isEmpty()));
            } else if (name == QStringLiteral("volume")
                       && prop->format == MPV_FORMAT_DOUBLE) {
                const double rawVolume =
                    *static_cast<const double *>(prop->data) / 100.0;
                const double reported = std::isnan(rawVolume)
                    ? m_volume
                    : std::clamp(rawVolume, 0.0, 1.0);
                if (reported != m_volume) {
                    m_volume = reported;
                    emit volumeChanged();
                }
            } else if (name == QStringLiteral("mute")
                       && prop->format == MPV_FORMAT_FLAG) {
                const bool reported = *static_cast<const int *>(prop->data) != 0;
                if (reported != m_muted) {
                    m_muted = reported;
                    emit mutedChanged();
                }
            }
            break;
        }
        default:
            break;
        }
        emit stateChanged();
    }
}

void PlayerController::pollPlayback()
{
    if (!m_mpv || !m_open || !m_errorMessage.isEmpty())
        return;
    double timePos = 0;
    const bool havePos =
        m_api.getProperty(m_mpv, "time-pos", MPV_FORMAT_DOUBLE, &timePos) >= 0;

    if (m_started && !m_paused && !m_buffering && !m_pendingAutoRetry
        && m_errorMessage.isEmpty()) {
        const qint64 now = QDateTime::currentMSecsSinceEpoch();
        if (m_stableSinceMs < 0) {
            m_stableSinceMs = now;
        } else if (shouldResetReconnect(m_reconnectAttempt,
                                        now - m_stableSinceMs)) {
            m_reconnectAttempt = 0;
            m_stableSinceMs = -1;
            emit stateChanged();
        }
    } else {
        m_stableSinceMs = -1;
    }

    if (isLive()) {
        double cacheTime = 0;
        const bool haveCache =
            m_api.getProperty(m_mpv, "demuxer-cache-time", MPV_FORMAT_DOUBLE,
                              &cacheTime)
            >= 0;
        if (havePos && haveCache && std::isfinite(timePos)
            && std::isfinite(cacheTime) && cacheTime >= timePos) {
            m_liveEdge = cacheTime;
            const int behind = static_cast<int>(std::llround(
                std::clamp(cacheTime - timePos, 0.0, 604800.0)));
            if (behind != m_behindSeconds) {
                m_behindSeconds = behind;
                emit stateChanged();
            }
        }
        checkWatchdog(timePos, havePos);
        return;
    }

    double duration = 0;
    double cacheTime = 0;
    bool changed = false;
    if (havePos && std::isfinite(timePos) && timePos != m_position) {
        m_position = std::max(0.0, timePos);
        changed = true;
    }
    if (m_api.getProperty(m_mpv, "duration", MPV_FORMAT_DOUBLE, &duration) >= 0
        && std::isfinite(duration) && duration > 0 && duration != m_duration) {
        m_duration = duration;
        changed = true;
    }
    if (m_api.getProperty(m_mpv, "demuxer-cache-time", MPV_FORMAT_DOUBLE,
                          &cacheTime)
            >= 0
        && std::isfinite(cacheTime) && cacheTime != m_bufferedPosition) {
        m_bufferedPosition = std::max(0.0, cacheTime);
        changed = true;
    }
    if (changed)
        emit positionChanged();

    checkWatchdog(timePos, havePos);
    if (m_pendingAutoRetry)
        return;
    updateAutoNext();

    if (++m_pollTicks >= 10) {
        m_pollTicks = 0;
        if (!m_paused)
            saveProgress();
    }
}

void PlayerController::updateAutoNext()
{
    if (m_miniPlayer || m_context.type != QStringLiteral("series")
        || m_duration <= 0) {
        if (m_autoNextRemaining >= 0) {
            m_autoNextRemaining = -1;
            emit stateChanged();
        }
        return;
    }
    const int next =
        nextEpisodeIndex(m_context.seasonEpisodes, m_context.episodeIndex);
    if (next < 0) {
        if (m_autoNextRemaining >= 0) {
            m_autoNextRemaining = -1;
            emit stateChanged();
        }
        return;
    }
    const double remainingSeconds = m_duration - m_position;
    if (!(remainingSeconds <= 10.0)) {
        m_autoNextCancelled = false;
        m_autoNextTriggered = false;
        if (m_autoNextRemaining >= 0) {
            m_autoNextRemaining = -1;
            emit stateChanged();
        }
        return;
    }
    const int remaining =
        std::max(0, static_cast<int>(std::ceil(remainingSeconds)));
    if (m_autoNextCancelled || m_paused || m_autoNextTriggered)
        return;
    const EpisodeInfo &nextEpisode = m_context.seasonEpisodes.at(next);
    m_autoNextTitle = QStringLiteral("%1. %2")
                          .arg(nextEpisode.episodeNum, nextEpisode.title);
    if (remaining != m_autoNextRemaining) {
        m_autoNextRemaining = remaining;
        emit stateChanged();
    }
    if (remaining == 0) {
        m_autoNextTriggered = true;
        playNextEpisodeNow();
    }
}

void PlayerController::saveProgress()
{
    if (!m_history || isLive() || m_context.historyKey.isEmpty())
        return;
    HistoryEntry entry;
    entry.key = m_context.historyKey;
    entry.type = m_context.type;
    entry.title = m_context.title;
    entry.subtitle = m_context.subtitle;
    entry.seriesName = m_context.seriesName;
    entry.seasonNum = m_context.seasonNum;
    entry.episodeNum = m_context.episodeNum;
    entry.contentId = m_context.contentId;
    entry.seriesId = m_context.seriesId;
    entry.containerExtension = m_context.containerExtension;
    entry.position = m_position;
    entry.duration = m_duration;
    m_history->record(entry);
}

void PlayerController::refreshTracks()
{
    if (!m_mpv || !m_open)
        return;
    mpv_node node{};
    if (m_api.getProperty(m_mpv, "track-list", MPV_FORMAT_NODE, &node) < 0)
        return;
    parseTrackList(node, &m_audioTracks, &m_subtitleTracks, &m_activeAudioTrack,
                   &m_activeSubtitleTrack);
    m_api.freeNodeContents(&node);
    applySubtitleDefault();
    emit tracksChanged();
}

QString PlayerController::trackLabel(const QString &type, int id,
                                     const QString &title, const QString &language,
                                     const QString &codec)
{
    QString label = title.trimmed();
    if (label.isEmpty()) {
        label = type == QStringLiteral("sub")
            ? QStringLiteral("Sottotitolo %1").arg(id)
            : QStringLiteral("Traccia audio %1").arg(id);
        if (!language.trimmed().isEmpty())
            label += QStringLiteral(" (%1)").arg(language.trimmed().toUpper());
    }
    if (!codec.trimmed().isEmpty()
        && !label.contains(codec.trimmed(), Qt::CaseInsensitive))
        label += QStringLiteral(" · %1").arg(codec.trimmed().toUpper());
    return label;
}

void PlayerController::parseTrackList(const mpv_node &node,
                                      QVariantList *audioTracks,
                                      QVariantList *subtitleTracks,
                                      int *activeAudio, int *activeSubtitle)
{
    QVariantList audio;
    QVariantList subtitles;
    int activeA = -1;
    int activeS = -1;
    if (node.format == MPV_FORMAT_NODE_ARRAY && node.u.list) {
        const mpv_node_list *list = node.u.list;
        for (int i = 0; i < list->num; ++i) {
            const mpv_node &track = list->values[i];
            if (track.format != MPV_FORMAT_NODE_MAP || !track.u.list)
                continue;
            const mpv_node_list *map = track.u.list;
            QString type;
            QString title;
            QString language;
            QString codec;
            long long id = -1;
            bool selected = false;
            for (int k = 0; k < map->num; ++k) {
                const QString key = QString::fromUtf8(map->keys[k]);
                const mpv_node &value = map->values[k];
                if (key == QStringLiteral("type"))
                    type = nodeString(value);
                else if (key == QStringLiteral("id")
                         && value.format == MPV_FORMAT_INT64)
                    id = value.u.int64;
                else if (key == QStringLiteral("title"))
                    title = nodeString(value);
                else if (key == QStringLiteral("lang"))
                    language = nodeString(value);
                else if (key == QStringLiteral("codec"))
                    codec = nodeString(value);
                else if (key == QStringLiteral("selected")
                         && value.format == MPV_FORMAT_FLAG)
                    selected = value.u.flag != 0;
            }
            if (id < 0 || id > INT_MAX || (type != QStringLiteral("audio")
                           && type != QStringLiteral("sub")))
                continue;
            QVariantMap entry;
            entry.insert(QStringLiteral("id"), static_cast<int>(id));
            entry.insert(QStringLiteral("label"),
                         trackLabel(type, static_cast<int>(id), title, language, codec));
            entry.insert(QStringLiteral("language"), language.toUpper());
            entry.insert(QStringLiteral("codec"), codec.toUpper());
            entry.insert(QStringLiteral("selected"), selected);
            if (type == QStringLiteral("audio")) {
                audio.append(entry);
                if (selected)
                    activeA = static_cast<int>(id);
            } else {
                subtitles.append(entry);
                if (selected)
                    activeS = static_cast<int>(id);
            }
        }
    }
    if (audioTracks)
        *audioTracks = audio;
    if (subtitleTracks)
        *subtitleTracks = subtitles;
    if (activeAudio)
        *activeAudio = activeA;
    if (activeSubtitle)
        *activeSubtitle = activeS;
}

void PlayerController::togglePlayPause()
{
    if (!m_mpv || !m_open || !m_errorMessage.isEmpty() || m_pendingAutoRetry)
        return;
    int pauseFlag = m_paused ? 0 : 1;
    m_api.setProperty(m_mpv, "pause", MPV_FORMAT_FLAG, &pauseFlag);
}

void PlayerController::seekTo(double seconds)
{
    if (!m_mpv || !m_open || isLive() || m_pendingAutoRetry
        || !std::isfinite(seconds))
        return;
    double target = std::max(0.0, seconds);
    if (m_duration > 0)
        target = std::min(target, m_duration);
    else
        target = std::min(target, 604800.0);
    const QByteArray arg = QByteArray::number(target, 'f', 3);
    const char *args[] = {"seek", arg.constData(), "absolute+exact", nullptr};
    if (m_api.command(m_mpv, args) >= 0) {
        m_position = target;
        emit positionChanged();
        updateAutoNext();
    }
}

void PlayerController::seekRelative(double deltaSeconds)
{
    if (isLive())
        return;
    seekTo(m_position + deltaSeconds);
}

void PlayerController::seekToPercent(double percent)
{
    if (isLive() || m_duration <= 0 || std::isnan(percent))
        return;
    seekTo(m_duration * std::clamp(percent, 0.0, 100.0) / 100.0);
}

void PlayerController::acceptResume()
{
    if (!m_resumePromptTime)
        return;
    const double target = HistoryStore::resumeSeekTarget(*m_resumePromptTime, m_duration);
    m_resumePromptTime.reset();
    emit stateChanged();
    if (!std::isfinite(target) || target <= 0)
        return;
    if (m_started)
        seekTo(target);
    else
        m_pendingSeek = target;
}

void PlayerController::dismissResume()
{
    m_resumePromptTime.reset();
    emit stateChanged();
}

void PlayerController::playNextEpisodeNow()
{
    const int next =
        nextEpisodeIndex(m_context.seasonEpisodes, m_context.episodeIndex);
    if (next < 0 || m_autoNextCancelled)
        return;
    m_autoNextTriggered = true;
    PlaybackContext context = m_context;
    const EpisodeInfo &episode = context.seasonEpisodes.at(next);
    context.title = episode.title;
    context.subtitle = QStringLiteral("%1 • Stagione %2")
                           .arg(context.seriesName, episode.seasonNum);
    context.contentId = episode.id;
    context.seasonNum = episode.seasonNum;
    context.episodeNum = episode.episodeNum;
    context.containerExtension = episode.containerExtension;
    context.streamUrl = episode.streamUrl;
    context.episodeIndex = next;
    context.historyKey = HistoryStore::episodeKey(context.seriesId, episode.id);
    openContext(context, std::nullopt);
}

void PlayerController::cancelAutoNext()
{
    m_autoNextCancelled = true;
    m_autoNextRemaining = -1;
    emit stateChanged();
}

void PlayerController::setAudioTrack(int id)
{
    if (!m_mpv || !m_open || id < 0)
        return;
    m_api.setPropertyString(m_mpv, "aid", QByteArray::number(id).constData());
    m_activeAudioTrack = id;
    for (QVariant &track : m_audioTracks) {
        QVariantMap map = track.toMap();
        map.insert(QStringLiteral("selected"),
                   map.value(QStringLiteral("id")).toInt() == id);
        track = map;
    }
    emit tracksChanged();
}

void PlayerController::setSubtitleTrack(int id)
{
    setSubtitleTrackInternal(id, true);
}

void PlayerController::applySubtitleDefault()
{
    if (!m_open || m_subtitleDefaultApplied || m_subtitleTracks.isEmpty())
        return;
    m_subtitleDefaultApplied = true;
    if (m_manualSubtitleTrack) {
        const int manual = *m_manualSubtitleTrack;
        if (manual < 0) {
            setSubtitleTrackInternal(-1, false);
            return;
        }
        for (const QVariant &track : m_subtitleTracks) {
            if (track.toMap().value(QStringLiteral("id")).toInt() == manual) {
                setSubtitleTrackInternal(manual, false);
                return;
            }
        }
    }
    setSubtitleTrackInternal(
        chooseSubtitleTrack(m_subtitleTracks, m_subtitlesOnByDefault,
                            m_subtitleLanguage),
        false);
}

void PlayerController::setSubtitleTrackInternal(int id, bool manual)
{
    if (!m_mpv || !m_open)
        return;
    if (manual) {
        m_manualSubtitleTrack = id;
        m_subtitleDefaultApplied = true;
    }
    m_api.setPropertyString(m_mpv, "sid",
                            id < 0 ? "no" : QByteArray::number(id).constData());
    m_activeSubtitleTrack = id;
    for (QVariant &track : m_subtitleTracks) {
        QVariantMap map = track.toMap();
        map.insert(QStringLiteral("selected"),
                   map.value(QStringLiteral("id")).toInt() == id);
        track = map;
    }
    emit tracksChanged();
}

void PlayerController::cycleSubtitles()
{
    if (m_subtitleTracks.isEmpty())
        return;
    if (m_activeSubtitleTrack < 0) {
        setSubtitleTrack(
            m_subtitleTracks.first().toMap().value(QStringLiteral("id")).toInt());
        return;
    }
    for (int i = 0; i < m_subtitleTracks.size(); ++i) {
        if (m_subtitleTracks.at(i).toMap().value(QStringLiteral("id")).toInt()
            == m_activeSubtitleTrack) {
            if (i + 1 < m_subtitleTracks.size())
                setSubtitleTrack(m_subtitleTracks.at(i + 1)
                                     .toMap()
                                     .value(QStringLiteral("id"))
                                     .toInt());
            else
                setSubtitleTrack(-1);
            return;
        }
    }
    setSubtitleTrack(
        m_subtitleTracks.first().toMap().value(QStringLiteral("id")).toInt());
}

void PlayerController::setPlaybackSpeed(double speed)
{
    if (std::isnan(speed))
        return;
    m_playbackSpeed = std::clamp(speed, 0.5, 2.0);
    if (m_mpv) {
        double value = m_playbackSpeed;
        m_api.setProperty(m_mpv, "speed", MPV_FORMAT_DOUBLE, &value);
    }
    emit stateChanged();
}

QString PlayerController::cycleVideoFit()
{
    QString label;
    if (m_videoFit == QStringLiteral("contain")) {
        m_videoFit = QStringLiteral("cover");
        label = QStringLiteral("Riempi (Zoom)");
    } else if (m_videoFit == QStringLiteral("cover")) {
        m_videoFit = QStringLiteral("fill");
        label = QStringLiteral("Allunga (100%)");
    } else {
        m_videoFit = QStringLiteral("contain");
        label = QStringLiteral("Originale (Adatta)");
    }
    if (m_mpv) {
        double panscan = m_videoFit == QStringLiteral("cover") ? 1.0 : 0.0;
        m_api.setProperty(m_mpv, "panscan", MPV_FORMAT_DOUBLE, &panscan);
        int keepAspect = m_videoFit == QStringLiteral("fill") ? 0 : 1;
        m_api.setProperty(m_mpv, "keepaspect", MPV_FORMAT_FLAG, &keepAspect);
    }
    emit stateChanged();
    return label;
}

void PlayerController::setVolume(double volume)
{
    if (std::isnan(volume))
        return;
    m_volume = std::clamp(volume, 0.0, 1.0);
    if (m_volume > 0)
        m_muted = false;
    QSettings settings;
    settings.setValue(QStringLiteral("player/volume"), m_volume);
    settings.setValue(QStringLiteral("player/muted"), m_muted);
    applyVolumeToMpv();
    emit volumeChanged();
    emit mutedChanged();
    emit stateChanged();
}

void PlayerController::adjustVolume(double delta)
{
    setVolume(m_volume + delta);
}

void PlayerController::toggleMute()
{
    m_muted = !m_muted;
    QSettings settings;
    settings.setValue(QStringLiteral("player/muted"), m_muted);
    applyVolumeToMpv();
    emit mutedChanged();
    emit stateChanged();
}

void PlayerController::applyVolumeToMpv()
{
    if (!m_mpv)
        return;
    double volume = m_volume * 100.0;
    m_api.setProperty(m_mpv, "volume", MPV_FORMAT_DOUBLE, &volume);
    int muteFlag = m_muted ? 1 : 0;
    m_api.setProperty(m_mpv, "mute", MPV_FORMAT_FLAG, &muteFlag);
}

void PlayerController::returnToLive()
{
    if (!m_mpv || !m_open || !isLive())
        return;
    pollPlayback();
    if (m_liveEdge && std::isfinite(*m_liveEdge)) {
        const QByteArray target =
            QByteArray::number(std::max(0.0, *m_liveEdge - 1.0), 'f', 3);
        const char *args[] = {"seek", target.constData(), "absolute+exact", nullptr};
        if (m_api.command(m_mpv, args) >= 0) {
            int pauseFlag = 0;
            m_api.setProperty(m_mpv, "pause", MPV_FORMAT_FLAG, &pauseFlag);
            m_behindSeconds = 0;
            emit stateChanged();
            return;
        }
    }
    startPlayback();
    emit stateChanged();
}

void PlayerController::retry()
{
    if (!m_open || m_currentUrl.isEmpty())
        return;
    m_retryTimer.stop();
    m_pendingAutoRetry = false;
    m_reconnectAttempt = 0;
    m_liveFallbackUsed = false;
    m_pendingLiveFallback = false;
    if (isLive() && m_context.account.accountType != QStringLiteral("m3u")
        && m_context.streamUrl.trimmed().isEmpty()) {
        CatalogItem item;
        item.id = m_context.contentId;
        item.name = m_context.title;
        m_currentUrl = buildLiveUrl(m_context.account, item,
                                    m_liveStreamFormat, false);
        m_liveFormatUsed = m_liveStreamFormat == QStringLiteral("hls")
            ? QStringLiteral("m3u8") : QStringLiteral("ts");
    }
    if (!isLive() && m_position > 0)
        m_pendingSeek = m_position;
    m_resumePromptTime.reset();
    startPlayback();
    emit stateChanged();
}

void PlayerController::close()
{
    if (m_open && !isLive())
        saveProgress();
    m_pollTimer.stop();
    m_retryTimer.stop();
    m_startupTimer.stop();
    ++m_loadGeneration;
    m_open = false;
    m_currentLiveItem.reset();
    m_liveOpenedEmitted = false;
    m_miniPlayer = false;
    m_zapList.clear();
    m_currentCategoryId.clear();
    m_pendingLoad = false;
    resetPlaybackState();
    updateKeepAwake();
    m_currentUrl.clear();
    m_context = PlaybackContext{};
    m_context.type = QStringLiteral("live");
    if (m_mpv) {
        const char *args[] = {"stop", nullptr};
        m_api.command(m_mpv, args);
    }
    emit stateChanged();
}

void PlayerController::setError(const QString &message)
{
    m_errorMessage = message;
    updateKeepAwake();
    m_startupTimer.stop();
    m_pollTimer.stop();
    m_miniPlayer = false;
    // Registro diagnostica: solo messaggi già sanificati, mai URL.
    QString clean = message;
    clean.remove(m_currentUrl);
    clean = XtreamClient::sanitizeDetail(clean.simplified());
    if (!clean.isEmpty()
        && (m_diagnosticsErrors.isEmpty()
            || m_diagnosticsErrors.last() != clean)) {
        m_diagnosticsErrors.append(clean);
        while (m_diagnosticsErrors.size() > 10)
            m_diagnosticsErrors.removeFirst();
        emit diagnosticsChanged();
    }
}

bool PlayerController::scheduleReconnect(bool liveFallback)
{
    if (m_reconnectAttempt >= kMaxReconnectAttempts
        || m_currentUrl.isEmpty() || !m_open || m_pendingAutoRetry)
        return false;
    ++m_reconnectAttempt;
    ++m_autoRetries;
    m_pendingAutoRetry = true;
    m_pendingLiveFallback = liveFallback;
    if (liveFallback)
        m_liveFallbackUsed = true;
    m_retryGeneration = m_loadGeneration;
    m_started = false;
    m_stableSinceMs = -1;
    m_startupTimer.stop();
    setBuffering(true);
    m_retryTimer.setInterval(reconnectDelayMs(m_reconnectAttempt));
    m_retryTimer.start();
    m_pollTimer.start();
    emit stateChanged();
    return true;
}

bool PlayerController::scheduleLiveFallback()
{
    if (!isLive() || m_currentUrl.isEmpty() || !m_open
        || !shouldUseLiveFallback(m_liveStreamFormat,
                                  m_context.account.accountType,
                                  m_context.streamUrl, m_started,
                                  m_liveFallbackUsed))
        return false;
    return scheduleReconnect(true);
}

void PlayerController::cancelReconnect()
{
    if (!m_pendingAutoRetry)
        return;
    m_retryTimer.stop();
    m_pendingAutoRetry = false;
    m_pendingLiveFallback = false;
    setBuffering(false);
    setError(QStringLiteral("Riconnessione annullata.\n"
                            "Premi Riprova per tentare di nuovo."));
    emit stateChanged();
}

void PlayerController::handleTerminalError(const QString &message)
{
    if (m_pendingAutoRetry)
        return;
    QString clean = message;
    clean.remove(m_currentUrl);
    clean = XtreamClient::sanitizeDetail(clean.simplified());
    if (!clean.isEmpty()
        && (m_diagnosticsErrors.isEmpty()
            || m_diagnosticsErrors.last() != clean)) {
        m_diagnosticsErrors.append(clean);
        while (m_diagnosticsErrors.size() > 10)
            m_diagnosticsErrors.removeFirst();
        emit diagnosticsChanged();
    }
    if (scheduleLiveFallback())
        return;
    if (scheduleReconnect())
        return;
    if (m_reconnectAttempt >= kMaxReconnectAttempts) {
        setError(message
                 + QStringLiteral("\nRiconnessione non riuscita dopo %1 "
                                  "tentativi.")
                       .arg(kMaxReconnectAttempts));
        return;
    }
    setError(message);
}

int PlayerController::evaluateWatchdog(WatchdogState *state, qint64 nowMs,
                                       bool paused, bool buffering,
                                       bool switching, bool ended,
                                       double position)
{
    if (!state)
        return 0;
    if (!std::isfinite(position)) {
        state->stallStartedAt = -1;
        state->stallCounted = false;
        return 0;
    }
    if (switching) {
        state->stallStartedAt = -1;
        state->stallCounted = false;
        state->lastPosition = position;
        return 0;
    }
    if (paused || ended) {
        state->stallStartedAt = -1;
        state->stallCounted = false;
        state->recoveries = 0;
        state->lastRecoveryAt = -1;
        state->lastPosition = position;
        return 0;
    }
    if (position < state->lastPosition - 1.0) {
        state->lastPosition = position;
        state->stallStartedAt = -1;
        state->stallCounted = false;
        return 0;
    }
    if (position > state->lastPosition + 0.05) {
        state->lastPosition = position;
        state->stallStartedAt = -1;
        state->stallCounted = false;
        state->recoveries = 0;
        state->lastRecoveryAt = -1;
        return 0;
    }
    if (buffering) {
        state->stallStartedAt = -1;
        state->stallCounted = false;
        return 0;
    }
    if (state->stallStartedAt < 0) {
        state->stallStartedAt = nowMs;
        return 0;
    }
    if (nowMs - state->stallStartedAt < kStallThresholdMs)
        return 0;
    if (!state->stallCounted) {
        ++state->stallsDetected;
        state->stallCounted = true;
    }
    if (state->recoveries == 0)
        return 1;
    if (state->recoveries >= 1 && state->lastRecoveryAt >= 0
        && nowMs - state->lastRecoveryAt >= kStallThresholdMs)
        return 2;
    return 0;
}

void PlayerController::watchdogOnRecovery(WatchdogState *state, qint64 nowMs)
{
    if (!state)
        return;
    ++state->recoveries;
    state->lastRecoveryAt = nowMs;
    state->stallStartedAt = nowMs;
}

void PlayerController::checkWatchdog(double position, bool havePosition)
{
    if (!m_open || m_pendingAutoRetry)
        return;
    if (!isLive() && m_duration > 0 && position >= m_duration - 2.0)
        return;
    const qint64 now = QDateTime::currentMSecsSinceEpoch();
    const bool switching = !m_started || m_pendingLoad || m_pendingAutoRetry;
    const int action = evaluateWatchdog(&m_watchdog, now, m_paused, m_buffering,
                                        switching || !havePosition,
                                        !m_errorMessage.isEmpty(), position);
    if (action == 0)
        return;
    watchdogOnRecovery(&m_watchdog, now);
    if (!scheduleReconnect()) {
        setBuffering(false);
        setError(QStringLiteral("Lo stream si è interrotto.\n"
                                "Riconnessione non riuscita dopo %1 tentativi.")
                     .arg(kMaxReconnectAttempts));
        emit stateChanged();
    }
}

// Valori reali libmpv, mai inventati: ciò che mpv non espone è
// dichiarato "Non disponibile". Nel report non finiscono mai URL,
// host con credenziali o password: solo motore, stato e misure.

QString PlayerController::mpvStringProperty(const char *name) const
{
    if (!m_mpv)
        return {};
    char *value = nullptr;
    if (m_api.getProperty(m_mpv, name, MPV_FORMAT_STRING, &value) < 0 || !value)
        return {};
    const QString result = QString::fromUtf8(value).trimmed();
    if (m_api.free)
        m_api.free(value);
    return result;
}

bool PlayerController::mpvDoubleProperty(const char *name, double *value) const
{
    if (!m_mpv || !value)
        return false;
    double result = 0;
    if (m_api.getProperty(m_mpv, name, MPV_FORMAT_DOUBLE, &result) < 0
        || !std::isfinite(result))
        return false;
    *value = result;
    return true;
}

bool PlayerController::mpvIntProperty(const char *name, long long *value) const
{
    if (!m_mpv || !value)
        return false;
    long long result = 0;
    if (m_api.getProperty(m_mpv, name, MPV_FORMAT_INT64, &result) < 0)
        return false;
    *value = result;
    return true;
}

void PlayerController::refreshDiagnostics()
{
    QVariantList rows;
    const auto addRow = [&rows](const QString &label, const QString &value) {
        QVariantMap row;
        row.insert(QStringLiteral("label"), label);
        row.insert(QStringLiteral("value"),
                   value.isEmpty() ? QStringLiteral("Non disponibile") : value);
        rows.append(row);
    };

    const QString version = mpvStringProperty("mpv-version");
    addRow(QStringLiteral("Motore"),
           version.isEmpty() ? QStringLiteral("libmpv (versione non disponibile)")
                             : QStringLiteral("libmpv %1").arg(version));

    QString state;
    if (!m_open)
        state = QStringLiteral("Chiuso");
    else if (!m_errorMessage.isEmpty())
        state = QStringLiteral("Errore");
    else if (m_pendingAutoRetry)
        state = QStringLiteral("Riconnessione in attesa (tentativo %1 di %2)")
                    .arg(m_reconnectAttempt)
                    .arg(kMaxReconnectAttempts);
    else if (m_paused)
        state = QStringLiteral("In pausa");
    else if (m_buffering)
        state = QStringLiteral("Buffering");
    else if (m_started)
        state = QStringLiteral("In riproduzione");
    else
        state = QStringLiteral("Caricamento");
    if (m_miniPlayer)
        state += QStringLiteral(" (mini-player)");
    addRow(QStringLiteral("Stato"), state);
    addRow(QStringLiteral("Contenuto"),
           isLive() ? QStringLiteral("Canale live")
           : m_context.type == QStringLiteral("series")
               ? QStringLiteral("Serie TV")
               : QStringLiteral("Film"));
    addRow(QStringLiteral("Titolo"), m_context.title);
    if (isLive()) {
        QString formatText;
        if (m_liveFormatUsed == QStringLiteral("m3u8"))
            formatText = QStringLiteral("HLS (.m3u8)");
        else if (m_liveFormatUsed == QStringLiteral("ts"))
            formatText = QStringLiteral("MPEG-TS (.ts)");
        else
            formatText = QStringLiteral("Da playlist M3U");
        if (m_liveFormatUsed == QStringLiteral("m3u8")
            && m_liveStreamFormat == QStringLiteral("auto"))
            formatText += QStringLiteral(" · fallback Automatico");
        else if (!m_liveFormatUsed.isEmpty())
            formatText += m_liveStreamFormat == QStringLiteral("auto")
                ? QStringLiteral(" · Automatico")
                : QStringLiteral(" · impostazione manuale");
        addRow(QStringLiteral("Formato stream"), formatText);
    }

    long long width = 0;
    long long height = 0;
    if (mpvIntProperty("width", &width) && mpvIntProperty("height", &height)
        && width > 0 && height > 0)
        addRow(QStringLiteral("Risoluzione"),
               QStringLiteral("%1×%2").arg(width).arg(height));
    else
        addRow(QStringLiteral("Risoluzione"), QString());

    addRow(QStringLiteral("Codec video"),
           mpvStringProperty("video-codec").section(QStringLiteral(" / "), 0, 0));
    addRow(QStringLiteral("Codec audio"), mpvStringProperty("audio-codec"));

    const QString hwdec = mpvStringProperty("hwdec-current");
    addRow(QStringLiteral("Decodifica"),
           hwdec.isEmpty() || hwdec == QStringLiteral("no")
               ? QStringLiteral("Software")
               : QStringLiteral("Hardware (%1)").arg(hwdec));

    double bitrate = 0;
    addRow(QStringLiteral("Bitrate video"),
           mpvDoubleProperty("video-bitrate", &bitrate)
               ? formatBitrate(bitrate)
               : QStringLiteral("Non disponibile"));
    addRow(QStringLiteral("Bitrate audio"),
           mpvDoubleProperty("audio-bitrate", &bitrate)
               ? formatBitrate(bitrate)
               : QStringLiteral("Non disponibile"));

    long long cacheState = -1;
    double cacheDuration = -1;
    QString bufferText;
    if (mpvIntProperty("cache-buffering-state", &cacheState) && cacheState >= 0)
        bufferText = QStringLiteral("%1%").arg(cacheState);
    if (mpvDoubleProperty("demuxer-cache-duration", &cacheDuration)
        && cacheDuration >= 0) {
        if (!bufferText.isEmpty())
            bufferText += QStringLiteral(" · ");
        bufferText += QStringLiteral("%1 s in cache")
                          .arg(cacheDuration, 0, 'f', 1);
    }
    addRow(QStringLiteral("Buffer"), bufferText);

    long long dropped = -1;
    long long decoderDropped = -1;
    QString droppedText;
    if (mpvIntProperty("frame-drop-count", &dropped) && dropped >= 0) {
        droppedText = QString::number(dropped);
        if (mpvIntProperty("decoder-frame-drop-count", &decoderDropped)
            && decoderDropped > 0)
            droppedText += QStringLiteral(" (decoder %1)").arg(decoderDropped);
    }
    addRow(QStringLiteral("Frame persi"), droppedText);

    long long totalFrames = -1;
    if (mpvIntProperty("estimated-frame-count", &totalFrames) && totalFrames > 0)
        addRow(QStringLiteral("Frame totali (stima)"),
               QString::number(totalFrames));
    else
        addRow(QStringLiteral("Frame totali (stima)"), QString());
    if (dropped >= 0 && totalFrames > 0)
        addRow(QStringLiteral("Rapporto frame persi"),
               QStringLiteral("%1%")
                   .arg(100.0 * dropped / totalFrames, 0, 'f', 2));
    else
        addRow(QStringLiteral("Rapporto frame persi"), QString());

    addRow(QStringLiteral("Avvio"),
           m_startupMs >= 0
               ? QStringLiteral("%1 sec").arg(m_startupMs / 1000.0, 0, 'f', 2)
               : QStringLiteral("Non disponibile"));
    qint64 bufferingMs = m_bufferingTimeMs;
    if (m_bufferingTimerRunning)
        bufferingMs += m_bufferingTimer.elapsed();
    addRow(QStringLiteral("Buffering"),
           QStringLiteral("%1 eventi").arg(m_bufferingEvents));
    addRow(QStringLiteral("Tempo buffering"),
           QStringLiteral("%1 sec").arg(bufferingMs / 1000.0, 0, 'f', 1));
    addRow(QStringLiteral("Tentativi di riconnessione"), QString::number(m_autoRetries));
    addRow(QStringLiteral("Stalli rilevati"),
           QString::number(m_watchdog.stallsDetected));
    addRow(QStringLiteral("Recuperi watchdog"),
           QString::number(m_watchdog.recoveries));
    addRow(QStringLiteral("Velocità"),
           QStringLiteral("%1x").arg(m_playbackSpeed, 0, 'g', 3));
    addRow(QStringLiteral("Volume"),
           m_muted ? QStringLiteral("Muto")
                   : QStringLiteral("%1%")
                         .arg(qRound(clampFinite(m_volume, 0.0, 1.0, 1.0)
                                     * 100)));

    m_diagnosticsRows = rows;
    emit diagnosticsChanged();
}

QString PlayerController::diagnosticsReportText()
{
    refreshDiagnostics();
    QStringList lines;
    lines << QStringLiteral("Streamix — Diagnostica player");
    lines << QStringLiteral("Il report non include indirizzi del flusso né credenziali.");
    lines << QString();
    for (const QVariant &entry : m_diagnosticsRows) {
        const QVariantMap row = entry.toMap();
        lines << QStringLiteral("%1: %2")
                     .arg(row.value(QStringLiteral("label")).toString(),
                          row.value(QStringLiteral("value")).toString());
    }
    lines << QString();
    lines << QStringLiteral("Errori registrati:");
    if (m_diagnosticsErrors.isEmpty())
        lines << QStringLiteral("Nessun errore registrato in questa sessione.");
    else
        for (const QString &error : m_diagnosticsErrors)
            lines << QStringLiteral("- %1").arg(error);
    QString report = lines.join(QLatin1Char('\n'));
    // Difesa in profondità: l'URL corrente non deve mai uscire.
    if (!m_currentUrl.isEmpty())
        report.remove(m_currentUrl);
    return report;
}

bool PlayerController::copyDiagnosticsReport()
{
    QClipboard *clipboard = QGuiApplication::clipboard();
    if (!clipboard)
        return false;
    const QString report = diagnosticsReportText();
    clipboard->setText(report);
    return clipboard->text() == report;
}
