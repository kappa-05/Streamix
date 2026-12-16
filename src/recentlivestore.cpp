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

namespace {

constexpr int kRecentLiveMax = 12;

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
    std::sort(entries.begin(), entries.end(),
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
    if (!file.open(QIODevice::ReadOnly))
        return;
    const QJsonDocument doc = QJsonDocument::fromJson(file.readAll());
    if (!doc.isObject())
        return;
    QList<RecentLiveEntry> entries;
    for (const QJsonValue &value
         : doc.object().value(QStringLiteral("items")).toArray()) {
        const QJsonObject obj = value.toObject();
        RecentLiveEntry entry;
        entry.key = obj.value(QStringLiteral("key")).toString();
        entry.contentId = obj.value(QStringLiteral("contentId")).toString();
        entry.title = obj.value(QStringLiteral("title")).toString();
        entry.categoryId = obj.value(QStringLiteral("categoryId")).toString();
        entry.watchedAt = static_cast<qint64>(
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
    file.write(QJsonDocument(root).toJson(QJsonDocument::Compact));
    return file.commit();
}

void RecentLiveStore::record(const RecentLiveEntry &entry)
{
    if (m_accountId.isEmpty() || entry.key.isEmpty())
        return;
    RecentLiveEntry clean = entry;
    if (clean.watchedAt <= 0)
        clean.watchedAt = QDateTime::currentMSecsSinceEpoch();
    QList<RecentLiveEntry> entries = m_entries;
    entries.removeIf([&clean](const RecentLiveEntry &existing) {
        return existing.key == clean.key;
    });
    entries.prepend(clean);
    m_entries = normalized(entries);
    persist();
    if (m_onChanged)
        m_onChanged();
}

bool RecentLiveStore::remove(const QString &key)
{
    const qsizetype before = m_entries.size();
    m_entries.removeIf([&key](const RecentLiveEntry &entry) {
        return entry.key == key;
    });
    if (m_entries.size() == before)
        return false;
    persist();
    if (m_onChanged)
        m_onChanged();
    return true;
}
