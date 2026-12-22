#include "librarycontroller.h"

#include "detailcontroller.h"

#include <QCryptographicHash>
#include <QDateTime>
#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QLocale>
#include <QSaveFile>
#include <QSet>
#include <QStandardPaths>

#include <algorithm>
#include <cmath>

namespace {

constexpr int kHomeRowMax = 18;
constexpr int kHomeHistoryMax = 12;
constexpr int kNewRetentionDays = 30;
constexpr int kNewMaxItems = 1000;

// AVVISO: un file locale non parsabile non va mai sovrascritto in
// silenzio: viene rinominato .corrupt-<data> e conservato.
bool backupCorruptFile(const QString &path)
{
    if (!QFileInfo::exists(path))
        return true;
    const QString stamp = QDateTime::currentDateTime().toString(
        QStringLiteral("yyyyMMdd-HHmmss-zzz"));
    QString dest = path + QStringLiteral(".corrupt-") + stamp;
    for (int i = 1; QFileInfo::exists(dest); ++i)
        dest = path + QStringLiteral(".corrupt-") + stamp
            + QLatin1Char('-') + QString::number(i);
    return QFile::rename(path, dest);
}

qint64 safeTimestampMs(double value, qint64 now)
{
    if (!std::isfinite(value) || value <= 0.0)
        return 0;
    if (value >= static_cast<double>(now))
        return now;
    return static_cast<qint64>(value);
}

QString formatRemaining(double seconds)
{
    if (seconds <= 0 || !std::isfinite(seconds))
        return {};
    const int total = static_cast<int>(std::min(seconds, 3599999.0));
    const int h = total / 3600;
    const int m = (total % 3600) / 60;
    if (h > 0)
        return QStringLiteral("%1h %2m").arg(h).arg(m);
    return QStringLiteral("%1m").arg(m);
}

}

LibraryModel::LibraryModel(QObject *parent)
    : QAbstractListModel(parent)
{
}

int LibraryModel::rowCount(const QModelIndex &parent) const
{
    return parent.isValid() ? 0 : m_cards.size();
}

QVariant LibraryModel::data(const QModelIndex &index, int role) const
{
    if (!index.isValid() || index.row() < 0 || index.row() >= m_cards.size())
        return {};
    const LibraryCard &card = m_cards.at(index.row());
    switch (role) {
    case TypeRole:
        return card.type;
    case TitleRole:
        return card.title;
    case SubtitleRole:
        return card.subtitle;
    case IconUrlRole:
        return card.iconUrl;
    case RatingTextRole:
        return card.ratingText;
    case BadgeTextRole:
        return card.badgeText;
    case YearRole:
        return card.year;
    case PercentRole:
        return card.percent;
    case ProgressPercentRole:
        return card.progressPercent;
    case IsFavoriteRole:
        return card.isFavorite;
    case GenreRole:
        return card.genre;
    case PlotRole:
        return card.plot;
    case DetailTextRole:
        return card.detailText;
    default:
        return {};
    }
}

QHash<int, QByteArray> LibraryModel::roleNames() const
{
    return {{TypeRole, "type"},
            {TitleRole, "title"},
            {SubtitleRole, "subtitle"},
            {IconUrlRole, "iconUrl"},
            {RatingTextRole, "ratingText"},
            {BadgeTextRole, "badgeText"},
            {YearRole, "year"},
            {PercentRole, "percent"},
            {ProgressPercentRole, "progressPercent"},
            {IsFavoriteRole, "isFavorite"},
            {GenreRole, "genre"},
            {PlotRole, "plot"},
            {DetailTextRole, "detailText"}};
}

void LibraryModel::setCards(QVector<LibraryCard> cards)
{
    beginResetModel();
    m_cards = std::move(cards);
    endResetModel();
    emit countChanged();
}

LibraryController::LibraryController(CatalogController *catalog, HistoryStore *history,
                                     FavoritesStore *favorites, const QString &dataDir,
                                     QObject *parent)
    : QObject(parent)
    , m_catalog(catalog)
    , m_history(history)
    , m_favorites(favorites)
    , m_recentLive(dataDir)
    , m_dataDir(dataDir.isEmpty()
                    ? QStandardPaths::writableLocation(QStandardPaths::AppDataLocation)
                    : dataDir)
{
    m_favorites->setOnChanged([this]() { refresh(); });
    m_history->setOnChanged([this]() { refresh(); });
    m_recentLive.setOnChanged([this]() { refresh(); });
}

void LibraryController::setAccount(const std::optional<Account> &account)
{
    const QString newId = account ? account->id : QString();
    const QString oldId = m_account ? m_account->id : QString();
    m_account = account;
    if (newId != oldId) {
        m_favoriteSearch.clear();
        m_newInitialized = false;
        m_seenVod.clear();
        m_seenSeries.clear();
        m_newEntries.clear();
        m_catalogSeenOnce = false;
        m_newContentCorruptPath.clear();
        m_newContentErrorNotified = false;
        m_favorites->setAccountId(newId);
        m_history->setAccountId(newId);
        m_recentLive.setAccountId(newId);
    }
    refresh();
}

QString LibraryController::favoriteKey(const CatalogItem &item, const QString &type) const
{
    if (m_account && m_account->accountType == QStringLiteral("m3u"))
        return FavoritesStore::m3uKeyFor(type, item.streamUrl);
    return FavoritesStore::keyFor(type, item.id);
}

bool LibraryController::isFavorite(const CatalogItem &item, const QString &type) const
{
    return m_favorites->contains(favoriteKey(item, type));
}

bool LibraryController::toggleFavorite(const CatalogItem &item, const QString &type)
{
    if (!m_account)
        return false;
    FavoriteEntry entry;
    entry.key = favoriteKey(item, type);
    entry.type = type;
    entry.contentId = m_account->accountType == QStringLiteral("m3u")
        ? FavoritesStore::m3uContentId(item.streamUrl)
        : item.id;
    entry.title = item.name;
    entry.categoryId = item.categoryId;
    entry.ratingText = item.ratingText;
    entry.badgeText = item.badgeText;
    entry.subtitle = item.subtitle;
    entry.containerExtension = item.containerExtension;
    const bool wasFavorite = m_favorites->contains(entry.key);
    const bool nowFavorite = m_favorites->toggle(entry);
    if (wasFavorite == nowFavorite)
        emit noticeRequested(QStringLiteral(
            "Non è stato possibile salvare i preferiti su questo PC."));
    refresh();
    return nowFavorite;
}

bool LibraryController::matchesFavoriteSearch(const QString &title, const QString &query)
{
    return query.trimmed().isEmpty()
        || title.toLower().contains(query.trimmed().toLower());
}

QString LibraryController::historyBadge(const HistoryEntry &entry)
{
    if (entry.type == QStringLiteral("series")) {
        if (!entry.seasonNum.isEmpty())
            return QStringLiteral("S%1:E%2").arg(entry.seasonNum, entry.episodeNum);
        return QStringLiteral("SERIE");
    }
    return QStringLiteral("FILM");
}

QString LibraryController::historySubtitle(const HistoryEntry &entry)
{
    if (!entry.seriesName.isEmpty()) {
        QString text = entry.seriesName;
        if (!entry.seasonNum.isEmpty())
            text += QStringLiteral(" • S%1").arg(entry.seasonNum);
        if (!entry.episodeNum.isEmpty())
            text += QStringLiteral(":E%1").arg(entry.episodeNum);
        return text;
    }
    const double remaining = std::max(0.0, entry.duration - entry.position);
    if (remaining > 0)
        return QStringLiteral("Mancano %1").arg(formatRemaining(remaining));
    return QStringLiteral("%1% completato").arg(entry.percent);
}

int LibraryController::historyProgressPercent(const HistoryEntry &entry)
{
    return std::clamp(std::max(5, entry.percent), 5, 100);
}

qint64 LibraryController::parseProviderAddedMs(const QString &added)
{
    const QString raw = added.trimmed();
    if (raw.isEmpty())
        return 0;
    bool ok = false;
    const qint64 numeric = raw.toLongLong(&ok);
    if (ok && numeric > 0) {
        const qint64 ms = numeric < 1000000000000LL ? numeric * 1000 : numeric;
        return std::min(ms, QDateTime::currentMSecsSinceEpoch());
    }
    const QDateTime parsed = QDateTime::fromString(raw, Qt::ISODate);
    return parsed.isValid() ? parsed.toMSecsSinceEpoch() : 0;
}

bool LibraryController::homeLoading() const
{
    return m_catalog->loading() && !homeHasContent();
}

QString LibraryController::homeError() const
{
    if (!m_catalog->vodError().isEmpty())
        return m_catalog->vodError();
    return m_catalog->seriesError();
}

bool LibraryController::homeHasContent() const
{
    return m_catalog->vodTotal() > 0 || m_catalog->seriesTotal() > 0
        || historyCount() > 0 || favoriteLiveCount() > 0
        || recentLiveCount() > 0;
}

void LibraryController::refresh()
{
    rebuild();
    emit stateChanged();
}

void LibraryController::rebuild()
{
    QSet<QString> keys;
    for (const FavoriteEntry &entry : m_favorites->entries())
        keys.insert(entry.key);
    m_catalog->setFavoriteKeys(keys);

    updateNewContent();
    rebuildFavorites();
    rebuildHistory();
    rebuildLiveRows();
    rebuildHome();
}

std::optional<CatalogItem> LibraryController::resolveItem(const QString &type,
                                                          const QString &contentId,
                                                          const QString &key) const
{
    const bool m3u = m_account
        && m_account->accountType == QStringLiteral("m3u");
    for (const CatalogItem &item : m_catalog->items(type)) {
        if (m3u) {
            if (favoriteKey(item, type) == key
                || FavoritesStore::m3uContentId(item.streamUrl) == contentId)
                return item;
        } else if (item.id == contentId) {
            return item;
        }
    }
    return std::nullopt;
}

LibraryCard LibraryController::cardForItem(const CatalogItem &item,
                                           const QString &type) const
{
    LibraryCard card;
    card.type = type;
    card.title = item.name;
    card.subtitle = item.subtitle;
    card.iconUrl = item.iconUrl;
    card.ratingText = item.ratingText;
    card.badgeText = item.badgeText;
    card.year = item.year;
    card.genre = item.genre;
    card.plot = item.plot;
    card.key = favoriteKey(item, type);
    card.isFavorite = m_favorites->contains(card.key);
    card.item = item;
    return card;
}

void LibraryController::rebuildFavorites()
{
    QVector<LibraryCard> cards;
    for (const FavoriteEntry &entry : m_favorites->entries()) {
        if (!matchesFavoriteSearch(entry.title, m_favoriteSearch))
            continue;
        LibraryCard card;
        card.type = entry.type;
        card.title = entry.title;
        card.subtitle = entry.subtitle;
        card.ratingText = entry.ratingText;
        card.badgeText = entry.badgeText;
        card.key = entry.key;
        card.isFavorite = true;
        card.favorite = entry;
        if (const auto item = resolveItem(entry.type, entry.contentId, entry.key)) {
            card.item = item;
            card.title = item->name;
            card.iconUrl = item->iconUrl;
            card.subtitle = item->subtitle;
            card.ratingText = item->ratingText;
            card.badgeText = item->badgeText;
            card.year = item->year;
            card.genre = item->genre;
            card.plot = item->plot;
        }
        cards.append(card);
    }
    m_favoritesModel.setCards(std::move(cards));
}

void LibraryController::rebuildHistory()
{
    const auto makeCard = [this](const HistoryEntry &entry) {
        LibraryCard card;
        card.type = entry.type;
        card.title = entry.title;
        card.subtitle = historySubtitle(entry);
        card.badgeText = historyBadge(entry);
        card.percent = entry.percent;
        card.progressPercent = historyProgressPercent(entry);
        card.key = entry.key;
        card.history = entry;
        if (entry.type == QStringLiteral("vod")) {
            if (const auto item = resolveItem(QStringLiteral("vod"), entry.contentId,
                                              entry.key)) {
                card.item = item;
                card.iconUrl = item->iconUrl;
            }
        } else if (!entry.seriesId.isEmpty()) {
            if (const auto item = resolveItem(QStringLiteral("series"), entry.seriesId,
                                              QString()))
                card.iconUrl = item->iconUrl;
        } else {
            if (const auto item = resolveItem(QStringLiteral("series"), entry.contentId,
                                              entry.key)) {
                card.item = item;
                card.iconUrl = item->iconUrl;
            }
        }
        return card;
    };

    QVector<LibraryCard> all;
    QVector<LibraryCard> vod;
    QVector<LibraryCard> series;
    for (const HistoryEntry &entry : m_history->entries()) {
        LibraryCard card = makeCard(entry);
        if (all.size() < kHomeHistoryMax)
            all.append(card);
        if (entry.type == QStringLiteral("vod"))
            vod.append(card);
        else if (entry.type == QStringLiteral("series"))
            series.append(card);
    }
    m_historyModel.setCards(std::move(all));
    m_vodHistoryModel.setCards(std::move(vod));
    m_seriesHistoryModel.setCards(std::move(series));
}

QString LibraryController::newContentPath() const
{
    if (!m_account)
        return {};
    const QString hash = QString::fromLatin1(
        QCryptographicHash::hash(m_account->id.toUtf8(), QCryptographicHash::Sha256)
            .toHex());
    return QDir(m_dataDir).filePath(QStringLiteral("account-data/") + hash
                                    + QStringLiteral("/new-content.json"));
}

void LibraryController::updateNewContent()
{
    if (!m_account)
        return;
    const quint64 revision = m_catalog->revision();
    if (m_catalogSeenOnce && revision == m_catalogRevisionSeen)
        return;
    if (m_catalog->loading())
        return;
    const bool catalogReady = m_catalog->vodTotal() > 0 || m_catalog->seriesTotal() > 0;
    if (!catalogReady && !m_catalogSeenOnce)
        return;
    m_catalogSeenOnce = true;
    m_catalogRevisionSeen = revision;

    const qint64 now = QDateTime::currentMSecsSinceEpoch();
    const qint64 cutoff = now - qint64(kNewRetentionDays) * 24 * 60 * 60 * 1000;
    const bool m3u = m_account->accountType == QStringLiteral("m3u");

    const auto contentIdOf = [m3u](const CatalogItem &item) {
        return m3u ? FavoritesStore::m3uContentId(item.streamUrl) : item.id;
    };

    if (!m_newInitialized) {
        const QString path = newContentPath();
        QFile file(path);
        if (file.exists() && !file.open(QIODevice::ReadOnly)) {
            if (!backupCorruptFile(path))
                m_newContentCorruptPath = path;
        } else if (file.isOpen()) {
            const QByteArray bytes = file.readAll();
            file.close();
            const QJsonDocument doc = QJsonDocument::fromJson(bytes);
            const QJsonObject root = doc.isObject() ? doc.object() : QJsonObject();
            const bool valid = doc.isObject()
                && root.value(QStringLiteral("seenVod")).isArray()
                && root.value(QStringLiteral("seenSeries")).isArray()
                && root.value(QStringLiteral("items")).isArray();
            if (valid) {
                for (const QJsonValue &v : root.value(QStringLiteral("seenVod")).toArray()) {
                    if (!v.toString().isEmpty())
                        m_seenVod.insert(v.toString());
                }
                for (const QJsonValue &v : root.value(QStringLiteral("seenSeries")).toArray()) {
                    if (!v.toString().isEmpty())
                        m_seenSeries.insert(v.toString());
                }
                QSet<QString> seenItems;
                for (const QJsonValue &v : root.value(QStringLiteral("items")).toArray()) {
                    if (!v.isObject())
                        continue;
                    const QJsonObject obj = v.toObject();
                    NewEntry entry;
                    entry.type = obj.value(QStringLiteral("type")).toString();
                    entry.contentId = obj.value(QStringLiteral("contentId")).toString();
                    entry.title = obj.value(QStringLiteral("title")).toString();
                    entry.detectedAt = safeTimestampMs(
                        obj.value(QStringLiteral("detectedAt")).toDouble(), now);
                    const QString itemKey = entry.type + QLatin1Char(':')
                        + entry.contentId;
                    if (!entry.contentId.isEmpty() && entry.detectedAt >= cutoff
                        && !seenItems.contains(itemKey)) {
                        seenItems.insert(itemKey);
                        m_newEntries.append(entry);
                    }
                }
                m_newInitialized = true;
            } else if (!bytes.trimmed().isEmpty()) {
                if (!backupCorruptFile(path))
                    m_newContentCorruptPath = path;
            }
        }
        if (!m_newInitialized) {
            m_newInitialized = true;
            for (const CatalogItem &item : m_catalog->items(QStringLiteral("vod"))) {
                m_seenVod.insert(contentIdOf(item));
                if (!m3u) {
                    const qint64 addedAt = parseProviderAddedMs(item.added);
                    if (addedAt >= cutoff && addedAt <= now) {
                        m_newEntries.append({QStringLiteral("vod"), item.id, item.name,
                                             addedAt});
                    }
                }
            }
            for (const CatalogItem &item : m_catalog->items(QStringLiteral("series")))
                m_seenSeries.insert(contentIdOf(item));
        }
    }

    const auto scan = [&](const QString &type, QSet<QString> &seen) {
        for (const CatalogItem &item : m_catalog->items(type)) {
            const QString id = contentIdOf(item);
            if (id.isEmpty())
                continue;
            if (!seen.contains(id)) {
                seen.insert(id);
                m_newEntries.append({type, id, item.name, now});
            } else if (type == QStringLiteral("vod") && !m3u) {
                const qint64 addedAt = parseProviderAddedMs(item.added);
                if (addedAt >= cutoff && addedAt <= now) {
                    bool listed = false;
                    for (const NewEntry &entry : m_newEntries) {
                        if (entry.type == type && entry.contentId == id)
                            listed = true;
                    }
                    if (!listed)
                        m_newEntries.append({type, id, item.name, addedAt});
                }
            }
        }
    };
    scan(QStringLiteral("vod"), m_seenVod);
    scan(QStringLiteral("series"), m_seenSeries);

    QVector<NewEntry> kept;
    for (const NewEntry &entry : m_newEntries) {
        if (entry.detectedAt >= cutoff)
            kept.append(entry);
    }
    std::sort(kept.begin(), kept.end(),
              [](const NewEntry &a, const NewEntry &b) { return a.detectedAt > b.detectedAt; });
    if (kept.size() > kNewMaxItems)
        kept.resize(kNewMaxItems);
    m_newEntries = kept;

    const QString path = newContentPath();
    bool persistOk = !path.isEmpty();
    if (persistOk && m_newContentCorruptPath == path) {
        if (backupCorruptFile(path))
            m_newContentCorruptPath.clear();
        else
            persistOk = false;
    }
    if (persistOk && QDir().mkpath(QFileInfo(path).absolutePath())) {
        QJsonArray seenVod;
        for (const QString &id : m_seenVod)
            seenVod.append(id);
        QJsonArray seenSeries;
        for (const QString &id : m_seenSeries)
            seenSeries.append(id);
        QJsonArray items;
        for (const NewEntry &entry : m_newEntries) {
            QJsonObject obj;
            obj.insert(QStringLiteral("type"), entry.type);
            obj.insert(QStringLiteral("contentId"), entry.contentId);
            obj.insert(QStringLiteral("title"), entry.title);
            obj.insert(QStringLiteral("detectedAt"), static_cast<double>(entry.detectedAt));
            items.append(obj);
        }
        QJsonObject root;
        root.insert(QStringLiteral("version"), 1);
        root.insert(QStringLiteral("seenVod"), seenVod);
        root.insert(QStringLiteral("seenSeries"), seenSeries);
        root.insert(QStringLiteral("items"), items);
        QSaveFile file(path);
        const QByteArray bytes = QJsonDocument(root).toJson(QJsonDocument::Compact);
        if (!file.open(QIODevice::WriteOnly)
            || file.write(bytes) != bytes.size() || !file.commit()) {
            file.cancelWriting();
            persistOk = false;
        }
    } else {
        persistOk = false;
    }
    if (!persistOk && !path.isEmpty() && !m_newContentErrorNotified) {
        m_newContentErrorNotified = true;
        emit noticeRequested(QStringLiteral(
            "Non è stato possibile salvare i dati locali su questo PC."));
    } else if (persistOk) {
        m_newContentErrorNotified = false;
    }
}


QString LibraryController::liveCategoryName(const QString &categoryId) const
{
    for (const CatalogCategory &category : m_catalog->liveCategoryList()) {
        if (category.id == categoryId)
            return category.name;
    }
    return {};
}

void LibraryController::recordRecentLive(const CatalogItem &item)
{
    if (!m_account || item.name.trimmed().isEmpty())
        return;
    RecentLiveEntry entry;
    entry.key = favoriteKey(item, QStringLiteral("live"));
    entry.contentId = m_account->accountType == QStringLiteral("m3u")
        ? FavoritesStore::m3uContentId(item.streamUrl)
        : item.id;
    if (entry.contentId.isEmpty())
        return;
    entry.title = item.name;
    entry.categoryId = item.categoryId;
    if (!m_recentLive.record(entry))
        emit noticeRequested(QStringLiteral(
            "Non è stato possibile salvare i canali recenti su questo PC."));
}

void LibraryController::removeRecentLive(int index)
{
    if (index < 0 || index >= m_recentLiveModel.cards().size())
        return;
    const QString key = m_recentLiveModel.cards().at(index).key;
    bool existed = false;
    for (const RecentLiveEntry &entry : m_recentLive.entries())
        existed = existed || entry.key == key;
    if (existed && !m_recentLive.remove(key))
        emit noticeRequested(QStringLiteral(
            "Non è stato possibile aggiornare i canali recenti su questo PC."));
}

void LibraryController::rebuildLiveRows()
{
    QVector<LibraryCard> favoriteCards;
    QVector<CatalogItem> favoriteItems;
    for (const FavoriteEntry &entry : m_favorites->entries()) {
        if (entry.type != QStringLiteral("live"))
            continue;
        LibraryCard card;
        card.type = QStringLiteral("live");
        card.title = entry.title;
        card.badgeText = QStringLiteral("LIVE");
        card.progressPercent = -1;
        card.key = entry.key;
        card.isFavorite = true;
        card.favorite = entry;
        card.detailText = liveCategoryName(entry.categoryId);
        if (const auto item = resolveItem(QStringLiteral("live"),
                                          entry.contentId, entry.key)) {
            card.item = item;
            card.title = item->name;
            card.iconUrl = item->iconUrl;
            card.detailText = liveCategoryName(item->categoryId);
            favoriteItems.append(*item);
            if (m_epg) {
                const EpgCurrentProgram program = m_epg->currentProgramFor(*item);
                if (program.available) {
                    card.subtitle = program.title;
                    card.progressPercent = program.progressPercent;
                    card.percent = program.progressPercent;
                    if (!program.startText.isEmpty()
                        && !program.endText.isEmpty())
                        card.detailText = QStringLiteral("%1 - %2")
                                              .arg(program.startText,
                                                   program.endText);
                }
            }
        }
        favoriteCards.append(card);
    }
    m_favoriteLiveModel.setCards(favoriteCards);
    if (m_epg && !favoriteItems.isEmpty())
        m_epg->ensureCurrentPrograms(favoriteItems.mid(0, 24));

    QVector<LibraryCard> recentCards;
    for (const RecentLiveEntry &entry : m_recentLive.entries()) {
        LibraryCard card;
        card.type = QStringLiteral("live");
        card.title = entry.title;
        card.badgeText = QStringLiteral("LIVE");
        card.progressPercent = -1;
        card.key = entry.key;
        card.detailText = liveCategoryName(entry.categoryId);
        if (const auto item = resolveItem(QStringLiteral("live"),
                                          entry.contentId, entry.key)) {
            card.item = item;
            card.title = item->name;
            card.iconUrl = item->iconUrl;
            card.isFavorite = isFavorite(*item, QStringLiteral("live"));
            card.detailText = liveCategoryName(item->categoryId);
            if (m_epg) {
                const EpgCurrentProgram program = m_epg->currentProgramFor(*item);
                if (program.available) {
                    card.subtitle = program.title;
                    card.progressPercent = program.progressPercent;
                    card.percent = program.progressPercent;
                }
            }
        } else if (m_account
                   && m_account->accountType != QStringLiteral("m3u")) {
            CatalogItem item;
            item.id = entry.contentId;
            item.name = entry.title;
            item.categoryId = entry.categoryId;
            card.item = item;
        }
        recentCards.append(card);
    }
    m_recentLiveModel.setCards(std::move(recentCards));
}

void LibraryController::rebuildHome()
{
    const QVector<CatalogItem> &vod = m_catalog->items(QStringLiteral("vod"));
    const QVector<CatalogItem> &series = m_catalog->items(QStringLiteral("series"));

    QVector<LibraryCard> filmCards;
    for (const CatalogItem &item : vod) {
        if (filmCards.size() >= kHomeRowMax)
            break;
        filmCards.append(cardForItem(item, QStringLiteral("vod")));
    }
    m_filmModel.setCards(filmCards);

    QVector<LibraryCard> seriesCards;
    for (const CatalogItem &item : series) {
        if (seriesCards.size() >= kHomeRowMax)
            break;
        seriesCards.append(cardForItem(item, QStringLiteral("series")));
    }
    m_seriesModel.setCards(seriesCards);

    QVector<LibraryCard> newCards;
    for (const NewEntry &entry : m_newEntries) {
        if (newCards.size() >= kHomeRowMax)
            break;
        const QString key = m_account
                && m_account->accountType == QStringLiteral("m3u")
            ? entry.type + QStringLiteral(":m3u:") + entry.contentId
            : FavoritesStore::keyFor(entry.type, entry.contentId);
        const auto item = resolveItem(entry.type, entry.contentId, key);
        if (!item)
            continue;
        LibraryCard card = cardForItem(*item, entry.type);
        card.badgeText = QStringLiteral("NUOVO");
        card.subtitle = QStringLiteral("Aggiunto il %1")
                            .arg(QLocale(QStringLiteral("it_IT"))
                                     .toString(QDateTime::fromMSecsSinceEpoch(
                                                   entry.detectedAt),
                                               QStringLiteral("dd/MM")));
        newCards.append(card);
    }
    m_newModel.setCards(std::move(newCards));

    m_hero.reset();
    m_heroKind.clear();
    m_heroKicker.clear();
    m_heroMeta.clear();
    m_heroPlot.clear();
    m_heroPrimaryLabel.clear();
    m_heroShowMoreInfo = false;

    for (const LibraryCard &card : m_historyModel.cards()) {
        if (!card.iconUrl.isEmpty()) {
            m_hero = card;
            m_heroKind = QStringLiteral("history");
            break;
        }
    }
    if (!m_hero) {
        for (const CatalogItem &item : vod) {
            if (!item.iconUrl.isEmpty()) {
                m_hero = cardForItem(item, QStringLiteral("vod"));
                m_heroKind = QStringLiteral("vod");
                break;
            }
        }
    }
    if (!m_hero) {
        for (const CatalogItem &item : series) {
            if (!item.iconUrl.isEmpty()) {
                m_hero = cardForItem(item, QStringLiteral("series"));
                m_heroKind = QStringLiteral("series");
                break;
            }
        }
    }
    if (m_hero) {
        const bool isSeries = m_hero->type == QStringLiteral("series");
        const QString label = isSeries ? QStringLiteral("SERIE TV")
                                       : QStringLiteral("FILM");
        m_heroKicker = m_hero->year.isEmpty()
            ? label
            : label + QStringLiteral(" • ") + m_hero->year;
        QStringList meta;
        if (!m_hero->year.isEmpty())
            meta.append(m_hero->year);
        const QString genre = m_hero->item ? m_hero->item->genre : QString();
        if (!genre.isEmpty())
            meta.append(genre);
        m_heroMeta = meta.join(QStringLiteral(" • "));
        m_heroPlot = m_hero->item ? m_hero->item->plot : QString();
        m_heroPrimaryLabel = m_heroKind == QStringLiteral("history")
            ? QStringLiteral("Riprendi")
            : (m_heroKind == QStringLiteral("series")
                   ? QStringLiteral("Vedi dettagli")
                   : QStringLiteral("Riproduci"));
        m_heroShowMoreInfo = !isSeries;
    }
}

const LibraryModel *LibraryController::modelForSection(const QString &section) const
{
    if (section == QStringLiteral("favorites"))
        return &m_favoritesModel;
    if (section == QStringLiteral("new"))
        return &m_newModel;
    if (section == QStringLiteral("film"))
        return &m_filmModel;
    if (section == QStringLiteral("series"))
        return &m_seriesModel;
    if (section == QStringLiteral("favoriteLive"))
        return &m_favoriteLiveModel;
    if (section == QStringLiteral("recentLive"))
        return &m_recentLiveModel;
    return nullptr;
}

void LibraryController::setFavoriteSearch(const QString &query)
{
    if (m_favoriteSearch == query)
        return;
    m_favoriteSearch = query;
    rebuildFavorites();
    emit stateChanged();
}

void LibraryController::openResolved(const QString &type,
                                     const std::optional<CatalogItem> &item,
                                     const QString &fallbackTitle)
{
    if (!m_account)
        return;
    if (item) {
        emit openItemRequested(type, *item);
        return;
    }
    Q_UNUSED(fallbackTitle);
    emit noticeRequested(QStringLiteral(
        "Contenuto non disponibile nel catalogo corrente. "
        "Aggiorna i contenuti e riprova."));
}

void LibraryController::openCard(const QString &section, int index)
{
    const LibraryModel *model = modelForSection(section);
    if (!model || index < 0 || index >= model->cards().size())
        return;
    const LibraryCard &card = model->cards().at(index);
    if (card.item) {
        emit openItemRequested(card.type, *card.item);
        return;
    }
    if (card.favorite && m_account
        && m_account->accountType != QStringLiteral("m3u")) {
        CatalogItem item;
        item.id = card.favorite->contentId;
        item.name = card.favorite->title;
        item.categoryId = card.favorite->categoryId;
        item.ratingText = card.favorite->ratingText;
        item.badgeText = card.favorite->badgeText;
        item.subtitle = card.favorite->subtitle;
        item.containerExtension = card.favorite->containerExtension;
        emit openItemRequested(card.type, item);
        return;
    }
    openResolved(card.type, std::nullopt, card.title);
}

void LibraryController::playCard(const QString &section, int index)
{
    const LibraryModel *model = modelForSection(section);
    if (!model || index < 0 || index >= model->cards().size())
        return;
    const LibraryCard &card = model->cards().at(index);
    if (card.item) {
        emit quickPlayItemRequested(card.type, *card.item);
        return;
    }
    if (card.favorite && m_account
        && m_account->accountType != QStringLiteral("m3u")) {
        CatalogItem item;
        item.id = card.favorite->contentId;
        item.name = card.favorite->title;
        item.categoryId = card.favorite->categoryId;
        item.ratingText = card.favorite->ratingText;
        item.badgeText = card.favorite->badgeText;
        item.subtitle = card.favorite->subtitle;
        item.containerExtension = card.favorite->containerExtension;
        emit quickPlayItemRequested(card.type, item);
        return;
    }
    openResolved(card.type, std::nullopt, card.title);
}

void LibraryController::toggleCardFavorite(const QString &section, int index)
{
    const LibraryModel *model = modelForSection(section);
    if (!model || index < 0 || index >= model->cards().size())
        return;
    const LibraryCard &card = model->cards().at(index);
    if (card.item) {
        toggleFavorite(*card.item, card.type);
    } else if (card.favorite) {
        if (m_favorites->contains(card.favorite->key)
            && !m_favorites->remove(card.favorite->key))
            emit noticeRequested(QStringLiteral(
                "Non è stato possibile salvare i preferiti su questo PC."));
        refresh();
    }
}

void LibraryController::heroPrimary()
{
    if (!m_hero)
        return;
    if (m_heroKind == QStringLiteral("history") && m_hero->history) {
        openHistoryEntry(*m_hero->history);
    } else if (m_heroKind == QStringLiteral("vod") && m_hero->item && m_account) {
        emit playContextRequested(
            DetailController::filmContext(*m_account, *m_hero->item));
    } else if (m_hero->item) {
        emit openItemRequested(m_hero->type, *m_hero->item);
    }
}

void LibraryController::heroMoreInfo()
{
    if (!m_hero)
        return;
    if (m_heroKind == QStringLiteral("history") && m_hero->history) {
        const HistoryEntry &entry = *m_hero->history;
        if (entry.type == QStringLiteral("vod")) {
            openHistoryEntry(entry);
            return;
        }
    }
    if (m_hero->item)
        emit openItemRequested(m_hero->type, *m_hero->item);
}

void LibraryController::openHistoryEntry(const HistoryEntry &entry)
{
    if (!m_account)
        return;
    if (entry.type == QStringLiteral("vod")) {
        if (const auto item = resolveItem(QStringLiteral("vod"), entry.contentId,
                                          entry.key)) {
            emit openItemRequested(QStringLiteral("vod"), *item);
            return;
        }
        if (m_account->accountType != QStringLiteral("m3u")) {
            CatalogItem item;
            item.id = entry.contentId;
            item.name = entry.title;
            item.containerExtension = entry.containerExtension;
            emit openItemRequested(QStringLiteral("vod"), item);
            return;
        }
        openResolved(QStringLiteral("vod"), std::nullopt, entry.title);
        return;
    }
    if (m_account->accountType == QStringLiteral("m3u")) {
        if (const auto item = resolveItem(QStringLiteral("series"), entry.contentId,
                                          entry.key)) {
            emit openItemRequested(QStringLiteral("series"), *item);
            return;
        }
        openResolved(QStringLiteral("series"), std::nullopt, entry.title);
        return;
    }
    PlaybackContext context;
    context.account = *m_account;
    context.type = QStringLiteral("series");
    context.title = entry.title;
    context.seriesName = entry.seriesName;
    context.subtitle = entry.seriesName.isEmpty()
        ? entry.subtitle
        : QStringLiteral("%1 • Stagione %2").arg(entry.seriesName, entry.seasonNum);
    context.contentId = entry.contentId;
    context.seriesId = entry.seriesId;
    context.seasonNum = entry.seasonNum;
    context.episodeNum = entry.episodeNum;
    context.containerExtension = entry.containerExtension;
    context.historyKey = entry.key;
    emit playContextRequested(context);
}

void LibraryController::openHistory(const QString &filter, int index)
{
    const LibraryModel *model = filter == QStringLiteral("vod")
        ? &m_vodHistoryModel
        : (filter == QStringLiteral("series") ? &m_seriesHistoryModel
                                              : &m_historyModel);
    if (index < 0 || index >= model->cards().size())
        return;
    if (const auto &entry = model->cards().at(index).history)
        openHistoryEntry(*entry);
}

void LibraryController::removeHistory(const QString &filter, int index)
{
    const LibraryModel *model = filter == QStringLiteral("vod")
        ? &m_vodHistoryModel
        : (filter == QStringLiteral("series") ? &m_seriesHistoryModel
                                              : &m_historyModel);
    if (index < 0 || index >= model->cards().size())
        return;
    if (const auto &entry = model->cards().at(index).history) {
        if (m_history->find(entry->key) && !m_history->remove(entry->key))
            emit noticeRequested(QStringLiteral(
                "Non è stato possibile aggiornare la cronologia su questo PC."));
        refresh();
    }
}
