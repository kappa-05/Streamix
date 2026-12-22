#include "catalogcontroller.h"
#include "appversion.h"

#include "m3uclient.h"
#include "favoritesstore.h"
#include "xtreamclient.h"

#include <QJsonDocument>
#include <QJsonObject>
#include <QJsonValue>
#include <QNetworkReply>
#include <QNetworkRequest>
#include <QUrl>
#include <QUrlQuery>

#include <cmath>
#include <memory>

namespace {

constexpr int kCatalogTimeoutMs = 60000;
constexpr qint64 kMaxCatalogBytes = 128LL * 1024 * 1024;

const char *kCategoryActions[3] = {"get_live_categories", "get_vod_categories",
                                   "get_series_categories"};
const char *kStreamActions[3] = {"get_live_streams", "get_vod_streams", "get_series"};

QString fieldToString(const QJsonValue &value)
{
    if (value.isString())
        return value.toString().trimmed();
    if (value.isDouble()) {
        const double number = value.toDouble();
        if (!std::isfinite(number))
            return {};
        if (number >= -9223372036854775808.0
            && number < 9223372036854775808.0
            && number == std::trunc(number))
            return QString::number(static_cast<qint64>(number));
        return QString::number(number);
    }
    return {};
}

QString ratingText(const QJsonObject &obj)
{
    QJsonValue rating = obj.value(QStringLiteral("rating"));
    if (rating.isUndefined() || rating.isNull()
        || (rating.isString() && rating.toString().trimmed().isEmpty())
        || (rating.isDouble() && rating.toDouble() == 0)) {
        rating = obj.value(QStringLiteral("rating_5based"));
    }
    if (rating.isDouble()) {
        const double value = rating.toDouble();
        if (!std::isfinite(value) || value == 0)
            return {};
        return QString::number(qBound(0.0, value, 10.0), 'f', 1);
    }
    const QString text = rating.toString().trimmed();
    if (text.isEmpty() || text == QStringLiteral("0") || text == QStringLiteral("0.0"))
        return {};
    return text.left(3);
}

QString safeImageUrl(const QString &url)
{
    QString clean = url.trimmed();
    if (clean.startsWith(QStringLiteral("//")))
        clean = QStringLiteral("http:") + clean;
    const QUrl parsed(clean);
    const QString scheme = parsed.scheme().toLower();
    if ((scheme != QStringLiteral("http") && scheme != QStringLiteral("https"))
        || parsed.host().isEmpty())
        return {};
    return clean;
}

}

CategoryModel::CategoryModel(QObject *parent)
    : QAbstractListModel(parent)
{
}

int CategoryModel::rowCount(const QModelIndex &parent) const
{
    return parent.isValid() ? 0 : m_categories.size();
}

QVariant CategoryModel::data(const QModelIndex &index, int role) const
{
    if (!index.isValid() || index.row() < 0 || index.row() >= m_categories.size())
        return {};
    const CatalogCategory &category = m_categories.at(index.row());
    switch (role) {
    case CategoryIdRole:
        return category.id;
    case NameRole:
        return category.name;
    default:
        return {};
    }
}

QHash<int, QByteArray> CategoryModel::roleNames() const
{
    return {{CategoryIdRole, "categoryId"}, {NameRole, "name"}};
}

void CategoryModel::setCategories(QVector<CatalogCategory> categories)
{
    beginResetModel();
    m_categories = std::move(categories);
    endResetModel();
}

void CategoryModel::clear()
{
    setCategories({});
}

CatalogModel::CatalogModel(QObject *parent)
    : QAbstractListModel(parent)
{
}

int CatalogModel::rowCount(const QModelIndex &parent) const
{
    return parent.isValid() ? 0 : m_filtered.size();
}

QVariant CatalogModel::data(const QModelIndex &index, int role) const
{
    if (!index.isValid() || index.row() < 0 || index.row() >= m_filtered.size())
        return {};
    const CatalogItem &item = m_items.at(m_filtered.at(index.row()));
    switch (role) {
    case ItemIdRole:
        return item.id;
    case NameRole:
        return item.name;
    case IconUrlRole:
        return item.iconUrl;
    case RatingTextRole:
        return item.ratingText;
    case BadgeTextRole:
        return item.badgeText;
    case SubtitleRole:
        return item.subtitle;
    case CategoryIdRole:
        return item.categoryId;
    case EpgTitleRole:
        return m_epgPreviews.value(item.id).title;
    case EpgStartRole:
        return m_epgPreviews.value(item.id).startText;
    case EpgProgressRole:
        return m_epgPreviews.value(item.id).progress;
    case IsFavoriteRole:
        return m_favoriteKeys.contains(favoriteKeyFor(item));
    case YearRole:
        return item.year;
    case GenreRole:
        return item.genre;
    case PlotRole:
        return item.plot;
    default:
        return {};
    }
}

QHash<int, QByteArray> CatalogModel::roleNames() const
{
    return {{ItemIdRole, "itemId"},
            {NameRole, "name"},
            {IconUrlRole, "iconUrl"},
            {RatingTextRole, "ratingText"},
            {BadgeTextRole, "badgeText"},
            {SubtitleRole, "subtitle"},
            {CategoryIdRole, "categoryId"},
            {EpgTitleRole, "epgTitle"},
            {EpgStartRole, "epgStart"},
            {EpgProgressRole, "epgProgress"},
            {IsFavoriteRole, "isFavorite"},
            {YearRole, "year"},
            {GenreRole, "genre"},
            {PlotRole, "plot"}};
}

void CatalogModel::setItems(QVector<CatalogItem> items)
{
    beginResetModel();
    m_items = std::move(items);
    m_epgPreviews.clear();
    rebuildFilter();
    endResetModel();
}

void CatalogModel::setCategoryFilter(const QString &categoryId)
{
    if (m_categoryFilter == categoryId)
        return;
    beginResetModel();
    m_categoryFilter = categoryId;
    rebuildFilter();
    endResetModel();
}

void CatalogModel::clear()
{
    beginResetModel();
    m_items.clear();
    m_epgPreviews.clear();
    m_filtered.clear();
    m_categoryFilter = QStringLiteral("all");
    endResetModel();
}

std::optional<CatalogItem> CatalogModel::itemAt(int displayedIndex) const
{
    if (displayedIndex < 0 || displayedIndex >= m_filtered.size())
        return std::nullopt;
    return m_items.at(m_filtered.at(displayedIndex));
}

void CatalogModel::setEpgPreview(const QString &itemId, const QString &title,
                                 const QString &startText, int progressPercent)
{
    if (title.isEmpty())
        m_epgPreviews.remove(itemId);
    else
        m_epgPreviews.insert(itemId, {title, startText, progressPercent});
    for (int row = 0; row < m_filtered.size(); ++row) {
        if (m_items.at(m_filtered.at(row)).id == itemId)
            emit dataChanged(index(row), index(row),
                             {EpgTitleRole, EpgStartRole, EpgProgressRole});
    }
}

QString CatalogModel::favoriteKeyFor(const CatalogItem &item) const
{
    return m_m3uAccount ? FavoritesStore::m3uKeyFor(m_type, item.streamUrl)
                        : FavoritesStore::keyFor(m_type, item.id);
}

void CatalogModel::setFavoriteKeys(const QSet<QString> &keys, bool m3uAccount)
{
    if (m_favoriteKeys == keys && m_m3uAccount == m3uAccount)
        return;
    m_favoriteKeys = keys;
    m_m3uAccount = m3uAccount;
    if (!m_filtered.isEmpty())
        emit dataChanged(index(0), index(m_filtered.size() - 1), {IsFavoriteRole});
}

void CatalogModel::rebuildFilter()
{
    m_filtered.clear();
    m_filtered.reserve(m_items.size());
    const bool all = m_categoryFilter == QStringLiteral("all") || m_categoryFilter.isEmpty();
    for (int i = 0; i < m_items.size(); ++i) {
        if (all || m_items.at(i).categoryId == m_categoryFilter)
            m_filtered.append(i);
    }
}

CatalogController::CatalogController(QObject *parent)
    : QObject(parent)
    , m_m3uClient(std::make_unique<M3uClient>())
{
    m_models[0].setType(QStringLiteral("live"));
    m_models[1].setType(QStringLiteral("vod"));
    m_models[2].setType(QStringLiteral("series"));
}

CatalogController::~CatalogController() = default;

int CatalogController::typeIndex(const QString &type)
{
    if (type == QStringLiteral("live"))
        return 0;
    if (type == QStringLiteral("vod"))
        return 1;
    if (type == QStringLiteral("series"))
        return 2;
    return -1;
}

void CatalogController::setAccount(const std::optional<Account> &account,
                                   const std::optional<ParsedM3u> &preloaded)
{
    const bool sameAccount = m_account.has_value() == account.has_value()
        && (!account || (m_account->id == account->id && m_account->host == account->host
                         && m_account->username == account->username
                         && m_account->password == account->password
                         && m_account->m3uUrl == account->m3uUrl
                         && m_account->accountType == account->accountType));
    if (sameAccount && !preloaded)
        return;

    m_account = account;
    clearAll();
    if (m_account && preloaded
        && m_account->accountType == QStringLiteral("m3u")) {
        applyParsedM3u(*preloaded);
    } else if (m_account) {
        startLoad();
    }
    emit stateChanged();
}

void CatalogController::refresh()
{
    if (!m_account)
        return;
    startLoad();
}

void CatalogController::selectCategory(const QString &type, const QString &categoryId)
{
    const int index = typeIndex(type);
    if (index < 0)
        return;
    m_userSelected[index] = true;
    m_models[index].setCategoryFilter(categoryId);
    emit stateChanged();
}

void CatalogController::requestPlay(const QString &type, int displayedIndex)
{
    if (typeIndex(type) < 0 || !m_account)
        return;
    emit playRequested(type, displayedIndex);
}

void CatalogController::requestQuickPlay(const QString &type, int displayedIndex)
{
    if (typeIndex(type) < 0 || !m_account)
        return;
    emit quickPlayRequested(type, displayedIndex);
}

void CatalogController::requestEpg(int displayedIndex)
{
    if (!m_account)
        return;
    emit epgRequested(displayedIndex);
}

void CatalogController::requestToggleFavorite(const QString &type, int displayedIndex)
{
    if (typeIndex(type) < 0 || !m_account)
        return;
    emit favoriteToggleRequested(type, displayedIndex);
}

const QVector<CatalogItem> &CatalogController::items(const QString &type) const
{
    static const QVector<CatalogItem> empty;
    const int index = typeIndex(type);
    return index < 0 ? empty : m_models[index].items();
}

void CatalogController::setFavoriteKeys(const QSet<QString> &keys)
{
    const bool m3u = m_account
        && m_account->accountType == QStringLiteral("m3u");
    for (int i = 0; i < 3; ++i)
        m_models[i].setFavoriteKeys(keys, m3u);
}

std::optional<CatalogItem> CatalogController::itemAt(const QString &type,
                                                     int displayedIndex) const
{
    const int index = typeIndex(type);
    if (index < 0)
        return std::nullopt;
    return m_models[index].itemAt(displayedIndex);
}

void CatalogController::clearAll()
{
    ++m_liveRevision;
    ++m_revision;
    ++m_generation;
    m_m3uClient->cancel();
    m_pending = 0;
    for (int i = 0; i < 3; ++i) {
        m_models[i].clear();
        m_categoryModels[i].clear();
        m_errors[i].clear();
        m_userSelected[i] = false;
    }
}

void CatalogController::startLoad()
{
    const quint64 generation = ++m_generation;
    const bool m3u = m_account
        && m_account->accountType == QStringLiteral("m3u");
    m_pending = !m_account ? 0 : (m3u ? 1 : 6);
    for (int i = 0; i < 3; ++i)
        m_errors[i].clear();
    emit stateChanged();
    if (m3u) {
        startM3uLoad(generation);
        return;
    }
    for (int type = 0; type < 3; ++type) {
        fetch(type, true, false, generation);
        fetch(type, false, false, generation);
    }
}

void CatalogController::startM3uLoad(quint64 generation)
{
    m_pending = 1;
    emit stateChanged();

    disconnect(m_m3uClient.get(), nullptr, this, nullptr);
    connect(m_m3uClient.get(), &M3uClient::succeeded, this,
            [this, generation](const Account &, const ParsedM3u &parsed) {
                if (generation != m_generation)
                    return;
                m_pending = 0;
                applyParsedM3u(parsed);
                emit stateChanged();
            });
    connect(m_m3uClient.get(), &M3uClient::failed, this,
            [this, generation](const QString &message) {
                if (generation != m_generation)
                    return;
                m_pending = 0;
                for (int i = 0; i < 3; ++i)
                    m_errors[i] = message;
                emit stateChanged();
            });
    m_m3uClient->load(m_account->m3uUrl, m_account->name);
}

void CatalogController::applyParsedM3u(const ParsedM3u &parsed)
{
    ++m_liveRevision;
    ++m_revision;
    for (int type = 0; type < 3; ++type) {
        m_categoryModels[type].setCategories(parsed.categories[type]);
        m_models[type].setItems(parsed.items[type]);
        if (parsed.categories[type].isEmpty())
            m_models[type].setCategoryFilter(QStringLiteral("all"));
        else
            applyDefaultCategory(type);
    }
}

void CatalogController::fetch(int type, bool categories, bool isRetry, quint64 generation)
{
    if (!m_account)
        return;

    QUrl url(m_account->host + QStringLiteral("/player_api.php"));
    QUrlQuery query;
    query.addQueryItem(QStringLiteral("username"), m_account->username);
    query.addQueryItem(QStringLiteral("password"), m_account->password);
    query.addQueryItem(QStringLiteral("action"),
                       QString::fromLatin1(categories ? kCategoryActions[type]
                                                      : kStreamActions[type]));
    url.setQuery(query);

    QNetworkRequest request(url);
    request.setTransferTimeout(kCatalogTimeoutMs);
    request.setRawHeader("Accept", "application/json");
    request.setRawHeader("User-Agent", STREAMIX_USER_AGENT);
    request.setAttribute(QNetworkRequest::RedirectPolicyAttribute,
                         QNetworkRequest::NoLessSafeRedirectPolicy);

    if (isRetry)
        ++m_pending;
    const QString username = m_account->username;
    const QString password = m_account->password;
    QNetworkReply *reply = m_network.get(request);
    const auto tooLarge = std::make_shared<bool>(false);
    const auto checkSize = [reply, tooLarge]() {
        const QVariant length =
            reply->header(QNetworkRequest::ContentLengthHeader);
        if ((length.isValid() && length.toLongLong() > kMaxCatalogBytes)
            || reply->bytesAvailable() > kMaxCatalogBytes) {
            *tooLarge = true;
            reply->abort();
        }
    };
    connect(reply, &QNetworkReply::metaDataChanged, reply, checkSize);
    connect(reply, &QNetworkReply::readyRead, reply, checkSize);
    connect(reply, &QNetworkReply::finished, this,
            [this, reply, type, categories, isRetry, generation, username,
             password, tooLarge]() {
                reply->deleteLater();
                const QByteArray body = reply->isOpen() ? reply->readAll() : QByteArray();
                const int httpStatus =
                    reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();

                std::optional<QJsonArray> data;
                QString error;
                bool transientError = false;

                if (*tooLarge || body.size() > kMaxCatalogBytes) {
                    error = QStringLiteral("Risposta del server troppo grande.");
                } else if (reply->error() == QNetworkReply::TimeoutError) {
                    error = QStringLiteral("Timeout richiesta (60s). Il server non risponde.");
                    transientError = true;
                } else if (httpStatus >= 400) {
                    const QJsonDocument doc = QJsonDocument::fromJson(body);
                    QString title;
                    QString detail;
                    if (doc.isObject()) {
                        const QJsonObject obj = doc.object();
                        title = XtreamClient::sanitizeDetail(
                            obj.value(QStringLiteral("error")).toString(),
                            {username, password});
                        if (title.isEmpty())
                            title = XtreamClient::sanitizeDetail(
                                obj.value(QStringLiteral("message")).toString(),
                                {username, password});
                        detail = XtreamClient::sanitizeDetail(
                            obj.value(QStringLiteral("detail")).toString(),
                            {username, password});
                    }
                    if (title.isEmpty())
                        title = QStringLiteral("Errore HTTP %1").arg(httpStatus);
                    error = detail.isEmpty() ? title : title + QLatin1Char('\n') + detail;
                } else if (reply->error() != QNetworkReply::NoError) {
                    const QString detail = XtreamClient::sanitizeDetail(
                        reply->errorString(), {username, password});
                    error = QStringLiteral("Errore di connessione al server IPTV");
                    if (!detail.isEmpty())
                        error += QLatin1Char('\n') + detail;
                    transientError = true;
                } else {
                    const QJsonDocument doc = QJsonDocument::fromJson(body);
                    if (doc.isArray()) {
                        data = doc.array();
                    } else if (doc.isObject()) {
                        const QJsonObject obj = doc.object();
                        const QJsonValue auth = obj.value(QStringLiteral("user_info"))
                                                    .toObject()
                                                    .value(QStringLiteral("auth"));
                        const bool isAuth = (auth.isDouble() && auth.toDouble() == 1)
                            || auth.toString().trimmed() == QStringLiteral("1")
                            || (auth.isBool() && auth.toBool());
                        QString message = XtreamClient::sanitizeDetail(
                            obj.value(QStringLiteral("error")).toString(),
                            {username, password});
                        if (message.isEmpty())
                            message = XtreamClient::sanitizeDetail(
                                obj.value(QStringLiteral("message")).toString(),
                                {username, password});
                        if (!message.isEmpty())
                            error = message;
                        else if (obj.value(QStringLiteral("user_info")).isObject()
                                 && !isAuth)
                            error = QStringLiteral(
                                "Credenziali non valide o accesso non autorizzato.");
                        else
                            data = QJsonArray();
                    } else {
                        data = QJsonArray();
                    }
                }

                onFetchDone(type, categories, isRetry, generation, data, error,
                            transientError);
            });
}

void CatalogController::onFetchDone(int type, bool categories, bool isRetry,
                                    quint64 generation,
                                    const std::optional<QJsonArray> &data,
                                    const QString &error, bool transientError)
{
    if (generation != m_generation)
        return;
    --m_pending;

    if (!data && transientError && !isRetry) {
        fetch(type, categories, true, generation);
        emit stateChanged();
        return;
    }

    if (data) {
        if (type == 0)
            ++m_liveRevision;
        if (categories) {
            m_categoryModels[type].setCategories(parseCategories(*data));
            applyDefaultCategory(type);
        } else {
            ++m_revision;
            m_models[type].setItems(parseItems(
                type == 0 ? QStringLiteral("live")
                          : (type == 1 ? QStringLiteral("vod") : QStringLiteral("series")),
                *data));
        }
    } else if (m_errors[type].isEmpty()) {
        m_errors[type] = error;
    }
    emit stateChanged();
}

void CatalogController::applyDefaultCategory(int type)
{
    const QVector<CatalogCategory> &categories = m_categoryModels[type].categories();
    if (categories.isEmpty())
        return;
    const QString current = m_models[type].categoryFilter();
    if (current != QStringLiteral("all")) {
        for (const CatalogCategory &category : categories) {
            if (category.id == current)
                return;
        }
    }
    if (current == QStringLiteral("all") && m_userSelected[type]) {
        return;
    }
    m_models[type].setCategoryFilter(categories.first().id);
}

QVector<CatalogCategory> CatalogController::parseCategories(const QJsonArray &data)
{
    QVector<CatalogCategory> categories;
    categories.reserve(data.size());
    for (const QJsonValue &value : data) {
        if (!value.isObject())
            continue;
        const QJsonObject obj = value.toObject();
        CatalogCategory category;
        category.id = fieldToString(obj.value(QStringLiteral("category_id")));
        category.name = obj.value(QStringLiteral("category_name")).toString().trimmed();
        if (category.id.isEmpty() || category.name.isEmpty())
            continue;
        categories.append(category);
    }
    return categories;
}

QVector<CatalogItem> CatalogController::parseItems(const QString &type, const QJsonArray &data)
{
    const bool isSeries = type == QStringLiteral("series");
    QVector<CatalogItem> items;
    items.reserve(data.size());
    for (const QJsonValue &value : data) {
        if (!value.isObject())
            continue;
        const QJsonObject obj = value.toObject();

        const QString streamType = obj.value(QStringLiteral("stream_type")).toString();
        if (isSeries && (streamType == QStringLiteral("movie")
                         || obj.value(QStringLiteral("type")).toString()
                             == QStringLiteral("vod"))) {
            continue;
        }
        if (type == QStringLiteral("vod")
            && (streamType == QStringLiteral("series")
                || obj.value(QStringLiteral("type")).toString() == QStringLiteral("series")
                || (!obj.value(QStringLiteral("series_id")).isUndefined()
                    && obj.value(QStringLiteral("stream_id")).isUndefined()))) {
            continue;
        }

        CatalogItem item;
        item.id = fieldToString(obj.value(isSeries ? QStringLiteral("series_id")
                                                   : QStringLiteral("stream_id")));
        item.name = obj.value(QStringLiteral("name")).toString().trimmed();
        if (item.name.isEmpty())
            item.name = obj.value(QStringLiteral("title")).toString().trimmed();
        if (item.name.isEmpty())
            continue;
        item.iconUrl = safeImageUrl(
            obj.value(QStringLiteral("stream_icon")).toString());
        if (item.iconUrl.isEmpty())
            item.iconUrl = safeImageUrl(
                obj.value(QStringLiteral("cover")).toString());
        item.categoryId = fieldToString(obj.value(QStringLiteral("category_id")));
        item.streamUrl = obj.value(QStringLiteral("direct_source")).toString().trimmed();
        item.epgChannelId = obj.value(QStringLiteral("epg_channel_id")).toString().trimmed();
        item.ratingText = type == QStringLiteral("live") ? QString() : ratingText(obj);
        item.year = fieldToString(obj.value(QStringLiteral("year")));
        if (item.year.isEmpty())
            item.year = fieldToString(obj.value(QStringLiteral("releaseDate")));
        if (item.year.isEmpty())
            item.year = fieldToString(obj.value(QStringLiteral("release_date")));
        item.year = item.year.left(4);
        item.genre = obj.value(QStringLiteral("genre")).toString().trimmed();
        item.plot = obj.value(QStringLiteral("plot")).toString().trimmed();
        if (item.plot.isEmpty())
            item.plot = obj.value(QStringLiteral("description")).toString().trimmed();
        item.added = fieldToString(obj.value(QStringLiteral("added")));
        if (isSeries) {
            item.badgeText = QStringLiteral("SERIE");
            item.subtitle = obj.value(QStringLiteral("genre")).toString().trimmed();
        } else if (type == QStringLiteral("vod")) {
            QString extension = obj.value(QStringLiteral("container_extension"))
                                    .toString()
                                    .trimmed()
                                    .toLower();
            extension.removeIf([](const QChar ch) {
                return !ch.isLetterOrNumber();
            });
            item.containerExtension = extension.left(10);
            item.badgeText = item.containerExtension.toUpper();
        }
        items.append(item);
    }
    return items;
}
