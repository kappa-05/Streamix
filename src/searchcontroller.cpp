#include "searchcontroller.h"

#include "librarycontroller.h"

#include <QPointer>
#include <QVarLengthArray>

#include <algorithm>

namespace {

int levenshteinBounded(const QString &a, const QString &b, int maxDistance)
{
    if (std::abs(a.size() - b.size()) > maxDistance)
        return maxDistance + 1;
    QVarLengthArray<int, 64> previousPrevious(b.size() + 1);
    QVarLengthArray<int, 64> previous(b.size() + 1);
    QVarLengthArray<int, 64> current(b.size() + 1);
    for (int j = 0; j <= b.size(); ++j)
        previous[j] = j;
    for (int i = 1; i <= a.size(); ++i) {
        current[0] = i;
        int rowMin = current[0];
        for (int j = 1; j <= b.size(); ++j) {
            current[j] = std::min({current[j - 1] + 1, previous[j] + 1,
                                   previous[j - 1]
                                       + (a.at(i - 1) == b.at(j - 1) ? 0 : 1)});
            if (i > 1 && j > 1 && a.at(i - 1) == b.at(j - 2)
                && a.at(i - 2) == b.at(j - 1)) {
                current[j] = std::min(current[j], previousPrevious[j - 2] + 1);
            }
            rowMin = std::min(rowMin, current[j]);
        }
        if (rowMin > maxDistance)
            return maxDistance + 1;
        std::swap(previousPrevious, previous);
        std::swap(previous, current);
    }
    return previous[b.size()];
}

}

SearchModel::SearchModel(QObject *parent)
    : QAbstractListModel(parent)
{
}

int SearchModel::rowCount(const QModelIndex &parent) const
{
    return parent.isValid() ? 0 : m_results.size();
}

QVariant SearchModel::data(const QModelIndex &index, int role) const
{
    if (!index.isValid() || index.row() < 0 || index.row() >= m_results.size())
        return {};
    const SearchResult &result = m_results.at(index.row());
    switch (role) {
    case TypeRole:
        return result.type;
    case TitleRole:
        return result.item.name;
    case IconUrlRole:
        return result.item.iconUrl;
    case RatingTextRole:
        return result.item.ratingText;
    case BadgeTextRole:
        return result.item.badgeText;
    case SubtitleRole:
        return result.item.subtitle;
    case YearRole:
        return result.item.year;
    case TypeBadgeRole:
        return result.type == QStringLiteral("live") ? QStringLiteral("TV")
               : result.type == QStringLiteral("vod") ? QStringLiteral("FILM")
                                                      : QStringLiteral("SERIE");
    case IsFavoriteRole:
        return index.row() < m_favorites.size() && m_favorites.at(index.row());
    case GenreRole:
        return result.item.genre;
    case PlotRole:
        return result.item.plot;
    default:
        return {};
    }
}

QHash<int, QByteArray> SearchModel::roleNames() const
{
    return {{TypeRole, "type"},
            {TitleRole, "title"},
            {IconUrlRole, "iconUrl"},
            {RatingTextRole, "ratingText"},
            {BadgeTextRole, "badgeText"},
            {SubtitleRole, "subtitle"},
            {YearRole, "year"},
            {TypeBadgeRole, "typeBadge"},
            {IsFavoriteRole, "isFavorite"},
            {GenreRole, "genre"},
            {PlotRole, "plot"}};
}

void SearchModel::setResults(QVector<SearchResult> results,
                             const QVector<bool> &favorites)
{
    beginResetModel();
    m_results = std::move(results);
    m_favorites = favorites;
    endResetModel();
    emit countChanged();
}

void SearchModel::setFavorites(const QVector<bool> &favorites)
{
    if (m_favorites == favorites)
        return;
    m_favorites = favorites;
    if (!m_results.isEmpty())
        emit dataChanged(index(0), index(m_results.size() - 1), {IsFavoriteRole});
}

SearchController::SearchController(CatalogController *catalog,
                                   LibraryController *library, QObject *parent)
    : QObject(parent)
    , m_catalog(catalog)
    , m_library(library)
{
    m_debounce.setSingleShot(true);
    m_debounce.setInterval(200);
    connect(&m_debounce, &QTimer::timeout, this, [this]() {
        m_debouncedQuery = m_query;
        runSearch();
    });
    m_indexTimer.setSingleShot(true);
    m_indexTimer.setInterval(300);
    connect(&m_indexTimer, &QTimer::timeout, this,
            [this]() { startIndexBuild(); });
    connect(m_catalog, &CatalogController::stateChanged, this, [this]() {
        if (indexReady()) {
            emit stateChanged();
            return;
        }
        if (m_indexedAccountId != currentAccountId())
            m_model.setResults({}, {});
        if (hasQuery())
            m_searchPending = true;
        scheduleIndexBuild();
        emit stateChanged();
    });
    connect(m_library, &LibraryController::stateChanged, this,
            [this]() { refreshFavorites(); });
    scheduleIndexBuild();
}

SearchController::~SearchController()
{
    ++m_indexGeneration;
    if (m_indexThread.joinable())
        m_indexThread.join();
}

bool SearchController::indexReady() const
{
    return m_indexBuilt && m_indexedRevision == m_catalog->revision();
}

QString SearchController::currentAccountId() const
{
    const auto account = m_catalog->account();
    return account ? account->id : QString();
}

void SearchController::scheduleIndexBuild()
{
    if (!indexReady() && !m_indexBuilding)
        m_indexTimer.start();
}

bool SearchController::loading() const
{
    return m_catalog->loading() || m_indexBuilding || m_indexTimer.isActive();
}

QString SearchController::errorText() const
{
    const QString errors[3] = {m_catalog->liveError(), m_catalog->vodError(),
                               m_catalog->seriesError()};
    for (const QString &error : errors) {
        if (!error.isEmpty())
            return error.split(QLatin1Char('\n')).first();
    }
    return {};
}

void SearchController::setQuery(const QString &query)
{
    if (m_query == query)
        return;
    m_query = query;
    emit stateChanged();
    m_debounce.start();
}

void SearchController::setFilter(const QString &filter)
{
    if (m_filter == filter)
        return;
    m_filter = filter;
    runSearch();
}

void SearchController::openResult(int index)
{
    if (index < 0 || index >= m_model.results().size())
        return;
    const SearchResult &result = m_model.results().at(index);
    emit openItemRequested(result.type, result.item);
}

void SearchController::playResult(int index)
{
    if (index < 0 || index >= m_model.results().size())
        return;
    const SearchResult &result = m_model.results().at(index);
    emit quickPlayItemRequested(result.type, result.item);
}

void SearchController::detailsResult(int index)
{
    if (index < 0 || index >= m_model.results().size())
        return;
    const SearchResult &result = m_model.results().at(index);
    emit detailsItemRequested(result.type, result.item);
}

void SearchController::toggleFavorite(int index)
{
    if (index < 0 || index >= m_model.results().size())
        return;
    const SearchResult &result = m_model.results().at(index);
    emit favoriteToggleRequested(result.type, result.item);
}

QString SearchController::normalize(const QString &value)
{
    bool ascii = true;
    for (const QChar ch : value) {
        if (ch.unicode() >= 0x80) {
            ascii = false;
            break;
        }
    }
    if (ascii) {
        QString out;
        out.reserve(value.size());
        bool lastWasSpace = true;
        for (const QChar ch : value) {
            ushort code = ch.unicode();
            if (code >= 'A' && code <= 'Z')
                code += 'a' - 'A';
            if ((code >= 'a' && code <= 'z') || (code >= '0' && code <= '9')) {
                out.append(QChar(code));
                lastWasSpace = false;
            } else if (!lastWasSpace) {
                out.append(QLatin1Char(' '));
                lastWasSpace = true;
            }
        }
        return out.trimmed();
    }
    const QString decomposed = value.normalized(QString::NormalizationForm_D);
    QString out;
    out.reserve(decomposed.size() + 4);
    bool lastWasSpace = true;
    const auto appendText = [&out, &lastWasSpace](const QString &text) {
        out.append(text);
        lastWasSpace = false;
    };
    for (int i = 0; i < decomposed.size();) {
        char32_t code = decomposed.at(i).unicode();
        int width = 1;
        if (QChar::isHighSurrogate(decomposed.at(i).unicode())
            && i + 1 < decomposed.size()
            && QChar::isLowSurrogate(decomposed.at(i + 1).unicode())) {
            code = QChar::surrogateToUcs4(decomposed.at(i).unicode(),
                                          decomposed.at(i + 1).unicode());
            width = 2;
        }
        i += width;
        if ((code >= 0x0300 && code <= 0x036F)
            || QChar::category(code) == QChar::Mark_NonSpacing
            || QChar::category(code) == QChar::Mark_SpacingCombining
            || QChar::category(code) == QChar::Mark_Enclosing)
            continue;
        const char32_t lower = QChar::toLower(code);
        switch (lower) {
        case 0x00DF:
            appendText(QStringLiteral("ss"));
            continue;
        case 0x00E6:
            appendText(QStringLiteral("ae"));
            continue;
        case 0x0153:
            appendText(QStringLiteral("oe"));
            continue;
        case 0x00F8:
            appendText(QStringLiteral("o"));
            continue;
        case 0x0111:
        case 0x00F0:
            appendText(QStringLiteral("d"));
            continue;
        case 0x0142:
            appendText(QStringLiteral("l"));
            continue;
        case 0x00FE:
            appendText(QStringLiteral("th"));
            continue;
        default:
            break;
        }
        if (QChar::isLetterOrNumber(lower)) {
            out.append(QString::fromUcs4(&lower, 1));
            lastWasSpace = false;
        } else if (!lastWasSpace) {
            out.append(QLatin1Char(' '));
            lastWasSpace = true;
        }
    }
    return out.trimmed();
}

int SearchController::levenshtein(const QString &a, const QString &b)
{
    if (std::abs(a.size() - b.size()) > 2)
        return 3;
    const int distance = levenshteinBounded(a, b, 2);
    return distance > 2 ? 3 : distance;
}

void SearchController::startIndexBuild()
{
    m_indexTimer.stop();
    if (indexReady() || m_indexBuilding)
        return;
    const QString types[3] = {QStringLiteral("live"), QStringLiteral("vod"),
                              QStringLiteral("series")};
    CatalogSnapshot snapshot;
    for (int i = 0; i < 3; ++i) {
        snapshot.items[i] = m_catalog->items(types[i]);
        snapshot.categories[i] = m_catalog->categories(types[i]);
        snapshot.total += snapshot.items[i].size();
    }
    const quint64 generation = ++m_indexGeneration;
    const quint64 revision = m_catalog->revision();
    const QString accountId = currentAccountId();
    if (snapshot.total < 3000) {
        installIndex(buildIndex(snapshot), generation, revision, accountId);
        return;
    }
    m_indexBuilding = true;
    emit stateChanged();
    QPointer<SearchController> guard(this);
    m_indexThread = std::thread(
        [guard, snapshot = std::move(snapshot), generation, revision,
         accountId]() mutable {
            IndexData data = buildIndex(snapshot);
            if (!guard)
                return;
            QMetaObject::invokeMethod(
                guard.data(),
                [guard, data = std::move(data), generation, revision,
                 accountId]() mutable {
                    if (guard)
                        guard->installIndex(std::move(data), generation,
                                            revision, accountId);
                },
                Qt::QueuedConnection);
        });
}

void SearchController::installIndex(IndexData data, quint64 generation,
                                    quint64 revision,
                                    const QString &accountId)
{
    m_indexBuilding = false;
    if (m_indexThread.joinable())
        m_indexThread.join();
    if (generation != m_indexGeneration || revision != m_catalog->revision()) {
        if (m_searchPending)
            startIndexBuild();
        else
            scheduleIndexBuild();
        emit stateChanged();
        return;
    }
    m_documents = std::move(data.documents);
    m_inverted = std::move(data.inverted);
    m_vocabulary = std::move(data.vocabulary);
    m_vocabularyByLength = std::move(data.vocabularyByLength);
    m_indexedRevision = revision;
    m_indexedAccountId = accountId;
    m_indexBuilt = true;
    if (m_searchPending) {
        m_searchPending = false;
        runSearch();
    } else {
        emit stateChanged();
    }
}

SearchController::IndexData SearchController::buildIndex(
    const CatalogSnapshot &snapshot)
{
    IndexData data;
    const QString types[3] = {QStringLiteral("live"), QStringLiteral("vod"),
                              QStringLiteral("series")};
    data.documents.reserve(snapshot.total);

    QHash<QString, QString> normalizedCache;
    const auto normalizeCached = [&normalizedCache](const QString &raw) {
        const auto it = normalizedCache.constFind(raw);
        if (it != normalizedCache.constEnd())
            return it.value();
        const QString field = normalize(raw);
        normalizedCache.insert(raw, field);
        return field;
    };

    for (int typeIndex = 0; typeIndex < 3; ++typeIndex) {
        const QString &type = types[typeIndex];
        QHash<QString, QString> categoryNames;
        for (const CatalogCategory &category : snapshot.categories[typeIndex])
            categoryNames.insert(category.id, category.name);
        for (const CatalogItem &item : snapshot.items[typeIndex]) {
            Document document;
            document.type = type;
            document.item = item;
            document.title = normalize(item.name);
            const QString fields[] = {document.title,
                                      normalize(item.id),
                                      normalizeCached(item.year),
                                      normalizeCached(item.genre),
                                      normalize(item.subtitle),
                                      normalize(item.plot),
                                      normalizeCached(
                                          categoryNames.value(item.categoryId))};
            const int index = data.documents.size();
            int joinedSize = 0;
            for (const QString &field : fields)
                joinedSize += field.size() + 1;
            document.joinedFields.reserve(joinedSize);
            for (const QString &field : fields) {
                if (field.isEmpty())
                    continue;
                if (!document.joinedFields.isEmpty())
                    document.joinedFields.append(QLatin1Char('\n'));
                document.joinedFields.append(field);
            }
            const QString &joined = document.joinedFields;
            int start = 0;
            for (int i = 0; i <= joined.size(); ++i) {
                if (i < joined.size() && joined.at(i) != QLatin1Char(' ')
                    && joined.at(i) != QLatin1Char('\n'))
                    continue;
                if (i > start) {
                    const QStringView token =
                        QStringView(joined).mid(start, i - start);
                    const auto posting = data.inverted.find(token);
                    if (posting == data.inverted.end()) {
                        Posting entry;
                        entry.lastDocument = index + 1;
                        entry.documents.append(index);
                        data.inverted.insert(QString(token), std::move(entry));
                    } else if (posting.value().lastDocument != index + 1) {
                        posting.value().lastDocument = index + 1;
                        posting.value().documents.append(index);
                    }
                }
                start = i + 1;
            }
            const QString &title = document.title;
            start = 0;
            for (int i = 0; i <= title.size(); ++i) {
                if (i < title.size() && title.at(i) != QLatin1Char(' '))
                    continue;
                if (i > start)
                    document.titleTokens.append(
                        QStringView(title).mid(start, i - start));
                start = i + 1;
            }
            data.documents.append(std::move(document));
        }
    }
    data.vocabulary = data.inverted.keys();
    std::sort(data.vocabulary.begin(), data.vocabulary.end());
    for (const QString &token : data.vocabulary)
        data.vocabularyByLength[token.size()].append(token);
    return data;
}

void SearchController::runSearch()
{
    const QString normalizedQuery = normalize(m_debouncedQuery);
    if (!indexReady()) {
        m_searchPending = !normalizedQuery.isEmpty();
        if (m_indexedAccountId != currentAccountId())
            m_model.setResults({}, {});
        startIndexBuild();
        emit stateChanged();
        return;
    }
    QVector<SearchResult> results;
    if (!normalizedQuery.isEmpty()) {
        const QStringList queryTokens =
            normalizedQuery.split(QLatin1Char(' '), Qt::SkipEmptyParts);

        QVector<QVector<int>> tokenMatches;
        bool noMatch = queryTokens.isEmpty();
        bool anyFuzzy = false;
        for (const QString &queryToken : queryTokens) {
            QVector<int> candidates;
            {
                auto it = std::lower_bound(m_vocabulary.constBegin(),
                                           m_vocabulary.constEnd(), queryToken);
                for (; it != m_vocabulary.constEnd()
                     && it->startsWith(queryToken); ++it)
                    candidates += m_inverted.value(*it).documents;
                std::sort(candidates.begin(), candidates.end());
                candidates.erase(std::unique(candidates.begin(), candidates.end()),
                                 candidates.end());
            }
            if (candidates.isEmpty() && queryToken.size() >= 3) {
                anyFuzzy = true;
                const int maxDistance = queryToken.size() >= 8 ? 2 : 1;
                int queryCounts[36] = {};
                bool queryAscii = true;
                for (const QChar ch : queryToken) {
                    const ushort code = ch.unicode();
                    if (code >= 'a' && code <= 'z')
                        queryCounts[code - 'a']++;
                    else if (code >= '0' && code <= '9')
                        queryCounts[26 + code - '0']++;
                    else
                        queryAscii = false;
                }
                for (int length = queryToken.size() - maxDistance;
                     length <= queryToken.size() + maxDistance; ++length) {
                    if (length < 3)
                        continue;
                    for (const QString &token :
                         m_vocabularyByLength.value(length)) {
                        int counts[36];
                        std::copy(std::begin(queryCounts),
                                  std::end(queryCounts), std::begin(counts));
                        int excess = 0;
                        if (queryAscii) {
                            for (const QChar ch : token) {
                                const ushort code = ch.unicode();
                                int slot = -1;
                                if (code >= 'a' && code <= 'z')
                                    slot = code - 'a';
                                else if (code >= '0' && code <= '9')
                                    slot = 26 + code - '0';
                                if (slot >= 0 && counts[slot] > 0)
                                    counts[slot]--;
                                else if (++excess > maxDistance)
                                    break;
                            }
                        }
                        if (excess <= maxDistance
                            && levenshteinBounded(queryToken, token, maxDistance)
                                   <= maxDistance)
                            candidates += m_inverted.value(token).documents;
                    }
                }
                std::sort(candidates.begin(), candidates.end());
                candidates.erase(std::unique(candidates.begin(), candidates.end()),
                                 candidates.end());
            }
            if (candidates.isEmpty()) {
                noMatch = true;
                break;
            }
            tokenMatches.append(std::move(candidates));
        }

        if (!noMatch) {
            std::sort(tokenMatches.begin(), tokenMatches.end(),
                      [](const QVector<int> &a, const QVector<int> &b) {
                          return a.size() < b.size();
                      });
            QVector<int> matching = tokenMatches.first();
            for (int i = 1; i < tokenMatches.size() && !matching.isEmpty(); ++i) {
                QVector<int> intersected;
                intersected.reserve(std::min(matching.size(),
                                             tokenMatches.at(i).size()));
                std::set_intersection(matching.constBegin(), matching.constEnd(),
                                      tokenMatches.at(i).constBegin(),
                                      tokenMatches.at(i).constEnd(),
                                      std::back_inserter(intersected));
                matching = std::move(intersected);
            }

            QVector<QPair<int, int>> scored;
            scored.reserve(matching.size());
            for (const int id : matching) {
                const Document &document = m_documents.at(id);
                if (m_filter != QStringLiteral("all") && document.type != m_filter)
                    continue;
                int score = 0;
                if (document.title == normalizedQuery)
                    score += 120;
                else if (document.title.startsWith(normalizedQuery))
                    score += 90;
                else if (document.title.contains(normalizedQuery))
                    score += 75;
                for (const QString &token : queryTokens)
                    score += document.titleTokens.contains(token) ? 35 : 10;
                if ((queryTokens.size() == 1 && !anyFuzzy)
                    || document.joinedFields.contains(normalizedQuery))
                    score += 10;
                scored.append({score, id});
            }
            const auto byScoreThenDocument = [](const QPair<int, int> &a,
                                                const QPair<int, int> &b) {
                return a.first != b.first ? a.first > b.first
                                          : a.second < b.second;
            };
            if (scored.size() > 500) {
                std::nth_element(scored.begin(), scored.begin() + 500,
                                 scored.end(), byScoreThenDocument);
                scored.resize(500);
            }
            std::sort(scored.begin(), scored.end(), byScoreThenDocument);
            results.reserve(scored.size());
            for (const auto &entry : scored) {
                const Document &document = m_documents.at(entry.second);
                results.append({document.type, document.item, entry.first});
            }
        }
    }

    QVector<bool> favorites;
    favorites.reserve(results.size());
    for (const SearchResult &result : results)
        favorites.append(m_library->isFavorite(result.item, result.type));
    m_model.setResults(std::move(results), favorites);
    emit stateChanged();
}

void SearchController::refreshFavorites()
{
    QVector<bool> favorites;
    favorites.reserve(m_model.results().size());
    for (const SearchResult &result : m_model.results())
        favorites.append(m_library->isFavorite(result.item, result.type));
    m_model.setFavorites(favorites);
}
