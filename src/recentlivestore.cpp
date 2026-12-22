#include "recentlivestore.h"

#include <QCryptographicHash>
#include <QDateTime>
#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QSaveFile>
#include <QSet>
#include <QStandardPaths>

#include <algorithm>
#include <cmath>

namespace {

constexpr int kRecentLiveMax = 12;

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

qint64 safeTimestampMs(double value)
{
    const qint64 now = QDateTime::currentMSecsSinceEpoch();
    if (!std::isfinite(value) || value <= 0.0)
        return 0;
    if (value >= static_cast<double>(now))
        return now;
    return static_cast<qint64>(value);
}

}

RecentLiveStore::RecentLiveStore(const QString &dataDir)
    : m_dataDir(dataDir.isEmpty()
                    ? QStandardPaths::writableLocation(
                          QStandardPaths::AppDataLocation)
                    : dataDir)
{
}

QList<RecentLiveEntry> RecentLiveStore::normalized(
    QList<RecentLiveEntry> entries)
{
    for (RecentLiveEntry &entry : entries) {
        if (entry.watchedAt < 0)
            entry.watchedAt = 0;
    }
    std::stable_sort(entries.begin(), entries.end(),
                     [](const RecentLiveEntry &a, const RecentLiveEntry &b) {
                         return a.watchedAt > b.watchedAt;
                     });
    QList<RecentLiveEntry> result;
    QSet<QString> seen;
    for (const RecentLiveEntry &entry : entries) {
        if (entry.key.isEmpty() || entry.title.trimmed().isEmpty()
            || seen.contains(entry.key))
            continue;
        seen.insert(entry.key);
        result.append(entry);
        if (result.size() >= kRecentLiveMax)
            break;
    }
    return result;
}

void RecentLiveStore::setAccountId(const QString &accountId)
{
    if (m_accountId == accountId)
        return;
    m_accountId = accountId;
    m_entries.clear();
    m_corruptBackupPending = false;
    load();
}

QString RecentLiveStore::filePath() const
{
    if (m_accountId.isEmpty())
        return {};
    const QString hash = QString::fromLatin1(
        QCryptographicHash::hash(m_accountId.toUtf8(),
                                 QCryptographicHash::Sha256)
            .toHex());
    return QDir(m_dataDir).filePath(QStringLiteral("account-data/") + hash
                                    + QStringLiteral("/recent-live.json"));
}

void RecentLiveStore::load()
{
    const QString path = filePath();
    if (path.isEmpty())
        return;
    QFile file(path);
    if (!file.exists())
        return;
    if (!file.open(QIODevice::ReadOnly)) {
        m_corruptBackupPending = !backupCorruptFile(path);
        return;
    }
    const QByteArray bytes = file.readAll();
    file.close();
    if (bytes.trimmed().isEmpty())
        return;
    const QJsonDocument doc = QJsonDocument::fromJson(bytes);
    if (!doc.isObject()
        || !doc.object().value(QStringLiteral("items")).isArray()) {
        m_corruptBackupPending = !backupCorruptFile(path);
        return;
    }
    QList<RecentLiveEntry> entries;
    for (const QJsonValue &value
         : doc.object().value(QStringLiteral("items")).toArray()) {
        if (!value.isObject())
            continue;
        const QJsonObject obj = value.toObject();
        RecentLiveEntry entry;
        entry.key = obj.value(QStringLiteral("key")).toString();
        entry.contentId = obj.value(QStringLiteral("contentId")).toString();
        entry.title = obj.value(QStringLiteral("title")).toString();
        entry.categoryId = obj.value(QStringLiteral("categoryId")).toString();
        entry.watchedAt = safeTimestampMs(
            obj.value(QStringLiteral("watchedAt")).toDouble());
        entries.append(entry);
    }
    m_entries = normalized(entries);
}

bool RecentLiveStore::persist() const
{
    const QString path = filePath();
    if (path.isEmpty())
        return false;
    if (m_corruptBackupPending) {
        if (!backupCorruptFile(path))
            return false;
        m_corruptBackupPending = false;
    }
    if (!QDir().mkpath(QFileInfo(path).absolutePath()))
        return false;
    QJsonArray items;
    for (const RecentLiveEntry &entry : m_entries) {
        QJsonObject obj;
        obj.insert(QStringLiteral("key"), entry.key);
        obj.insert(QStringLiteral("contentId"), entry.contentId);
        obj.insert(QStringLiteral("title"), entry.title);
        obj.insert(QStringLiteral("categoryId"), entry.categoryId);
        obj.insert(QStringLiteral("watchedAt"),
                   static_cast<double>(entry.watchedAt));
        items.append(obj);
    }
    QJsonObject root;
    root.insert(QStringLiteral("version"), 1);
    root.insert(QStringLiteral("items"), items);
    QSaveFile file(path);
    if (!file.open(QIODevice::WriteOnly))
        return false;
    const QByteArray bytes = QJsonDocument(root).toJson(QJsonDocument::Compact);
    if (file.write(bytes) != bytes.size()) {
        file.cancelWriting();
        return false;
    }
    return file.commit();
}

bool RecentLiveStore::record(const RecentLiveEntry &entry)
{
    if (m_accountId.isEmpty() || entry.key.isEmpty()
        || entry.title.trimmed().isEmpty())
        return false;
    RecentLiveEntry clean = entry;
    const qint64 now = QDateTime::currentMSecsSinceEpoch();
    if (clean.watchedAt <= 0 || clean.watchedAt > now)
        clean.watchedAt = now;
    QList<RecentLiveEntry> entries = m_entries;
    entries.removeIf([&clean](const RecentLiveEntry &existing) {
        return existing.key == clean.key;
    });
    entries.prepend(clean);
    const QList<RecentLiveEntry> previous = m_entries;
    m_entries = normalized(entries);
    if (!persist()) {
        m_entries = previous;
        if (m_onChanged)
            m_onChanged();
        return false;
    }
    if (m_onChanged)
        m_onChanged();
    return true;
}

bool RecentLiveStore::remove(const QString &key)
{
    const QList<RecentLiveEntry> previous = m_entries;
    m_entries.removeIf([&key](const RecentLiveEntry &entry) {
        return entry.key == key;
    });
    if (m_entries.size() == previous.size())
        return false;
    if (!persist()) {
        m_entries = previous;
        if (m_onChanged)
            m_onChanged();
        return false;
    }
    if (m_onChanged)
        m_onChanged();
    return true;
}
