#include "accountstore.h"

#include "credentialvault.h"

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
#include <QUrl>

#include <cmath>

namespace {

// Nome del tipo di protezione scritto nel file, per onestà: su Windows
// è DPAPI, altrove (solo verifica in VM) è base64 senza protezione vera.
QString protectionName()
{
    return CredentialVault::isPlatformVault()
        ? QStringLiteral("dpapi")
        : QStringLiteral("dev-only-base64");
}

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

std::optional<QJsonObject> accountToJson(const Account &account)
{
    const QByteArray passwordBlob = CredentialVault::protect(account.password);
    const QByteArray m3uBlob = CredentialVault::protect(account.m3uUrl);
    // AVVISO: segreto non vuoto con blob vuoto = protezione fallita.
    // Salvarlo perderebbe la credenziale in silenzio: meglio fallire.
    if ((!account.password.isEmpty() && passwordBlob.isEmpty())
        || (!account.m3uUrl.isEmpty() && m3uBlob.isEmpty()))
        return std::nullopt;

    QJsonObject obj;
    obj.insert(QStringLiteral("id"), account.id);
    obj.insert(QStringLiteral("name"), account.name);
    obj.insert(QStringLiteral("accountType"), account.accountType);
    obj.insert(QStringLiteral("host"), account.host);
    obj.insert(QStringLiteral("username"), account.username);
    obj.insert(QStringLiteral("passwordProtected"),
               QString::fromLatin1(passwordBlob.toBase64()));
    obj.insert(QStringLiteral("m3uUrlProtected"),
               QString::fromLatin1(m3uBlob.toBase64()));
    obj.insert(QStringLiteral("protection"), protectionName());
    obj.insert(QStringLiteral("expDate"), account.expDate);
    obj.insert(QStringLiteral("isTrial"), QJsonValue::fromVariant(account.isTrial));
    obj.insert(QStringLiteral("activeCons"), QJsonValue::fromVariant(account.activeCons));
    obj.insert(QStringLiteral("maxCons"), QJsonValue::fromVariant(account.maxCons));
    obj.insert(QStringLiteral("status"), account.status);
    obj.insert(QStringLiteral("createdAt"), static_cast<double>(account.createdAt));
    return obj;
}

bool decodeProtected(const QJsonObject &obj, const QString &key, bool required,
                     bool protectionOk, QString *out)
{
    *out = QString();
    const QJsonValue field = obj.value(key);
    if (field.isUndefined())
        return !required;
    if (!field.isString())
        return false;
    const QString encoded = field.toString();
    if (encoded.isEmpty())
        return !required;
    if (!protectionOk)
        return false;
    const auto decoded = QByteArray::fromBase64Encoding(
        encoded.toLatin1(),
        QByteArray::AbortOnBase64DecodingErrors);
    if (!decoded || decoded.decoded.isEmpty())
        return false;
    const auto plain = CredentialVault::unprotect(decoded.decoded);
    if (!plain)
        return false;
    *out = *plain;
    return true;
}

Account accountFromJson(const QJsonObject &obj)
{
    Account account;
    account.id = obj.value(QStringLiteral("id")).toString();
    account.name = obj.value(QStringLiteral("name")).toString();
    account.accountType = obj.value(QStringLiteral("accountType")).toString(QStringLiteral("xtream"));
    account.host = obj.value(QStringLiteral("host")).toString();
    account.username = obj.value(QStringLiteral("username")).toString();
    account.expDate = obj.value(QStringLiteral("expDate")).toString();
    account.isTrial = obj.value(QStringLiteral("isTrial")).toVariant();
    account.activeCons = obj.value(QStringLiteral("activeCons")).toVariant();
    account.maxCons = obj.value(QStringLiteral("maxCons")).toVariant();
    account.status = obj.value(QStringLiteral("status")).toString();
    account.createdAt = safeTimestampMs(obj.value(QStringLiteral("createdAt")).toDouble());

    const QString protection = obj.value(QStringLiteral("protection")).toString();
    const bool protectionOk = protection.isEmpty()
        || protection == protectionName();
    const bool isM3u = account.accountType == QStringLiteral("m3u");
    const bool isXtream = account.accountType == QStringLiteral("xtream");
    QString password;
    QString m3uUrl;
    const bool passwordOk = decodeProtected(
        obj, QStringLiteral("passwordProtected"), isXtream, protectionOk, &password);
    const bool m3uOk = decodeProtected(
        obj, QStringLiteral("m3uUrlProtected"), isM3u, protectionOk, &m3uUrl);
    if ((isXtream || isM3u) && passwordOk && m3uOk) {
        account.password = password;
        account.m3uUrl = m3uUrl;
        account.credentialsReadable = true;
    } else {
        account.credentialsReadable = false;
    }
    return account;
}

// Vecchio formato id Xtream (fino alla 1.3): username@host, senza
// schema/porta/path. Il nuovo formato li include, quindi lo stesso
// account cambia id al primo login con la nuova versione.
QString legacyXtreamId(const Account &account)
{
    if (account.accountType != QStringLiteral("xtream")
        || account.username.isEmpty() || account.host.isEmpty())
        return {};
    const QString hostname = QUrl(account.host).host();
    if (hostname.isEmpty())
        return {};
    return account.username + QLatin1Char('@') + hostname;
}

QString hostWithoutScheme(const QString &host)
{
    QString clean = host.trimmed();
    const qsizetype schemeEnd = clean.indexOf(QStringLiteral("://"));
    if (schemeEnd >= 0)
        clean = clean.mid(schemeEnd + 3);
    while (clean.endsWith(QLatin1Char('/')))
        clean.chop(1);
    return clean;
}

bool sameServer(const Account &a, const Account &b)
{
    return a.accountType == QStringLiteral("xtream")
        && b.accountType == QStringLiteral("xtream")
        && a.username == b.username
        && hostWithoutScheme(a.host) == hostWithoutScheme(b.host);
}

QString jsonEntryKey(const QJsonObject &obj, bool newContentItems)
{
    if (newContentItems)
        return obj.value(QStringLiteral("type")).toString() + QLatin1Char(':')
            + obj.value(QStringLiteral("contentId")).toString();
    const QString key = obj.value(QStringLiteral("key")).toString();
    if (!key.isEmpty())
        return key;
    return QString::fromUtf8(QJsonDocument(obj).toJson(QJsonDocument::Compact));
}

QJsonArray mergeJsonArrays(const QJsonArray &dest, const QJsonArray &legacy,
                           bool newContentItems)
{
    QJsonArray merged = dest;
    QSet<QString> seen;
    for (const QJsonValue &value : dest) {
        if (value.isObject())
            seen.insert(jsonEntryKey(value.toObject(), newContentItems));
    }
    for (const QJsonValue &value : legacy) {
        if (!value.isObject())
            continue;
        const QString key = jsonEntryKey(value.toObject(), newContentItems);
        if (seen.contains(key))
            continue;
        seen.insert(key);
        merged.append(value);
    }
    return merged;
}

QJsonArray mergeStringArrays(const QJsonArray &dest, const QJsonArray &legacy)
{
    QJsonArray merged = dest;
    QSet<QString> seen;
    for (const QJsonValue &value : dest)
        seen.insert(value.toString());
    for (const QJsonValue &value : legacy) {
        const QString text = value.toString();
        if (!text.isEmpty() && !seen.contains(text)) {
            seen.insert(text);
            merged.append(value);
        }
    }
    return merged;
}

// Unisce un file per-account della vecchia cartella in quello nuovo:
// le voci già presenti nella nuova vincono, quelle vecchie mancanti
// vengono aggiunte. Nessun dato viene buttato.
bool mergeAccountDataFile(const QString &legacyPath, const QString &destPath)
{
    QFile legacyFile(legacyPath);
    if (!legacyFile.open(QIODevice::ReadOnly))
        return false;
    const QJsonDocument legacyDoc = QJsonDocument::fromJson(legacyFile.readAll());
    legacyFile.close();
    if (!legacyDoc.isObject())
        return false;

    QFile destFile(destPath);
    if (!destFile.open(QIODevice::ReadOnly))
        return false;
    const QJsonDocument destDoc = QJsonDocument::fromJson(destFile.readAll());
    destFile.close();
    if (!destDoc.isObject()) {
        // Destinazione corrotta: si conserva come .corrupt e si tiene
        // la copia vecchia, che è leggibile.
        if (!backupCorruptFile(destPath))
            return false;
        return QFile::rename(legacyPath, destPath);
    }

    QJsonObject root = destDoc.object();
    const QJsonObject legacyRoot = legacyDoc.object();
    const bool newContent = root.contains(QStringLiteral("seenVod"))
        || legacyRoot.contains(QStringLiteral("seenVod"));
    if (newContent) {
        root.insert(QStringLiteral("seenVod"),
                    mergeStringArrays(root.value(QStringLiteral("seenVod")).toArray(),
                                      legacyRoot.value(QStringLiteral("seenVod")).toArray()));
        root.insert(QStringLiteral("seenSeries"),
                    mergeStringArrays(root.value(QStringLiteral("seenSeries")).toArray(),
                                      legacyRoot.value(QStringLiteral("seenSeries")).toArray()));
        root.insert(QStringLiteral("items"),
                    mergeJsonArrays(root.value(QStringLiteral("items")).toArray(),
                                    legacyRoot.value(QStringLiteral("items")).toArray(),
                                    true));
    } else {
        const QString arrayKey = root.contains(QStringLiteral("entries"))
                || legacyRoot.contains(QStringLiteral("entries"))
            ? QStringLiteral("entries")
            : QStringLiteral("items");
        root.insert(arrayKey,
                    mergeJsonArrays(root.value(arrayKey).toArray(),
                                    legacyRoot.value(arrayKey).toArray(), false));
    }

    QSaveFile file(destPath);
    if (!file.open(QIODevice::WriteOnly))
        return false;
    const QByteArray bytes = QJsonDocument(root).toJson(QJsonDocument::Compact);
    if (file.write(bytes) != bytes.size()) {
        file.cancelWriting();
        return false;
    }
    return file.commit();
}

}

AccountStore::AccountStore(const QString &dataDir)
    : m_dataDir(dataDir.isEmpty()
                    ? QStandardPaths::writableLocation(QStandardPaths::AppDataLocation)
                    : dataDir)
{
    m_filePath = QDir(m_dataDir).filePath(QStringLiteral("accounts.json"));
    load();
}

void AccountStore::load()
{
    QFile file(m_filePath);
    if (!file.exists())
        return;
    if (!file.open(QIODevice::ReadOnly)) {
        m_corruptBackupPending = !backupCorruptFile(m_filePath);
        return;
    }
    const QByteArray bytes = file.readAll();
    file.close();
    if (bytes.trimmed().isEmpty())
        return;
    const QJsonDocument doc = QJsonDocument::fromJson(bytes);
    if (!doc.isObject()
        || !doc.object().value(QStringLiteral("accounts")).isArray()) {
        m_corruptBackupPending = !backupCorruptFile(m_filePath);
        return;
    }

    const QJsonObject root = doc.object();
    const QJsonValue activeValue = root.value(QStringLiteral("activeAccountId"));
    m_activeAccountId = activeValue.isString() ? activeValue.toString() : QString();
    const QJsonValue chosenValue = root.value(QStringLiteral("activeAccountChosen"));
    m_activeChosen = chosenValue.isBool() ? chosenValue.toBool()
                                          : !m_activeAccountId.isEmpty();

    QSet<QString> seenIds;
    for (const QJsonValue &value : root.value(QStringLiteral("accounts")).toArray()) {
        if (!value.isObject())
            continue;
        Account account = accountFromJson(value.toObject());
        if (account.id.isEmpty() || seenIds.contains(account.id))
            continue;
        seenIds.insert(account.id);
        m_accounts.append(account);
    }

    // Migrazione id Xtream: se nel file ci sono sia la vecchia copia
    // (id username@host) sia quella nuova dello stesso server, resta la
    // nuova e i dati per-account della vecchia vengono uniti ai suoi.
    QList<Account> kept;
    for (const Account &account : m_accounts) {
        const QString legacyId = legacyXtreamId(account);
        bool superseded = false;
        if (!legacyId.isEmpty() && account.id == legacyId) {
            for (const Account &other : m_accounts) {
                if (other.id != account.id && sameServer(other, account)
                    && legacyXtreamId(other) == legacyId) {
                    superseded = true;
                    if (m_activeAccountId == account.id) {
                        m_activeAccountId = other.id;
                        m_activeChosen = true;
                    }
                    break;
                }
            }
        }
        if (!superseded)
            kept.append(account);
    }
    m_accounts = kept;

    for (const Account &account : m_accounts)
        migrateLegacyDataDir(account, m_accounts);
}

bool AccountStore::persist(const QList<Account> &accounts,
                           const QString &activeId, bool activeChosen) const
{
    if (m_corruptBackupPending) {
        if (!backupCorruptFile(m_filePath))
            return false;
        m_corruptBackupPending = false;
    }
    if (!QDir().mkpath(m_dataDir))
        return false;

    QJsonArray array;
    for (const Account &account : accounts) {
        const auto obj = accountToJson(account);
        if (!obj)
            return false;
        array.append(*obj);
    }

    QJsonObject root;
    root.insert(QStringLiteral("version"), 1);
    root.insert(QStringLiteral("activeAccountId"), activeId);
    root.insert(QStringLiteral("activeAccountChosen"), activeChosen);
    root.insert(QStringLiteral("accounts"), array);

    QSaveFile file(m_filePath);
    if (!file.open(QIODevice::WriteOnly))
        return false;
    const QByteArray bytes = QJsonDocument(root).toJson(QJsonDocument::Indented);
    if (file.write(bytes) != bytes.size()) {
        file.cancelWriting();
        return false;
    }
    return file.commit();
}

std::optional<Account> AccountStore::activeAccount() const
{
    if (auto active = accountById(m_activeAccountId))
        return active;
    if (!m_activeAccountId.isEmpty() || m_activeChosen)
        return std::nullopt;
    if (!m_accounts.isEmpty())
        return m_accounts.first();
    return std::nullopt;
}

std::optional<Account> AccountStore::accountById(const QString &id) const
{
    if (id.isEmpty())
        return std::nullopt;
    for (const Account &account : m_accounts) {
        if (account.id == id)
            return account;
    }
    return std::nullopt;
}

bool AccountStore::saveAccount(const Account &account)
{
    if (account.id.isEmpty() || !account.credentialsReadable)
        return false;

    QList<Account> next;
    bool placed = false;
    const QString legacyId = legacyXtreamId(account);
    for (const Account &existing : m_accounts) {
        if (existing.id == account.id) {
            if (!placed) {
                next.append(account);
                placed = true;
            }
            continue;
        }
        // Stesso server con vecchio id: la copia vecchia viene sostituita
        // da quella nuova, i suoi dati per-account migrano sotto.
        if (!placed && !legacyId.isEmpty() && existing.id == legacyId
            && sameServer(existing, account)) {
            next.append(account);
            placed = true;
            continue;
        }
        next.append(existing);
    }
    if (!placed)
        next.prepend(account);

    if (!persist(next, account.id, true))
        return false;
    m_accounts = next;
    m_activeAccountId = account.id;
    m_activeChosen = true;
    migrateLegacyDataDir(account, m_accounts);
    return true;
}

bool AccountStore::clearActiveAccount()
{
    if (m_activeAccountId.isEmpty() && m_activeChosen)
        return true;
    if (!persist(m_accounts, QString(), true))
        return false;
    m_activeAccountId.clear();
    m_activeChosen = true;
    return true;
}

QString AccountStore::accountDataDir(const QString &id) const
{
    // Nome cartella dall'hash dell'id: l'id contiene username e host,
    // non deve finire in chiaro nei nomi delle cartelle.
    const QString hash = QString::fromLatin1(
        QCryptographicHash::hash(id.toUtf8(), QCryptographicHash::Sha256).toHex());
    return QDir(m_dataDir).filePath(QStringLiteral("account-data/") + hash);
}

bool AccountStore::migrateLegacyDataDir(const Account &account,
                                        const QList<Account> &allAccounts) const
{
    const QString legacyId = legacyXtreamId(account);
    if (legacyId.isEmpty() || legacyId == account.id)
        return true;
    // Se un altro account usa ancora il vecchio id (o lo condividerebbe),
    // la vecchia cartella può essere sua o condivisa: non toccarla.
    for (const Account &other : allAccounts) {
        if (other.id == account.id)
            continue;
        if (other.id == legacyId || legacyXtreamId(other) == legacyId)
            return true;
    }

    const QString legacyDir = accountDataDir(legacyId);
    const QString destDir = accountDataDir(account.id);
    if (!QFileInfo::exists(legacyDir))
        return true;
    if (!QDir().mkpath(destDir))
        return false;

    bool allMoved = true;
    const QFileInfoList entries = QDir(legacyDir).entryInfoList(
        QDir::Files | QDir::Dirs | QDir::NoDotAndDotDot);
    for (const QFileInfo &entry : entries) {
        const QString destPath = QDir(destDir).filePath(entry.fileName());
        if (!QFileInfo::exists(destPath)) {
            if (QFile::rename(entry.absoluteFilePath(), destPath))
                continue;
            if (entry.isFile() && QFile::copy(entry.absoluteFilePath(), destPath)) {
                QFile::remove(entry.absoluteFilePath());
                continue;
            }
            allMoved = false;
            continue;
        }
        if (entry.isFile()
            && mergeAccountDataFile(entry.absoluteFilePath(), destPath)) {
            QFile::remove(entry.absoluteFilePath());
            continue;
        }
        // Destinazione già presente e non unibile: il vecchio file resta
        // dov'è, nessun dato viene sovrascritto o buttato.
        allMoved = false;
    }
    if (allMoved)
        QDir(legacyDir).removeRecursively();
    return allMoved;
}

bool AccountStore::deleteAccount(const QString &id)
{
    const auto target = accountById(id);
    if (!target)
        return false;

    QList<Account> next;
    for (const Account &account : m_accounts) {
        if (account.id != id)
            next.append(account);
    }
    const bool wasActive = m_activeAccountId == id;
    const QString nextActive = wasActive ? QString() : m_activeAccountId;
    const bool nextChosen = wasActive ? true : m_activeChosen;

    // Prima la persistenza: se fallisce, account e dati restano intatti.
    if (!persist(next, nextActive, nextChosen))
        return false;
    m_accounts = next;
    m_activeAccountId = nextActive;
    m_activeChosen = nextChosen;

    bool removed = true;
    QDir dir(accountDataDir(id));
    if (dir.exists() && !dir.removeRecursively())
        removed = false;
    const QString legacyId = legacyXtreamId(*target);
    if (!legacyId.isEmpty() && legacyId != id) {
        bool shared = false;
        for (const Account &other : m_accounts) {
            if (other.id == legacyId || legacyXtreamId(other) == legacyId)
                shared = true;
        }
        if (!shared) {
            QDir legacyDir(accountDataDir(legacyId));
            if (legacyDir.exists() && !legacyDir.removeRecursively())
                removed = false;
        }
    }
    return removed;
}
