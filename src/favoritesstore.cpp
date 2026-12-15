#include "favoritesstore.h"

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

namespace {

QJsonObject entryToJson(const FavoriteEntry &entry)
{
    QJsonObject obj;
    obj.insert(QStringLiteral("key"), entry.key);
    obj.insert(QStringLiteral("type"), entry.type);
    obj.insert(QStringLiteral("contentId"), entry.contentId);
    obj.insert(QStringLiteral("title"), entry.title);
    obj.insert(QStringLiteral("categoryId"), entry.categoryId);
    obj.insert(QStringLiteral("ratingText"), entry.ratingText);
    obj.insert(QStringLiteral("badgeText"), entry.badgeText);
    obj.insert(QStringLiteral("subtitle"), entry.subtitle);
    obj.insert(QStringLiteral("containerExtension"), entry.containerExtension);
    obj.insert(QStringLiteral("addedAt"), static_cast<double>(entry.addedAt));
    return obj;
}

FavoriteEntry entryFromJson(const QJsonObject &obj)
{
    FavoriteEntry entry;
    entry.key = obj.value(QStringLiteral("key")).toString();
    entry.type = obj.value(QStringLiteral("type")).toString();
    entry.contentId = obj.value(QStringLiteral("contentId")).toString();
    entry.title = obj.value(QStringLiteral("title")).toString();
    entry.categoryId = obj.value(QStringLiteral("categoryId")).toString();
    entry.ratingText = obj.value(QStringLiteral("ratingText")).toString();
    entry.badgeText = obj.value(QStringLiteral("badgeText")).toString();
    entry.subtitle = obj.value(QStringLiteral("subtitle")).toString();
    entry.containerExtension = obj.value(QStringLiteral("containerExtension")).toString();
    entry.addedAt = static_cast<qint64>(obj.value(QStringLiteral("addedAt")).toDouble());
    return entry;
}

} // namespace

FavoritesStore::FavoritesStore(const QString &dataDir)
    : m_dataDir(dataDir.isEmpty()
                    ? QStandardPaths::writableLocation(QStandardPaths::AppDataLocation)
                    : dataDir)
{
}

QString FavoritesStore::keyFor(const QString &type, const QString &contentId)
{
    return type + QLatin1Char(':') + contentId;
}

QString FavoritesStore::m3uContentId(const QString &streamUrl)
{
    return QString::fromLatin1(
        QCryptographicHash::hash(streamUrl.toUtf8(), QCryptographicHash::Sha256).toHex());
}

QString FavoritesStore::m3uKeyFor(const QString &type, const QString &streamUrl)
{
    return type + QStringLiteral(":m3u:") + m3uContentId(streamUrl);
}

QString FavoritesStore::filePath() const
{
    if (m_accountId.isEmpty())
        return {};
    const QString hash = QString::fromLatin1(
        QCryptographicHash::hash(m_accountId.toUtf8(), QCryptographicHash::Sha256).toHex());
    return QDir(m_dataDir).filePath(QStringLiteral("account-data/") + hash
                                    + QStringLiteral("/favorites.json"));
}

void FavoritesStore::setAccountId(const QString &accountId)
{
    if (m_accountId == accountId)
        return;
    m_accountId = accountId;
    m_entries.clear();
    load();
    notifyChanged();
}

void FavoritesStore::load()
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
        FavoriteEntry entry = entryFromJson(value.toObject());
        if (!entry.key.isEmpty() && !contains(entry.key))
            m_entries.append(entry);
    }
}

bool FavoritesStore::persist() const
{
    const QString path = filePath();
    if (path.isEmpty())
        return false;
    if (!QDir().mkpath(QFileInfo(path).absolutePath()))
        return false;
    QJsonArray array;
    for (const FavoriteEntry &entry : m_entries)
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

bool FavoritesStore::contains(const QString &key) const
{
    for (const FavoriteEntry &entry : m_entries) {
        if (entry.key == key)
            return true;
    }
    return false;
}

bool FavoritesStore::toggle(const FavoriteEntry &entry)
{
    if (m_accountId.isEmpty() || entry.key.isEmpty())
        return false;
    if (contains(entry.key)) {
        remove(entry.key);
        return false;
    }
    FavoriteEntry stored = entry;
    if (stored.addedAt <= 0)
        stored.addedAt = QDateTime::currentMSecsSinceEpoch();
    m_entries.prepend(stored);
    persist();
    notifyChanged();
    return true;
}

bool FavoritesStore::remove(const QString &key)
{
    QList<FavoriteEntry> kept;
    for (const FavoriteEntry &entry : m_entries) {
        if (entry.key != key)
            kept.append(entry);
    }
    if (kept.size() == m_entries.size())
        return false;
    m_entries = kept;
    const bool ok = persist();
    notifyChanged();
    return ok;
}
