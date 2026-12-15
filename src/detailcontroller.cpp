#include "detailcontroller.h"
#include "appversion.h"

#include "xtreamclient.h"

#include <QCryptographicHash>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonValue>
#include <QNetworkReply>
#include <QNetworkRequest>
#include <QUrl>
#include <QUrlQuery>

#include <algorithm>

namespace {

constexpr int kDetailTimeoutMs = 15000;

QString fieldToString(const QJsonValue &value)
{
    if (value.isString())
        return value.toString().trimmed();
    if (value.isDouble()) {
        const double number = value.toDouble();
        if (number == static_cast<double>(static_cast<qint64>(number)))
            return QString::number(static_cast<qint64>(number));
        return QString::number(number);
    }
    return {};
}

QString firstText(const QJsonObject &obj, std::initializer_list<const char *> keys)
{
    for (const char *key : keys) {
        const QString text = fieldToString(obj.value(QLatin1String(key)));
        if (!text.isEmpty())
            return text;
    }
    return {};
}

QString backdropText(const QJsonValue &value)
{
    if (value.isArray()) {
        const QJsonArray array = value.toArray();
        return array.isEmpty() ? QString() : fieldToString(array.first());
    }
    return fieldToString(value);
}

QString ratingDetailText(const QJsonObject &info, const CatalogItem &item)
{
    QString rating = firstText(info, {"rating", "rating_5based"});
    if (rating.isEmpty() || rating == QStringLiteral("0")
        || rating == QStringLiteral("0.0"))
        return item.ratingText;
    return rating.left(4);
}

QString durationDetailText(const QJsonObject &info)
{
    const QString duration = firstText(info, {"duration"});
    if (!duration.isEmpty())
        return duration;
    const double secs = info.value(QStringLiteral("duration_secs")).toDouble();
    if (secs > 0) {
        const int totalMinutes = static_cast<int>(secs / 60.0);
        if (totalMinutes >= 60)
            return QStringLiteral("%1 h %2 min")
                .arg(totalMinutes / 60)
                .arg(totalMinutes % 60, 2, 10, QLatin1Char('0'));
        return QStringLiteral("%1 min").arg(std::max(1, totalMinutes));
    }
    return {};
}

QString cleanExtension(const QString &extension)
{
    QString clean = extension.trimmed().toLower();
    while (clean.startsWith(QLatin1Char('.')))
        clean.remove(0, 1);
    return clean;
}

bool seasonLess(const QString &a, const QString &b)
{
    bool okA = false;
    bool okB = false;
    const double numA = a.toDouble(&okA);
    const double numB = b.toDouble(&okB);
    if (okA && okB)
        return numA < numB;
    return QString::compare(a, b, Qt::CaseInsensitive) < 0;
}

bool episodeLess(const EpisodeInfo &a, const EpisodeInfo &b)
{
    bool okA = false;
    bool okB = false;
    const double numA = a.episodeNum.toDouble(&okA);
    const double numB = b.episodeNum.toDouble(&okB);
    if (okA && okB)
        return numA < numB;
    return QString::compare(a.episodeNum, b.episodeNum, Qt::CaseInsensitive) < 0;
}

}

SeasonModel::SeasonModel(QObject *parent)
    : QAbstractListModel(parent)
{
}

int SeasonModel::rowCount(const QModelIndex &parent) const
{
    return parent.isValid() ? 0 : m_seasons.size();
}

QVariant SeasonModel::data(const QModelIndex &index, int role) const
{
    if (!index.isValid() || index.row() < 0 || index.row() >= m_seasons.size())
        return {};
    const SeasonInfo &season = m_seasons.at(index.row());
    switch (role) {
    case NumberRole:
        return season.number;
    case NameRole:
        return season.name;
    default:
        return {};
    }
}

QHash<int, QByteArray> SeasonModel::roleNames() const
{
    return {{NumberRole, "seasonNumber"}, {NameRole, "name"}};
}

void SeasonModel::setSeasons(QVector<SeasonInfo> seasons)
{
    beginResetModel();
    m_seasons = std::move(seasons);
    endResetModel();
}

void SeasonModel::clear()
{
    setSeasons({});
}

EpisodeModel::EpisodeModel(QObject *parent)
    : QAbstractListModel(parent)
{
}

int EpisodeModel::rowCount(const QModelIndex &parent) const
{
    return parent.isValid() ? 0 : m_episodes.size();
}

QVariant EpisodeModel::data(const QModelIndex &index, int role) const
{
    if (!index.isValid() || index.row() < 0 || index.row() >= m_episodes.size())
        return {};
    const EpisodeInfo &episode = m_episodes.at(index.row());
    switch (role) {
    case EpisodeNumRole:
        return episode.episodeNum;
    case TitleRole:
        return episode.title;
    case DurationTextRole:
        return episode.durationText;
    case PlotRole:
        return episode.plot;
    default:
        return {};
    }
}

QHash<int, QByteArray> EpisodeModel::roleNames() const
{
    return {{EpisodeNumRole, "episodeNum"},
            {TitleRole, "title"},
            {DurationTextRole, "durationText"},
            {PlotRole, "plot"}};
}

void EpisodeModel::setEpisodes(QVector<EpisodeInfo> episodes)
{
    beginResetModel();
    m_episodes = std::move(episodes);
    endResetModel();
}

void EpisodeModel::clear()
{
    setEpisodes({});
}

DetailController::DetailController(HistoryStore *history, QObject *parent)
    : QObject(parent)
    , m_history(history)
{
}

DetailInfo DetailController::infoFromCatalog(const CatalogItem &item, bool isSeries)
{
    DetailInfo info;
    info.title = item.name;
    info.coverUrl = item.iconUrl;
    info.genre = isSeries ? item.subtitle : QString();
    info.ratingText = item.ratingText;
    return info;
}

DetailInfo DetailController::parseVodInfo(const QJsonObject &data,
                                          const CatalogItem &item)
{
    DetailInfo info = infoFromCatalog(item, false);
    const QJsonObject movieInfo = data.value(QStringLiteral("info")).toObject();
    const QJsonObject movieData = data.value(QStringLiteral("movie_data")).toObject();
    if (movieInfo.isEmpty() && movieData.isEmpty())
        return info;

    const QString name = firstText(movieInfo, {"name"});
    if (!name.isEmpty())
        info.title = name;
    else if (const QString dataName = firstText(movieData, {"name"}); !dataName.isEmpty())
        info.title = dataName;

    info.coverUrl = firstText(movieInfo, {"movie_image", "cover_big", "stream_icon"});
    if (info.coverUrl.isEmpty())
        info.coverUrl = firstText(movieData, {"stream_icon"});
    if (info.coverUrl.isEmpty())
        info.coverUrl = item.iconUrl;

    info.backdropUrl = backdropText(movieInfo.value(QStringLiteral("backdrop_path")));
    if (info.backdropUrl.isEmpty())
        info.backdropUrl = backdropText(movieInfo.value(QStringLiteral("backdrop")));
    if (info.backdropUrl.isEmpty())
        info.backdropUrl = backdropText(movieData.value(QStringLiteral("backdrop_path")));
    if (info.backdropUrl.isEmpty())
        info.backdropUrl = backdropText(movieData.value(QStringLiteral("backdrop")));

    info.plot = firstText(movieInfo, {"plot", "description"});
    info.genre = firstText(movieInfo, {"genre"});
    info.ratingText = ratingDetailText(movieInfo, item);
    info.director = firstText(movieInfo, {"director"});
    info.cast = firstText(movieInfo, {"cast"});
    const QString release = firstText(movieInfo, {"releaseDate", "releasedate", "release_date"});
    info.releaseYear = release.left(4);
    info.durationText = durationDetailText(movieInfo);
    return info;
}

DetailInfo DetailController::parseSeriesInfo(
    const QJsonObject &data, const CatalogItem &item, QVector<SeasonInfo> *seasons,
    QMap<QString, QVector<EpisodeInfo>> *episodes)
{
    DetailInfo info = infoFromCatalog(item, true);
    const QJsonObject seriesInfo = data.value(QStringLiteral("info")).toObject();
    if (const QString name = firstText(seriesInfo, {"name"}); !name.isEmpty())
        info.title = name;
    if (const QString cover = firstText(seriesInfo, {"cover"}); !cover.isEmpty())
        info.coverUrl = cover;
    info.plot = firstText(seriesInfo, {"plot", "description"});
    if (const QString genre = firstText(seriesInfo, {"genre"}); !genre.isEmpty())
        info.genre = genre;
    info.ratingText = ratingDetailText(seriesInfo, item);
    info.director = firstText(seriesInfo, {"director"});
    info.cast = firstText(seriesInfo, {"cast"});
    const QString release = firstText(seriesInfo, {"releaseDate", "releasedate", "release_date"});
    info.releaseYear = release.left(4);

    QMap<QString, QVector<EpisodeInfo>> bySeason;
    const QJsonObject episodesObj = data.value(QStringLiteral("episodes")).toObject();
    for (auto it = episodesObj.constBegin(); it != episodesObj.constEnd(); ++it) {
        QVector<EpisodeInfo> list;
        for (const QJsonValue &value : it.value().toArray()) {
            if (!value.isObject())
                continue;
            const QJsonObject obj = value.toObject();
            EpisodeInfo episode;
            episode.id = fieldToString(obj.value(QStringLiteral("id")));
            episode.episodeNum = fieldToString(obj.value(QStringLiteral("episode_num")));
            episode.title = firstText(obj, {"title", "name"});
            if (episode.title.isEmpty())
                episode.title = QStringLiteral("Episodio %1").arg(episode.episodeNum);
            episode.seasonNum = it.key();
            episode.containerExtension =
                cleanExtension(firstText(obj, {"container_extension"}));
            episode.streamUrl = firstText(obj, {"direct_source"});
            const QJsonObject epInfo = obj.value(QStringLiteral("info")).toObject();
            episode.durationText = durationDetailText(epInfo);
            episode.plot = firstText(epInfo, {"plot", "description"});
            if (!episode.id.isEmpty() || !episode.streamUrl.isEmpty())
                list.append(episode);
        }
        std::sort(list.begin(), list.end(), episodeLess);
        bySeason.insert(it.key(), list);
    }

    QVector<SeasonInfo> seasonList;
    for (const QJsonValue &value : data.value(QStringLiteral("seasons")).toArray()) {
        if (!value.isObject())
            continue;
        const QJsonObject obj = value.toObject();
        SeasonInfo season;
        season.number = fieldToString(obj.value(QStringLiteral("season_number")));
        if (season.number.isEmpty())
            season.number = fieldToString(obj.value(QStringLiteral("id")));
        if (season.number.isEmpty())
            continue;
        season.name = firstText(obj, {"name"});
        if (season.name.isEmpty())
            season.name = QStringLiteral("Stagione %1").arg(season.number);
        seasonList.append(season);
    }
    if (seasonList.isEmpty()) {
        QStringList keys = bySeason.keys();
        std::sort(keys.begin(), keys.end(), [](const QString &a, const QString &b) {
            bool okA = false;
            bool okB = false;
            const double numA = a.toDouble(&okA);
            const double numB = b.toDouble(&okB);
            if (okA && okB)
                return numA < numB;
            return a < b;
        });
        for (const QString &key : keys)
            seasonList.append({key, QStringLiteral("Stagione %1").arg(key)});
    }

    if (seasons)
        *seasons = seasonList;
    if (episodes)
        *episodes = bySeason;
    return info;
}

QString DetailController::historyKeyForItem(const Account &account,
                                            const CatalogItem &item,
                                            const QString &type)
{
    if (account.accountType == QStringLiteral("m3u")) {
        // L'id M3U è per indice di playlist (instabile se l'ordine
        // cambia): chiave dall'hash dell'URL, mai l'URL salvato.
        const QString hash = QString::fromLatin1(
            QCryptographicHash::hash(item.streamUrl.toUtf8(), QCryptographicHash::Sha256)
                .toHex());
        return (type == QStringLiteral("series") ? QStringLiteral("series:m3u:")
                                                 : QStringLiteral("vod:m3u:"))
            + hash;
    }
    return type == QStringLiteral("series") ? HistoryStore::seriesItemKey(item.id)
                                            : HistoryStore::vodKey(item.id);
}

PlaybackContext DetailController::filmContext(const Account &account,
                                              const CatalogItem &item)
{
    PlaybackContext context;
    context.account = account;
    context.type = QStringLiteral("vod");
    context.title = item.name;
    context.contentId = item.id;
    context.containerExtension = cleanExtension(item.containerExtension);
    context.streamUrl = item.streamUrl;
    context.historyKey = historyKeyForItem(account, item, QStringLiteral("vod"));
    return context;
}

PlaybackContext DetailController::episodeContext(
    const Account &account, const CatalogItem &seriesItem, const QString &seriesTitle,
    const QVector<EpisodeInfo> &seasonEpisodes, int episodeIndex)
{
    PlaybackContext context;
    context.account = account;
    context.type = QStringLiteral("series");
    context.seriesId = seriesItem.id;
    context.seriesName = seriesTitle;
    context.seasonEpisodes = seasonEpisodes;
    context.episodeIndex = episodeIndex;
    if (episodeIndex >= 0 && episodeIndex < seasonEpisodes.size()) {
        const EpisodeInfo &episode = seasonEpisodes.at(episodeIndex);
        context.title = episode.title;
        context.subtitle = QStringLiteral("%1 • Stagione %2")
                               .arg(seriesTitle, episode.seasonNum);
        context.contentId = episode.id;
        context.seasonNum = episode.seasonNum;
        context.episodeNum = episode.episodeNum;
        context.containerExtension = cleanExtension(episode.containerExtension);
        context.streamUrl = episode.streamUrl;
        context.historyKey = HistoryStore::episodeKey(seriesItem.id, episode.id);
    }
    return context;
}

PlaybackContext DetailController::m3uSeriesContext(const Account &account,
                                                   const CatalogItem &item)
{
    PlaybackContext context;
    context.account = account;
    context.type = QStringLiteral("series");
    context.title = item.name;
    context.subtitle = item.subtitle;
    context.contentId = item.id;
    context.seriesName = item.name;
    context.containerExtension = cleanExtension(item.containerExtension);
    context.streamUrl = item.streamUrl;
    context.historyKey = historyKeyForItem(account, item, QStringLiteral("series"));
    return context;
}

void DetailController::openDetail(const Account &account, const CatalogItem &item,
                                  const QString &type)
{
    ++m_generation;
    m_open = true;
    m_type = type;
    m_account = account;
    m_item = item;
    m_errorMessage.clear();
    m_seasons.clear();
    m_episodesBySeason.clear();
    m_currentEpisodes.clear();
    m_selectedSeason.clear();
    m_seasonModel.clear();
    m_episodeModel.clear();
    m_info = infoFromCatalog(item, isSeries());
    refreshResume();

    if (account.accountType == QStringLiteral("m3u")) {
        m_loading = false;
        emit stateChanged();
        return;
    }
    m_loading = true;
    emit stateChanged();
    fetchDetail(false, m_generation);
}

void DetailController::refreshResume()
{
    m_resumePosition.reset();
    m_resumePercent = 0;
    if (!m_history || !m_account || isSeries())
        return;
    const QString key = historyKeyForItem(*m_account, m_item, QStringLiteral("vod"));
    if (const auto entry = m_history->find(key)) {
        if (HistoryStore::isResumeValid(entry->position, entry->duration)) {
            m_resumePosition = entry->position;
            m_resumePercent = HistoryStore::percentOf(entry->position, entry->duration);
        }
    }
    emit stateChanged();
}

void DetailController::fetchDetail(bool isRetry, quint64 generation)
{
    if (!m_account)
        return;
    QUrl url(m_account->host + QStringLiteral("/player_api.php"));
    QUrlQuery query;
    query.addQueryItem(QStringLiteral("username"), m_account->username);
    query.addQueryItem(QStringLiteral("password"), m_account->password);
    query.addQueryItem(QStringLiteral("action"),
                       isSeries() ? QStringLiteral("get_series_info")
                                  : QStringLiteral("get_vod_info"));
    query.addQueryItem(isSeries() ? QStringLiteral("series_id")
                                  : QStringLiteral("vod_id"),
                       m_item.id);
    url.setQuery(query);

    QNetworkRequest request(url);
    request.setTransferTimeout(kDetailTimeoutMs);
    request.setRawHeader("Accept", "application/json");
    request.setRawHeader("User-Agent", STREAMIX_USER_AGENT);
    request.setAttribute(QNetworkRequest::RedirectPolicyAttribute,
                         QNetworkRequest::NoLessSafeRedirectPolicy);

    QNetworkReply *reply = m_network.get(request);
    connect(reply, &QNetworkReply::finished, this,
            [this, reply, isRetry, generation]() {
                reply->deleteLater();
                if (generation != m_generation || !m_open)
                    return;
                const QByteArray body = reply->isOpen() ? reply->readAll() : QByteArray();
                const int httpStatus =
                    reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();

                const bool transientError =
                    reply->error() == QNetworkReply::TimeoutError
                    || (httpStatus < 400
                        && reply->error() != QNetworkReply::NoError);
                if (transientError && !isRetry) {
                    fetchDetail(true, generation);
                    return;
                }

                m_loading = false;
                if (reply->error() == QNetworkReply::TimeoutError) {
                    m_errorMessage = QStringLiteral(
                        "Timeout richiesta (15s). Il server non risponde.");
                } else if (httpStatus >= 400) {
                    const QJsonDocument doc = QJsonDocument::fromJson(body);
                    QString title;
                    QString detail;
                    if (doc.isObject()) {
                        title = firstText(doc.object(), {"error", "message"});
                        detail = XtreamClient::sanitizeDetail(
                            doc.object().value(QStringLiteral("detail")).toString());
                    }
                    if (title.isEmpty())
                        title = QStringLiteral("Errore HTTP %1").arg(httpStatus);
                    m_errorMessage = detail.isEmpty()
                        ? title
                        : title + QLatin1Char('\n') + detail;
                } else if (reply->error() != QNetworkReply::NoError) {
                    const QString detail =
                        XtreamClient::sanitizeDetail(reply->errorString());
                    m_errorMessage =
                        QStringLiteral("Impossibile caricare i dettagli del contenuto.");
                    if (!detail.isEmpty())
                        m_errorMessage += QLatin1Char('\n') + detail;
                } else {
                    const QJsonDocument doc = QJsonDocument::fromJson(body);
                    if (!doc.isObject()) {
                        m_errorMessage = QStringLiteral(
                            "Impossibile caricare i dettagli del contenuto.");
                    } else if (isSeries()) {
                        m_info = parseSeriesInfo(doc.object(), m_item, &m_seasons,
                                                 &m_episodesBySeason);
                        applySeasons();
                    } else {
                        m_info = parseVodInfo(doc.object(), m_item);
                        const QJsonObject movieData =
                            doc.object().value(QStringLiteral("movie_data")).toObject();
                        const QString ext = cleanExtension(
                            firstText(movieData, {"container_extension"}));
                        if (!ext.isEmpty())
                            m_item.containerExtension = ext;
                        const QString direct = firstText(movieData, {"direct_source"});
                        if (!direct.isEmpty())
                            m_item.streamUrl = direct;
                    }
                }
                emit stateChanged();
            });
}

void DetailController::applySeasons()
{
    m_seasonModel.setSeasons(m_seasons);
    if (!m_seasons.isEmpty())
        selectSeason(m_seasons.first().number);
    else {
        m_selectedSeason.clear();
        m_currentEpisodes.clear();
        m_episodeModel.clear();
    }
}

void DetailController::selectSeason(const QString &seasonNumber)
{
    m_selectedSeason = seasonNumber;
    m_currentEpisodes = m_episodesBySeason.value(seasonNumber);
    m_episodeModel.setEpisodes(m_currentEpisodes);
    emit stateChanged();
}

void DetailController::setFavorite(bool favorite)
{
    if (m_isFavorite == favorite)
        return;
    m_isFavorite = favorite;
    emit stateChanged();
}

void DetailController::toggleFavorite()
{
    if (m_open && m_account)
        emit favoriteToggleRequested();
}

void DetailController::close()
{
    ++m_generation;
    m_open = false;
    m_loading = false;
    m_errorMessage.clear();
    emit stateChanged();
}

void DetailController::playFilm()
{
    if (!m_open || !m_account || isSeries())
        return;
    PlaybackContext context = filmContext(*m_account, m_item);
    context.title = m_info.title;
    emit playRequested(context, std::nullopt);
}

void DetailController::playFilmResume()
{
    if (!m_open || !m_account || isSeries() || !m_resumePosition)
        return;
    PlaybackContext context = filmContext(*m_account, m_item);
    context.title = m_info.title;
    emit playRequested(context, m_resumePosition);
}

void DetailController::playFilmRestart()
{
    if (!m_open || !m_account || isSeries())
        return;
    PlaybackContext context = filmContext(*m_account, m_item);
    context.title = m_info.title;
    emit playRequested(context, 0.0);
}

void DetailController::playEpisode(int index)
{
    if (!m_open || !m_account || !isSeries())
        return;
    if (index < 0 || index >= m_currentEpisodes.size())
        return;
    emit playRequested(
        episodeContext(*m_account, m_item, m_info.title, m_currentEpisodes, index),
        std::nullopt);
}

void DetailController::finishQuickPlay()
{
    if (!m_quickPlayLoading)
        return;
    m_quickPlayLoading = false;
    emit stateChanged();
}

void DetailController::cancelQuickPlay()
{
    ++m_quickGeneration;
    finishQuickPlay();
}

void DetailController::quickPlay(const Account &account, const CatalogItem &item,
                                 const QString &type)
{
    const quint64 generation = ++m_quickGeneration;
    finishQuickPlay();

    if (type == QStringLiteral("vod")) {
        std::optional<double> seek = 0.0;
        if (m_history) {
            const QString key = historyKeyForItem(account, item, type);
            if (const auto entry = m_history->find(key);
                entry && HistoryStore::isResumeValid(entry->position, entry->duration))
                seek = entry->position;
        }
        emit playRequested(filmContext(account, item), seek);
        return;
    }
    if (type != QStringLiteral("series"))
        return;
    if (account.accountType == QStringLiteral("m3u")) {
        std::optional<double> seek = 0.0;
        if (m_history) {
            const QString key = historyKeyForItem(account, item, type);
            if (const auto entry = m_history->find(key);
                entry && HistoryStore::isResumeValid(entry->position, entry->duration))
                seek = entry->position;
        }
        emit playRequested(m3uSeriesContext(account, item), seek);
        return;
    }

    std::optional<HistoryEntry> historyEntry;
    if (m_history) {
        for (const HistoryEntry &entry : m_history->entries()) {
            if (entry.type != QStringLiteral("series")
                || entry.seriesId != item.id || entry.contentId.isEmpty())
                continue;
            if (!historyEntry || entry.updatedAt > historyEntry->updatedAt)
                historyEntry = entry;
        }
    }
    m_quickPlayLoading = true;
    emit stateChanged();
    fetchQuickSeries(account, item, historyEntry, false, generation);
}

void DetailController::fetchQuickSeries(
    const Account &account, const CatalogItem &item,
    const std::optional<HistoryEntry> &historyEntry, bool isRetry,
    quint64 generation)
{
    const auto playFromHistory = [this, account, item, historyEntry]() {
        finishQuickPlay();
        if (!historyEntry) {
            emit noticeRequested(QStringLiteral(
                "Episodi non disponibili per questa serie. "
                "Apri i dettagli e riprova."));
            return;
        }
        PlaybackContext context;
        context.account = account;
        context.type = QStringLiteral("series");
        context.title = historyEntry->title;
        context.seriesName = historyEntry->seriesName.isEmpty()
            ? item.name : historyEntry->seriesName;
        context.subtitle = QStringLiteral("%1 • Stagione %2")
                               .arg(context.seriesName, historyEntry->seasonNum);
        context.contentId = historyEntry->contentId;
        context.seriesId = item.id;
        context.seasonNum = historyEntry->seasonNum;
        context.episodeNum = historyEntry->episodeNum;
        context.containerExtension = historyEntry->containerExtension;
        context.historyKey = historyEntry->key;
        const double seek = HistoryStore::isResumeValid(historyEntry->position,
                                                        historyEntry->duration)
            ? historyEntry->position : 0.0;
        emit playRequested(context, seek);
    };

    QUrl url(account.host + QStringLiteral("/player_api.php"));
    QUrlQuery query;
    query.addQueryItem(QStringLiteral("username"), account.username);
    query.addQueryItem(QStringLiteral("password"), account.password);
    query.addQueryItem(QStringLiteral("action"),
                       QStringLiteral("get_series_info"));
    query.addQueryItem(QStringLiteral("series_id"), item.id);
    url.setQuery(query);

    QNetworkRequest request(url);
    request.setTransferTimeout(kDetailTimeoutMs);
    request.setRawHeader("Accept", "application/json");
    request.setRawHeader("User-Agent", STREAMIX_USER_AGENT);
    request.setAttribute(QNetworkRequest::RedirectPolicyAttribute,
                         QNetworkRequest::NoLessSafeRedirectPolicy);

    QNetworkReply *reply = m_network.get(request);
    connect(reply, &QNetworkReply::finished, this,
            [this, reply, account, item, historyEntry, isRetry, generation,
             playFromHistory]() {
                reply->deleteLater();
                if (generation != m_quickGeneration)
                    return;
                const QByteArray body = reply->isOpen() ? reply->readAll() : QByteArray();
                const int httpStatus =
                    reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();
                const bool transientError =
                    reply->error() == QNetworkReply::TimeoutError
                    || (httpStatus < 400
                        && reply->error() != QNetworkReply::NoError);
                if (transientError && !isRetry) {
                    fetchQuickSeries(account, item, historyEntry, true, generation);
                    return;
                }
                if (reply->error() != QNetworkReply::NoError || httpStatus >= 400) {
                    playFromHistory();
                    return;
                }
                const QJsonDocument doc = QJsonDocument::fromJson(body);
                if (!doc.isObject()) {
                    playFromHistory();
                    return;
                }
                QVector<SeasonInfo> seasons;
                QMap<QString, QVector<EpisodeInfo>> episodesBySeason;
                const DetailInfo info = parseSeriesInfo(
                    doc.object(), item, &seasons, &episodesBySeason);

                if (historyEntry) {
                    for (auto it = episodesBySeason.constBegin();
                         it != episodesBySeason.constEnd(); ++it) {
                        const QVector<EpisodeInfo> &episodes = it.value();
                        for (int i = 0; i < episodes.size(); ++i) {
                            if (episodes.at(i).id != historyEntry->contentId)
                                continue;
                            finishQuickPlay();
                            const double seek = HistoryStore::isResumeValid(
                                historyEntry->position, historyEntry->duration)
                                ? historyEntry->position : 0.0;
                            emit playRequested(
                                episodeContext(account, item, info.title,
                                               episodes, i),
                                seek);
                            return;
                        }
                    }
                    playFromHistory();
                    return;
                }

                QStringList seasonNumbers;
                for (const SeasonInfo &season : seasons) {
                    if (!seasonNumbers.contains(season.number))
                        seasonNumbers.append(season.number);
                }
                for (auto it = episodesBySeason.constBegin();
                     it != episodesBySeason.constEnd(); ++it) {
                    if (!seasonNumbers.contains(it.key()))
                        seasonNumbers.append(it.key());
                }
                std::sort(seasonNumbers.begin(), seasonNumbers.end(), seasonLess);
                for (const QString &seasonNumber : seasonNumbers) {
                    const QVector<EpisodeInfo> episodes =
                        episodesBySeason.value(seasonNumber);
                    if (episodes.isEmpty())
                        continue;
                    finishQuickPlay();
                    emit playRequested(
                        episodeContext(account, item, info.title, episodes, 0),
                        0.0);
                    return;
                }
                finishQuickPlay();
                emit noticeRequested(QStringLiteral(
                    "Episodi non disponibili per questa serie. "
                    "Apri i dettagli e riprova."));
            });
}
