#include "historystore.h"

#include <QCryptographicHash>
#include <QDateTime>
#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QSaveFile>
#include <QStandardPaths>

#include <algorithm>
#include <cmath>

namespace {

constexpr int kMaxEntries = 50;

QJsonObject entryToJson(const HistoryEntry &entry)
{
    QJsonObject obj;
    obj.insert(QStringLiteral("key"), entry.key);
    obj.insert(QStringLiteral("type"), entry.type);
    obj.insert(QStringLiteral("title"), entry.title);
    obj.insert(QStringLiteral("subtitle"), entry.subtitle);
    obj.insert(QStringLiteral("seriesName"), entry.seriesName);
    obj.insert(QStringLiteral("seasonNum"), entry.seasonNum);
    obj.insert(QStringLiteral("episodeNum"), entry.episodeNum);
    obj.insert(QStringLiteral("contentId"), entry.contentId);
    obj.insert(QStringLiteral("seriesId"), entry.seriesId);
    obj.insert(QStringLiteral("containerExtension"), entry.containerExtension);
    obj.insert(QStringLiteral("position"), entry.position);
    obj.insert(QStringLiteral("duration"), entry.duration);
    obj.insert(QStringLiteral("percent"), entry.percent);
    obj.insert(QStringLiteral("updatedAt"), static_cast<double>(entry.updatedAt));
    return obj;
}

HistoryEntry entryFromJson(const QJsonObject &obj)
{
    HistoryEntry entry;
    entry.key = obj.value(QStringLiteral("key")).toString();
    entry.type = obj.value(QStringLiteral("type")).toString();
    entry.title = obj.value(QStringLiteral("title")).toString();
    entry.subtitle = obj.value(QStringLiteral("subtitle")).toString();
    entry.seriesName = obj.value(QStringLiteral("seriesName")).toString();
    entry.seasonNum = obj.value(QStringLiteral("seasonNum")).toString();
    entry.episodeNum = obj.value(QStringLiteral("episodeNum")).toString();
    entry.contentId = obj.value(QStringLiteral("contentId")).toString();
    entry.seriesId = obj.value(QStringLiteral("seriesId")).toString();
    entry.containerExtension = obj.value(QStringLiteral("containerExtension")).toString();
    entry.position = obj.value(QStringLiteral("position")).toDouble();
    entry.duration = obj.value(QStringLiteral("duration")).toDouble();
    entry.percent = obj.value(QStringLiteral("percent")).toInt();
    entry.updatedAt = static_cast<qint64>(obj.value(QStringLiteral("updatedAt")).toDouble());
    return entry;
}

} // namespace

HistoryStore::HistoryStore(const QString &dataDir)
    : m_dataDir(dataDir.isEmpty()
                    ? QStandardPaths::writableLocation(QStandardPaths::AppDataLocation)
                    : dataDir)
{
}

bool HistoryStore::shouldSave(double position, double duration)
{
    return position > 10.0 && duration > 0.0 && std::isfinite(position)
        && std::isfinite(duration);
}

int HistoryStore::percentOf(double position, double duration)
{
    if (duration <= 0.0 || !std::isfinite(position) || !std::isfinite(duration))
        return 0;
    return std::clamp(static_cast<int>(std::floor(position / duration * 100.0)), 0, 100);
}

bool HistoryStore::isFinished(double position, double duration)
{
    return shouldSave(position, duration) && percentOf(position, duration) >= 96;
}

bool HistoryStore::isResumeValid(double position, double duration)
{
    return std::isfinite(position) && std::isfinite(duration) && position > 15.0
        && duration > 0.0 && position < duration - 30.0;
}

double HistoryStore::resumeSeekTarget(double position, double duration)
{
    if (duration <= 0.0)
        return std::max(0.0, position);
    return std::clamp(position, 0.0, std::max(0.0, duration - 2.0));
}

QString HistoryStore::vodKey(const QString &contentId)
{
    return QStringLiteral("vod:") + contentId;
}

QString HistoryStore::episodeKey(const QString &seriesId, const QString &episodeId)
{
    return QStringLiteral("series:") + seriesId + QLatin1Char(':') + episodeId;
}

QString HistoryStore::seriesItemKey(const QString &contentId)
{
    return QStringLiteral("series:") + contentId;
}

QString HistoryStore::filePath() const
{
    if (m_accountId.isEmpty())
        return {};
    // Stesso schema di AccountStore::accountDataDir: hash dell'id,
    // niente username/host in chiaro nei nomi cartella.
    const QString hash = QString::fromLatin1(
        QCryptographicHash::hash(m_accountId.toUtf8(), QCryptographicHash::Sha256).toHex());
    return QDir(m_dataDir).filePath(QStringLiteral("account-data/") + hash
                                    + QStringLiteral("/history.json"));
}

void HistoryStore::setAccountId(const QString &accountId)
{
    if (m_accountId == accountId)
        return;
    m_accountId = accountId;
    m_entries.clear();
    load();
    notifyChanged();
}

void HistoryStore::load()
{
    const QString path = filePath();
    if (path.isEmpty())
        return;
    QFile file(path);
    if (!file.open(QIODevice::ReadOnly))
        return;
    const QJsonDocument doc = QJsonDocument::fromJson(file.readAll());
    if (!doc.isObject())
        return;
    const QJsonArray array = doc.object().value(QStringLiteral("entries")).toArray();
    for (const QJsonValue &value : array) {
        if (!value.isObject())
            continue;
        HistoryEntry entry = entryFromJson(value.toObject());
        if (!entry.key.isEmpty() && m_entries.size() < kMaxEntries)
            m_entries.append(entry);
    }
}

bool HistoryStore::persist() const
{
    const QString path = filePath();
    if (path.isEmpty())
        return false;
    if (!QDir().mkpath(QFileInfo(path).absolutePath()))
        return false;
    QJsonArray array;
    for (const HistoryEntry &entry : m_entries)
        array.append(entryToJson(entry));
    QJsonObject root;
    root.insert(QStringLiteral("version"), 1);
    root.insert(QStringLiteral("entries"), array);
    QSaveFile file(path);
    if (!file.open(QIODevice::WriteOnly))
        return false;
    file.write(QJsonDocument(root).toJson(QJsonDocument::Indented));
    return file.commit();
}

std::optional<HistoryEntry> HistoryStore::find(const QString &key) const
{
    for (const HistoryEntry &entry : m_entries) {
        if (entry.key == key)
            return entry;
    }
    return std::nullopt;
}

bool HistoryStore::record(const HistoryEntry &entry)
{
    if (m_accountId.isEmpty() || entry.key.isEmpty())
        return false;
    if (!shouldSave(entry.position, entry.duration))
        return false;
    if (isFinished(entry.position, entry.duration))
        return remove(entry.key);

    HistoryEntry stored = entry;
    stored.position = std::floor(entry.position);
    stored.duration = std::floor(entry.duration);
    stored.percent = percentOf(entry.position, entry.duration);
    stored.updatedAt = QDateTime::currentMSecsSinceEpoch();

    QList<HistoryEntry> kept;
    kept.append(stored);
    for (const HistoryEntry &existing : m_entries) {
        if (existing.key != entry.key && kept.size() < kMaxEntries)
            kept.append(existing);
    }
    m_entries = kept;
    const bool ok = persist();
    notifyChanged();
    return ok;
}

bool HistoryStore::remove(const QString &key)
{
    QList<HistoryEntry> kept;
    for (const HistoryEntry &existing : m_entries) {
        if (existing.key != key)
            kept.append(existing);
    }
    if (kept.size() == m_entries.size())
        return false; // niente da rimuovere, niente scrittura
    m_entries = kept;
    const bool ok = persist();
    notifyChanged();
    return ok;
}
