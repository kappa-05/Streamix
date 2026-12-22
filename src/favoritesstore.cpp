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

#include <cmath>

namespace {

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
    entry.addedAt = safeTimestampMs(obj.value(QStringLiteral("addedAt")).toDouble());
    return entry;
}

}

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
    m_corruptBackupPending = false;
    load();
    notifyChanged();
}

void FavoritesStore::load()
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
        || !doc.object().value(QStringLiteral("entries")).isArray()) {
        m_corruptBackupPending = !backupCorruptFile(path);
        return;
    }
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
    if (m_corruptBackupPending) {
        if (!backupCorruptFile(path))
            return false;
        m_corruptBackupPending = false;
    }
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
    const QByteArray bytes = QJsonDocument(root).toJson(QJsonDocument::Indented);
    if (file.write(bytes) != bytes.size()) {
        file.cancelWriting();
        return false;
    }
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
        // Rimozione fallita = resta preferito: il ritorno lo dice.
        return !remove(entry.key);
    }
    FavoriteEntry stored = entry;
    const qint64 now = QDateTime::currentMSecsSinceEpoch();
    if (stored.addedAt <= 0 || stored.addedAt > now)
        stored.addedAt = now;
    const QList<FavoriteEntry> previous = m_entries;
    m_entries.prepend(stored);
    if (!persist()) {
        m_entries = previous;
        notifyChanged();
        return false;
    }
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
    const QList<FavoriteEntry> previous = m_entries;
    m_entries = kept;
    if (!persist()) {
        m_entries = previous;
        notifyChanged();
        return false;
    }
    notifyChanged();
    return true;
}
