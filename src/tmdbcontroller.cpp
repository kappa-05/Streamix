#include "tmdbcontroller.h"
#include "appversion.h"

#include "credentialvault.h"

#include <QDateTime>
#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QJsonArray>
#include <QJsonDocument>
#include <QNetworkReply>
#include <QNetworkRequest>
#include <QRegularExpression>
#include <QSaveFile>
#include <QStandardPaths>
#include <QUrl>
#include <QUrlQuery>

#include <algorithm>
#include <cmath>
#include <memory>

namespace {

constexpr int kTmdbTimeoutMs = 8000;
constexpr qint64 kCacheTtlSeconds = 30LL * 24 * 60 * 60;
constexpr int kCacheMaxEntries = 500;
constexpr qint64 kMaxResponseBytes = 64LL * 1024 * 1024;
constexpr qint64 kFutureSkewSeconds = 300;

qint64 clampedInt64(double value, qint64 low, qint64 high)
{
    if (!std::isfinite(value))
        return low;
    return static_cast<qint64>(std::clamp(value, double(low), double(high)));
}

bool backupCorruptFile(const QString &path)
{
    const QFileInfo info(path);
    if (!info.exists() || info.size() <= 0)
        return false;
    const QString stamp = QDateTime::currentDateTime().toString(
        QStringLiteral("yyyyMMdd-HHmmss"));
    QString target = path + QStringLiteral(".corrupt-") + stamp;
    for (int i = 1; QFile::exists(target); ++i)
        target = path + QStringLiteral(".corrupt-") + stamp
            + QLatin1Char('-') + QString::number(i);
    return QFile::rename(path, target);
}

QString safeImageUrl(const QString &value)
{
    const QString clean = value.trimmed();
    const QUrl url(clean);
    if ((url.scheme() == QStringLiteral("https")
         || url.scheme() == QStringLiteral("http"))
        && !url.host().isEmpty() && !clean.contains(QLatin1Char(' '))
        && !clean.contains(QLatin1Char('\\')))
        return clean;
    return {};
}

QString sanitizeProviderText(const QString &value)
{
    QString clean = value.trimmed();
    static const QRegularExpression urlCredentials(
        QStringLiteral("://[^/\\s:@]+:[^/\\s@]+@"));
    clean.replace(urlCredentials, QStringLiteral("://\u2026@"));
    static const QRegularExpression sensitive(
        QStringLiteral("\\b(password|username|api_key|token)=[^&\\s]+"),
        QRegularExpression::CaseInsensitiveOption);
    clean.replace(sensitive, QStringLiteral("\\1=\u2026"));
    return clean;
}

bool metadataIsEmpty(const TmdbMetadata &metadata)
{
    return metadata.plot.isEmpty() && metadata.genre.isEmpty()
        && metadata.ratingText.isEmpty() && metadata.durationText.isEmpty()
        && metadata.director.isEmpty() && metadata.cast.isEmpty()
        && metadata.posterUrl.isEmpty() && metadata.backdropUrl.isEmpty();
}

QString protectionName()
{
    return CredentialVault::isPlatformVault()
        ? QStringLiteral("dpapi")
        : QStringLiteral("dev-only-base64");
}

QString languageCode(const QString &language)
{
    return language == QStringLiteral("en") ? QStringLiteral("en-US")
                                            : QStringLiteral("it-IT");
}

QString candidateTitle(const QJsonObject &candidate, bool isSeries)
{
    return candidate
        .value(isSeries ? QStringLiteral("name") : QStringLiteral("title"))
        .toString();
}

QString candidateOriginalTitle(const QJsonObject &candidate, bool isSeries)
{
    return candidate
        .value(isSeries ? QStringLiteral("original_name")
                        : QStringLiteral("original_title"))
        .toString();
}

QString candidateYear(const QJsonObject &candidate, bool isSeries)
{
    const QString date = candidate
                             .value(isSeries
                                        ? QStringLiteral("first_air_date")
                                        : QStringLiteral("release_date"))
                             .toString();
    return date.left(4);
}

int titleScore(const QString &normalizedQuery, const QString &normalizedTitle)
{
    if (normalizedQuery.isEmpty() || normalizedTitle.isEmpty())
        return 0;
    if (normalizedQuery == normalizedTitle)
        return 100;
    const QString &shorter = normalizedQuery.size() < normalizedTitle.size()
        ? normalizedQuery : normalizedTitle;
    const QString &longer = normalizedQuery.size() < normalizedTitle.size()
        ? normalizedTitle : normalizedQuery;
    const bool wordBoundary = longer.startsWith(shorter + QLatin1Char(' '))
        || longer.endsWith(QLatin1Char(' ') + shorter)
        || longer.contains(QLatin1Char(' ') + shorter + QLatin1Char(' '));
    if (wordBoundary
        && static_cast<double>(shorter.size()) / longer.size() >= 0.6)
        return 80;
    const QStringList queryTokens = normalizedQuery.split(QLatin1Char(' '));
    const QStringList titleTokens = normalizedTitle.split(QLatin1Char(' '));
    int common = 0;
    for (const QString &token : queryTokens) {
        if (titleTokens.contains(token))
            ++common;
    }
    const int total = static_cast<int>(queryTokens.size() + titleTokens.size())
        - common;
    if (total > 0 && static_cast<double>(common) / total >= 0.8)
        return 70;
    return 0;
}

QJsonObject metadataToJson(const TmdbMetadata &metadata)
{
    QJsonObject obj;
    obj.insert(QStringLiteral("plot"), metadata.plot);
    obj.insert(QStringLiteral("genre"), metadata.genre);
    obj.insert(QStringLiteral("ratingText"), metadata.ratingText);
    obj.insert(QStringLiteral("releaseYear"), metadata.releaseYear);
    obj.insert(QStringLiteral("durationText"), metadata.durationText);
    obj.insert(QStringLiteral("director"), metadata.director);
    obj.insert(QStringLiteral("cast"), metadata.cast);
    obj.insert(QStringLiteral("posterUrl"), metadata.posterUrl);
    obj.insert(QStringLiteral("backdropUrl"), metadata.backdropUrl);
    return obj;
}

TmdbMetadata metadataFromJson(const QJsonObject &obj)
{
    TmdbMetadata metadata;
    metadata.plot = sanitizeProviderText(
        obj.value(QStringLiteral("plot")).toString());
    metadata.genre = sanitizeProviderText(
        obj.value(QStringLiteral("genre")).toString());
    metadata.ratingText = obj.value(QStringLiteral("ratingText")).toString();
    metadata.releaseYear = obj.value(QStringLiteral("releaseYear")).toString();
    metadata.durationText = obj.value(QStringLiteral("durationText")).toString();
    metadata.director = sanitizeProviderText(
        obj.value(QStringLiteral("director")).toString());
    metadata.cast = sanitizeProviderText(
        obj.value(QStringLiteral("cast")).toString());
    metadata.posterUrl = safeImageUrl(
        obj.value(QStringLiteral("posterUrl")).toString());
    metadata.backdropUrl = safeImageUrl(
        obj.value(QStringLiteral("backdropUrl")).toString());
    return metadata;
}

}

TmdbController::TmdbController(const QString &dataDir, QObject *parent)
    : QObject(parent)
    , m_dataDir(dataDir.isEmpty()
                    ? QStandardPaths::writableLocation(
                          QStandardPaths::AppDataLocation)
                    : dataDir)
{
    m_settingsPath = QDir(m_dataDir).filePath(QStringLiteral("tmdb.json"));
    m_cachePath = QDir(m_dataDir).filePath(QStringLiteral("tmdb-cache.json"));
    loadSettings();
    loadCache();
}

void TmdbController::loadSettings()
{
    QFile file(m_settingsPath);
    if (!file.open(QIODevice::ReadOnly))
        return;
    const QByteArray bytes = file.readAll();
    file.close();
    const QJsonDocument doc = QJsonDocument::fromJson(bytes);
    if (!doc.isObject()) {
        if (!bytes.trimmed().isEmpty())
            backupCorruptFile(m_settingsPath);
        return;
    }
    const QJsonObject root = doc.object();
    m_enabled = root.value(QStringLiteral("enabled")).toBool(false);
    const QString language = root.value(QStringLiteral("language")).toString();
    if (language == QStringLiteral("en") || language == QStringLiteral("it"))
        m_language = language;
    const QByteArray blob = QByteArray::fromBase64(
        root.value(QStringLiteral("keyProtected")).toString().toLatin1());
    if (!blob.isEmpty()) {
        if (const auto key = CredentialVault::unprotect(blob))
            m_key = key->trimmed();
    }
}

bool TmdbController::persistSettings() const
{
    if (!QDir().mkpath(m_dataDir))
        return false;
    QJsonObject root;
    root.insert(QStringLiteral("version"), 1);
    root.insert(QStringLiteral("enabled"), m_enabled);
    root.insert(QStringLiteral("language"), m_language);
    const QByteArray protectedKey = CredentialVault::protect(m_key);
    if (!m_key.isEmpty() && protectedKey.isEmpty())
        return false;
    root.insert(QStringLiteral("keyProtected"),
                QString::fromLatin1(protectedKey.toBase64()));
    root.insert(QStringLiteral("protection"), protectionName());
    QSaveFile file(m_settingsPath);
    if (!file.open(QIODevice::WriteOnly))
        return false;
    const QByteArray bytes = QJsonDocument(root).toJson(QJsonDocument::Indented);
    if (file.write(bytes) != bytes.size())
        return false;
    return file.commit();
}

void TmdbController::setEnabled(bool enabled)
{
    if (m_enabled == enabled)
        return;
    const bool previous = m_enabled;
    m_enabled = enabled;
    if (!persistSettings()) {
        m_enabled = previous;
        setLastError(QStringLiteral(
            "Impossibile salvare le impostazioni TMDB."));
    }
    emit changed();
}

bool TmdbController::saveKey(const QString &key)
{
    const QString clean = key.trimmed();
    if (clean.isEmpty())
        return false;
    const QString previous = m_key;
    m_key = clean;
    const bool saved = persistSettings();
    if (!saved) {
        m_key = previous;
        m_lastError = QStringLiteral(
            "Impossibile salvare la chiave TMDB nella cassaforte Windows: "
            "chiave non impostata.");
    } else {
        m_lastError.clear();
    }
    emit changed();
    return saved;
}

void TmdbController::removeKey()
{
    if (m_key.isEmpty())
        return;
    const QString previous = m_key;
    m_key.clear();
    if (!persistSettings()) {
        m_key = previous;
        m_lastError = QStringLiteral(
            "Impossibile rimuovere la chiave TMDB salvata.");
    } else {
        m_lastError.clear();
    }
    emit changed();
}

void TmdbController::setLanguage(const QString &language)
{
    const QString clean = language == QStringLiteral("en")
        ? QStringLiteral("en") : QStringLiteral("it");
    if (m_language == clean)
        return;
    const QString previous = m_language;
    m_language = clean;
    if (!persistSettings()) {
        m_language = previous;
        setLastError(QStringLiteral(
            "Impossibile salvare le impostazioni TMDB."));
    }
    emit changed();
}

void TmdbController::setLastError(const QString &error)
{
    if (m_lastError == error)
        return;
    m_lastError = error;
    emit changed();
}

void TmdbController::loadCache()
{
    QFile file(m_cachePath);
    if (!file.open(QIODevice::ReadOnly))
        return;
    const QByteArray bytes = file.readAll();
    file.close();
    const QJsonDocument doc = QJsonDocument::fromJson(bytes);
    if (!doc.isObject()) {
        if (!bytes.trimmed().isEmpty())
            backupCorruptFile(m_cachePath);
        return;
    }
    for (const QJsonValue &value
         : doc.object().value(QStringLiteral("entries")).toArray()) {
        if (!value.isObject())
            continue;
        const QJsonObject obj = value.toObject();
        CacheEntry entry;
        entry.key = obj.value(QStringLiteral("key")).toString();
        entry.fetchedAt = clampedInt64(
            obj.value(QStringLiteral("fetchedAt")).toDouble(), 0,
            QDateTime::currentSecsSinceEpoch() + kFutureSkewSeconds + 1);
        entry.metadata = metadataFromJson(
            obj.value(QStringLiteral("data")).toObject());
        if (!entry.key.isEmpty() && !metadataIsEmpty(entry.metadata))
            m_cache.append(entry);
    }
    pruneCache();
}

void TmdbController::pruneCache()
{
    const qint64 now = QDateTime::currentSecsSinceEpoch();
    m_cache.erase(std::remove_if(m_cache.begin(), m_cache.end(),
                                 [now](const CacheEntry &entry) {
                                     return entry.fetchedAt <= 0
                                         || entry.fetchedAt
                                             > now + kFutureSkewSeconds
                                         || now - entry.fetchedAt
                                             > kCacheTtlSeconds;
                                 }),
                  m_cache.end());
    std::sort(m_cache.begin(), m_cache.end(),
              [](const CacheEntry &a, const CacheEntry &b) {
                  return a.fetchedAt > b.fetchedAt;
              });
    while (m_cache.size() > kCacheMaxEntries)
        m_cache.removeLast();
}

bool TmdbController::persistCache() const
{
    if (!QDir().mkpath(m_dataDir))
        return false;
    QJsonArray array;
    for (const CacheEntry &entry : m_cache) {
        QJsonObject obj;
        obj.insert(QStringLiteral("key"), entry.key);
        obj.insert(QStringLiteral("fetchedAt"),
                   static_cast<double>(entry.fetchedAt));
        obj.insert(QStringLiteral("data"), metadataToJson(entry.metadata));
        array.append(obj);
    }
    QJsonObject root;
    root.insert(QStringLiteral("version"), 1);
    root.insert(QStringLiteral("entries"), array);
    QSaveFile file(m_cachePath);
    if (!file.open(QIODevice::WriteOnly))
        return false;
    const QByteArray bytes = QJsonDocument(root).toJson(QJsonDocument::Compact);
    if (file.write(bytes) != bytes.size())
        return false;
    return file.commit();
}

std::optional<TmdbMetadata> TmdbController::cached(const QString &key) const
{
    const qint64 now = QDateTime::currentSecsSinceEpoch();
    for (const CacheEntry &entry : m_cache) {
        if (entry.key == key && entry.fetchedAt > 0
            && entry.fetchedAt <= now + kFutureSkewSeconds
            && now - entry.fetchedAt <= kCacheTtlSeconds
            && !metadataIsEmpty(entry.metadata))
            return entry.metadata;
    }
    return std::nullopt;
}

void TmdbController::storeInCache(const QString &key,
                                  const TmdbMetadata &metadata)
{
    if (metadataIsEmpty(metadata))
        return;
    m_cache.erase(std::remove_if(m_cache.begin(), m_cache.end(),
                                 [&key](const CacheEntry &entry) {
                                     return entry.key == key;
                                 }),
                  m_cache.end());
    m_cache.prepend(
        {key, QDateTime::currentSecsSinceEpoch(), metadata});
    pruneCache();
    persistCache();
    emit changed();
}

void TmdbController::clearCache()
{
    m_cache.clear();
    persistCache();
    emit changed();
}

QString TmdbController::cleanTitle(const QString &rawTitle, QString *yearOut)
{
    QString title = rawTitle.trimmed();
    if (yearOut)
        yearOut->clear();

    static const QRegularExpression yearPattern(
        QStringLiteral("\\((19\\d\\d|20\\d\\d)\\)"));
    const QRegularExpressionMatch yearMatch = yearPattern.match(title);
    if (yearMatch.hasMatch() && yearOut)
        *yearOut = yearMatch.captured(1);

    static const QRegularExpression bracketPattern(
        QStringLiteral("[\\[\\(][^\\]\\)]*[\\]\\)]"));
    title.remove(bracketPattern);

    static const QRegularExpression pipePrefixPattern(
        QStringLiteral("^\\s*(?:[A-Za-z]{2,3}\\s*\\|\\s*)+"));
    title.remove(pipePrefixPattern);
    static const QRegularExpression languagePrefixPattern(
        QStringLiteral(
            "^\\s*(?:IT|ITA|EN|ENG|ES|ESP|FR|FRA|DE|DEU|PT|POR|NL|NLD|"
            "PL|POL|RU|RUS|TR|TUR|AR|ARA|SV|SWE|DA|DAN|NO|NOR|FI|FIN|"
            "EL|ELL|HU|HUN|CS|CES|SK|SVK|HR|HRV|SR|SRP|BG|BUL|RO|RON|"
            "UK|UKR|JA|JPN|KO|KOR|ZH|ZHO|HI|HIN)\\s*[-–:]\\s*"),
        QRegularExpression::CaseInsensitiveOption);
    while (true) {
        const QString before = title;
        title.remove(languagePrefixPattern);
        if (title == before)
            break;
    }

    static const QRegularExpression episodePattern(
        QStringLiteral("\\bS\\d{1,2}\\s*E\\d{1,3}\\b"),
        QRegularExpression::CaseInsensitiveOption);
    title.remove(episodePattern);
    static const QRegularExpression episodeCrossPattern(
        QStringLiteral("\\b\\d{1,2}x\\d{1,3}\\b"),
        QRegularExpression::CaseInsensitiveOption);
    title.remove(episodeCrossPattern);
    static const QRegularExpression resolutionPattern(
        QStringLiteral("\\b\\d{3,4}x\\d{3,4}\\b"));
    title.remove(resolutionPattern);

    title.replace(QLatin1Char('.'), QLatin1Char(' '));
    title.replace(QLatin1Char('_'), QLatin1Char(' '));

    static const QRegularExpression tagPattern(
        QStringLiteral("\\b(?:4K|UHD|FHD|HD|SD|2160p|1440p|1080p|720p|576p|480p|360p|HEVC|H\\.?264|H\\.?265|x264|x265|"
                       "10bit|HDR|DV|WEB[- ]?DL|WEBRip|BluRay|BDRip|DVDRip|"
                       "ITA|ENG|MULTI|SUB[- ]?ITA|AC3|EAC3|DTS|AAC)\\b"),
        QRegularExpression::CaseInsensitiveOption);
    title.remove(tagPattern);

    static const QRegularExpression trailingYearPattern(
        QStringLiteral("\\s+(19\\d\\d|20\\d\\d)\\s*$"));
    const QRegularExpressionMatch trailing = trailingYearPattern.match(title);
    if (trailing.hasMatch()) {
        if (yearOut && yearOut->isEmpty())
            *yearOut = trailing.captured(1);
        title.remove(trailingYearPattern);
    }

    title = title.simplified();
    while (!title.isEmpty()
           && QStringLiteral("-–—:|").contains(title.back()))
        title.chop(1);
    return title.trimmed();
}

QString TmdbController::normalizeTitle(const QString &title)
{
    const QString decomposed = title.normalized(QString::NormalizationForm_D);
    QString result;
    result.reserve(decomposed.size());
    for (const QChar ch : decomposed) {
        if (ch.category() == QChar::Mark_NonSpacing)
            continue;
        if (ch.isLetterOrNumber())
            result.append(ch.toLower());
        else if (!result.isEmpty() && !result.endsWith(QLatin1Char(' ')))
            result.append(QLatin1Char(' '));
    }
    return result.trimmed();
}

int TmdbController::matchScore(const QString &queryTitle,
                               const QString &queryYear,
                               const QJsonObject &candidate, bool isSeries)
{
    const QString normalizedQuery = normalizeTitle(queryTitle);
    int score = titleScore(
        normalizedQuery, normalizeTitle(candidateTitle(candidate, isSeries)));
    score = std::max(score,
                     titleScore(normalizedQuery,
                                normalizeTitle(candidateOriginalTitle(
                                    candidate, isSeries))));
    if (score == 0)
        return 0;

    const QString year = candidateYear(candidate, isSeries);
    if (!queryYear.isEmpty() && !year.isEmpty()) {
        bool okQuery = false;
        bool okYear = false;
        const int queryYearNum = queryYear.toInt(&okQuery);
        const int yearNum = year.toInt(&okYear);
        if (okQuery && okYear) {
            const int diff = std::abs(queryYearNum - yearNum);
            if (diff == 0)
                score += 20;
            else if (diff == 1)
                score += 5;
            else if (diff > 2)
                return 0;
        }
    }
    return score;
}

std::optional<QJsonObject> TmdbController::pickBestMatch(
    const QString &queryTitle, const QString &queryYear, bool isSeries,
    const QVector<QJsonObject> &candidates)
{
    struct Scored {
        int score;
        double popularity;
        QJsonObject candidate;
    };
    QVector<Scored> scored;
    for (const QJsonObject &candidate : candidates) {
        const int score = matchScore(queryTitle, queryYear, candidate, isSeries);
        if (score >= 80) {
            scored.append({score,
                           std::isfinite(candidate.value(
                                             QStringLiteral("popularity"))
                                             .toDouble())
                               ? candidate.value(QStringLiteral("popularity"))
                                     .toDouble()
                               : 0.0,
                           candidate});
        }
    }
    if (scored.isEmpty())
        return std::nullopt;
    std::sort(scored.begin(), scored.end(),
              [](const Scored &a, const Scored &b) {
                  if (a.score != b.score)
                      return a.score > b.score;
                  return a.popularity > b.popularity;
              });
    if (scored.size() > 1 && scored.first().score >= 100
        && scored.at(1).score == scored.first().score
        && normalizeTitle(candidateTitle(scored.first().candidate, isSeries))
            == normalizeTitle(candidateTitle(scored.at(1).candidate, isSeries))
        && candidateYear(scored.first().candidate, isSeries)
            != candidateYear(scored.at(1).candidate, isSeries))
        return std::nullopt;
    if (scored.size() > 1 && scored.first().score < 100
        && scored.at(1).score >= scored.first().score - 5
        && normalizeTitle(candidateTitle(scored.first().candidate, isSeries))
            != normalizeTitle(candidateTitle(scored.at(1).candidate, isSeries)))
        return std::nullopt;
    return scored.first().candidate;
}

TmdbMetadata TmdbController::parseDetails(const QJsonObject &data,
                                          bool isSeries)
{
    TmdbMetadata metadata;
    metadata.plot = sanitizeProviderText(
        data.value(QStringLiteral("overview")).toString());

    QStringList genres;
    for (const QJsonValue &value
         : data.value(QStringLiteral("genres")).toArray()) {
        const QString name = sanitizeProviderText(value.toObject()
                                 .value(QStringLiteral("name"))
                                 .toString());
        if (!name.isEmpty())
            genres.append(name);
    }
    metadata.genre = genres.join(QStringLiteral(", "));

    const double vote = std::isfinite(
        data.value(QStringLiteral("vote_average")).toDouble())
        ? std::clamp(data.value(QStringLiteral("vote_average")).toDouble(),
                     0.0, 10.0)
        : 0.0;
    if (vote > 0)
        metadata.ratingText = QString::number(vote, 'f', 1);

    metadata.releaseYear = candidateYear(data, isSeries);

    int runtime = static_cast<int>(clampedInt64(
        data.value(QStringLiteral("runtime")).toDouble(), 0, 100000));
    if (runtime <= 0) {
        const QJsonArray episodeRunTime =
            data.value(QStringLiteral("episode_run_time")).toArray();
        if (!episodeRunTime.isEmpty())
            runtime = static_cast<int>(clampedInt64(
                episodeRunTime.first().toDouble(), 0, 100000));
    }
    if (runtime > 0) {
        metadata.durationText = runtime >= 60
            ? QStringLiteral("%1 h %2 min")
                  .arg(runtime / 60)
                  .arg(runtime % 60, 2, 10, QLatin1Char('0'))
            : QStringLiteral("%1 min").arg(runtime);
    }

    const QString poster = data.value(QStringLiteral("poster_path")).toString().trimmed();
    if (poster.startsWith(QLatin1Char('/')) && !poster.startsWith(QStringLiteral("//")))
        metadata.posterUrl = safeImageUrl(
            QStringLiteral("https://image.tmdb.org/t/p/w500") + poster);
    const QString backdrop =
        data.value(QStringLiteral("backdrop_path")).toString().trimmed();
    if (backdrop.startsWith(QLatin1Char('/'))
        && !backdrop.startsWith(QStringLiteral("//")))
        metadata.backdropUrl = safeImageUrl(
            QStringLiteral("https://image.tmdb.org/t/p/w1280") + backdrop);

    QStringList directors;
    if (isSeries) {
        for (const QJsonValue &value
             : data.value(QStringLiteral("created_by")).toArray()) {
            const QString name = sanitizeProviderText(value.toObject()
                                     .value(QStringLiteral("name"))
                                     .toString());
            if (!name.isEmpty())
                directors.append(name);
        }
    }
    const QJsonObject credits = data.value(QStringLiteral("credits")).toObject();
    QStringList cast;
    for (const QJsonValue &value : credits.value(QStringLiteral("cast")).toArray()) {
        const QString name = sanitizeProviderText(value.toObject()
                                 .value(QStringLiteral("name"))
                                 .toString());
        if (!name.isEmpty() && cast.size() < 8)
            cast.append(name);
    }
    metadata.cast = cast.join(QStringLiteral(", "));
    if (directors.isEmpty()) {
        for (const QJsonValue &value
             : credits.value(QStringLiteral("crew")).toArray()) {
            const QJsonObject member = value.toObject();
            if (member.value(QStringLiteral("job")).toString()
                == QStringLiteral("Director")) {
                const QString name = sanitizeProviderText(
                    member.value(QStringLiteral("name")).toString());
                if (!name.isEmpty() && !directors.contains(name))
                    directors.append(name);
            }
        }
    }
    metadata.director = directors.join(QStringLiteral(", "));
    return metadata;
}

QString TmdbController::cacheKey(const QString &title, const QString &year,
                                 bool isSeries, const QString &language)
{
    return (isSeries ? QStringLiteral("tv|") : QStringLiteral("movie|"))
        + language + QLatin1Char('|') + year + QLatin1Char('|')
        + normalizeTitle(title);
}

void TmdbController::handleHttpError(int httpStatus)
{
    if (httpStatus == 401 || httpStatus == 403) {
        setLastError(QStringLiteral(
            "Chiave TMDB non valida o non autorizzata. Controllala in "
            "Impostazioni → Metadati."));
    } else if (httpStatus == 429) {
        setLastError(QStringLiteral(
            "TMDB ha limitato le richieste. Riprova più tardi."));
    } else if (httpStatus >= 400) {
        setLastError(QStringLiteral("TMDB ha risposto con un errore (HTTP %1).")
                         .arg(httpStatus));
    } else {
        setLastError(QStringLiteral(
            "Impossibile raggiungere TMDB. Controlla la connessione."));
    }
}

void TmdbController::cancelEnrich()
{
    m_hasActiveToken = false;
}

void TmdbController::enrich(quint64 token, const QString &rawTitle,
                            const QString &year, bool isSeries)
{
    m_activeToken = token;
    m_hasActiveToken = true;
    if (!m_enabled || m_key.isEmpty())
        return;

    QString titleYear;
    const QString title = cleanTitle(rawTitle, &titleYear);
    if (title.isEmpty())
        return;
    const QString effectiveYear = !year.isEmpty() ? year : titleYear;
    const QString key = cacheKey(title, effectiveYear, isSeries, m_language);
    if (const auto hit = cached(key)) {
        emit enrichmentReady(token, *hit);
        return;
    }

    QUrl url(m_baseUrl + (isSeries ? QStringLiteral("/search/tv")
                                   : QStringLiteral("/search/movie")));
    QUrlQuery query;
    const bool bearerToken = m_key.size() > 50 && m_key.contains(QLatin1Char('.'));
    if (!bearerToken)
        query.addQueryItem(QStringLiteral("api_key"), m_key);
    query.addQueryItem(QStringLiteral("query"), title);
    query.addQueryItem(QStringLiteral("language"), languageCode(m_language));
    query.addQueryItem(QStringLiteral("include_adult"), QStringLiteral("false"));
    if (!effectiveYear.isEmpty()) {
        query.addQueryItem(isSeries ? QStringLiteral("first_air_date_year")
                                    : QStringLiteral("year"),
                           effectiveYear);
    }
    url.setQuery(query);

    QNetworkRequest request(url);
    request.setTransferTimeout(kTmdbTimeoutMs);
    request.setRawHeader("Accept", "application/json");
    request.setRawHeader("User-Agent", STREAMIX_USER_AGENT);
    if (bearerToken)
        request.setRawHeader("Authorization",
                             QByteArrayLiteral("Bearer ") + m_key.toUtf8());

    QNetworkReply *reply = m_network.get(request);
    auto buffer = std::make_shared<QByteArray>();
    auto tooBig = std::make_shared<bool>(false);
    connect(reply, &QNetworkReply::readyRead, this,
            [reply, buffer, tooBig]() {
                buffer->append(reply->readAll());
                if (buffer->size() > kMaxResponseBytes) {
                    *tooBig = true;
                    reply->abort();
                }
            });
    connect(reply, &QNetworkReply::finished, this,
            [this, reply, buffer, tooBig, token, title, effectiveYear, isSeries, key]() {
                reply->deleteLater();
                if (!m_hasActiveToken || token != m_activeToken)
                    return;
                if (reply->isOpen())
                    buffer->append(reply->readAll());
                const QByteArray body = *buffer;
                if (*tooBig || body.size() > kMaxResponseBytes) {
                    handleHttpError(0);
                    return;
                }
                const int httpStatus =
                    reply->attribute(QNetworkRequest::HttpStatusCodeAttribute)
                        .toInt();
                if (reply->error() != QNetworkReply::NoError
                    || httpStatus >= 400) {
                    handleHttpError(httpStatus);
                    return;
                }
                const QJsonDocument doc = QJsonDocument::fromJson(body);
                if (!doc.isObject()) {
                    handleHttpError(0);
                    return;
                }
                QVector<QJsonObject> candidates;
                for (const QJsonValue &value : doc.object()
                                                   .value(QStringLiteral("results"))
                                                   .toArray()) {
                    if (value.isObject())
                        candidates.append(value.toObject());
                }
                const auto best = pickBestMatch(title, effectiveYear, isSeries,
                                                candidates);
                if (!best) {
                    setLastError(QString());
                    return;
                }
                const qint64 tmdbId = clampedInt64(
                    best->value(QStringLiteral("id")).toDouble(), 0,
                    9007199254740991LL);
                if (tmdbId <= 0)
                    return;
                fetchDetails(token, tmdbId, isSeries, key);
            });
}

void TmdbController::fetchDetails(quint64 token, qint64 tmdbId, bool isSeries,
                                  const QString &key)
{
    QUrl url(m_baseUrl
             + (isSeries ? QStringLiteral("/tv/%1") : QStringLiteral("/movie/%1"))
                   .arg(tmdbId));
    QUrlQuery query;
    const bool bearerToken = m_key.size() > 50 && m_key.contains(QLatin1Char('.'));
    if (!bearerToken)
        query.addQueryItem(QStringLiteral("api_key"), m_key);
    query.addQueryItem(QStringLiteral("language"), languageCode(m_language));
    query.addQueryItem(QStringLiteral("append_to_response"),
                       QStringLiteral("credits"));
    url.setQuery(query);

    QNetworkRequest request(url);
    request.setTransferTimeout(kTmdbTimeoutMs);
    request.setRawHeader("Accept", "application/json");
    request.setRawHeader("User-Agent", STREAMIX_USER_AGENT);
    if (bearerToken)
        request.setRawHeader("Authorization",
                             QByteArrayLiteral("Bearer ") + m_key.toUtf8());

    QNetworkReply *reply = m_network.get(request);
    auto buffer = std::make_shared<QByteArray>();
    auto tooBig = std::make_shared<bool>(false);
    connect(reply, &QNetworkReply::readyRead, this,
            [reply, buffer, tooBig]() {
                buffer->append(reply->readAll());
                if (buffer->size() > kMaxResponseBytes) {
                    *tooBig = true;
                    reply->abort();
                }
            });
    connect(reply, &QNetworkReply::finished, this,
            [this, reply, buffer, tooBig, token, isSeries, key]() {
                reply->deleteLater();
                if (!m_hasActiveToken || token != m_activeToken)
                    return;
                if (reply->isOpen())
                    buffer->append(reply->readAll());
                const QByteArray body = *buffer;
                if (*tooBig || body.size() > kMaxResponseBytes) {
                    handleHttpError(0);
                    return;
                }
                const int httpStatus =
                    reply->attribute(QNetworkRequest::HttpStatusCodeAttribute)
                        .toInt();
                if (reply->error() != QNetworkReply::NoError
                    || httpStatus >= 400) {
                    handleHttpError(httpStatus);
                    return;
                }
                const QJsonDocument doc = QJsonDocument::fromJson(body);
                if (!doc.isObject()) {
                    handleHttpError(0);
                    return;
                }
                const TmdbMetadata metadata =
                    parseDetails(doc.object(), isSeries);
                if (metadataIsEmpty(metadata))
                    return;
                setLastError(QString());
                storeInCache(key, metadata);
                emit enrichmentReady(token, metadata);
            });
}
