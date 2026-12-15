#include "accountstore.h"

#include "credentialvault.h"

#include <QCryptographicHash>
#include <QDir>
#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QSaveFile>
#include <QStandardPaths>

namespace {

// Nome del tipo di protezione scritto nel file, per onestà: su Windows
// è DPAPI, altrove (solo verifica in VM) è base64 senza protezione vera.
QString protectionName()
{
    return CredentialVault::isPlatformVault()
        ? QStringLiteral("dpapi")
        : QStringLiteral("dev-only-base64");
}

QJsonObject accountToJson(const Account &account)
{
    QJsonObject obj;
    obj.insert(QStringLiteral("id"), account.id);
    obj.insert(QStringLiteral("name"), account.name);
    obj.insert(QStringLiteral("accountType"), account.accountType);
    obj.insert(QStringLiteral("host"), account.host);
    obj.insert(QStringLiteral("username"), account.username);
    obj.insert(QStringLiteral("passwordProtected"),
               QString::fromLatin1(CredentialVault::protect(account.password).toBase64()));
    obj.insert(QStringLiteral("m3uUrlProtected"),
               QString::fromLatin1(CredentialVault::protect(account.m3uUrl).toBase64()));
    obj.insert(QStringLiteral("protection"), protectionName());
    obj.insert(QStringLiteral("expDate"), account.expDate);
    obj.insert(QStringLiteral("isTrial"), QJsonValue::fromVariant(account.isTrial));
    obj.insert(QStringLiteral("activeCons"), QJsonValue::fromVariant(account.activeCons));
    obj.insert(QStringLiteral("maxCons"), QJsonValue::fromVariant(account.maxCons));
    obj.insert(QStringLiteral("status"), account.status);
    obj.insert(QStringLiteral("createdAt"), static_cast<double>(account.createdAt));
    return obj;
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
    account.createdAt = static_cast<qint64>(obj.value(QStringLiteral("createdAt")).toDouble());

    const QByteArray passwordBlob = QByteArray::fromBase64(
        obj.value(QStringLiteral("passwordProtected")).toString().toLatin1());
    const QByteArray m3uBlob = QByteArray::fromBase64(
        obj.value(QStringLiteral("m3uUrlProtected")).toString().toLatin1());
    const auto password = CredentialVault::unprotect(passwordBlob);
    const auto m3uUrl = CredentialVault::unprotect(m3uBlob);
    if (password && m3uUrl) {
        account.password = *password;
        account.m3uUrl = *m3uUrl;
        account.credentialsReadable = true;
    } else {
        // Dati copiati da un altro PC/utente Windows: le credenziali
        // restano illeggibili e vanno reinserite (decisione Blocco 0).
        account.credentialsReadable = false;
    }
    return account;
}

} // namespace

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
    if (!file.open(QIODevice::ReadOnly))
        return; // Primo avvio: nessun account salvato.

    const QJsonDocument doc = QJsonDocument::fromJson(file.readAll());
    if (!doc.isObject())
        return;

    const QJsonObject root = doc.object();
    m_activeAccountId = root.value(QStringLiteral("activeAccountId")).toString();
    const QJsonArray array = root.value(QStringLiteral("accounts")).toArray();
    for (const QJsonValue &value : array) {
        if (value.isObject()) {
            Account account = accountFromJson(value.toObject());
            if (!account.id.isEmpty())
                m_accounts.append(account);
        }
    }
}

bool AccountStore::persist() const
{
    if (!QDir().mkpath(m_dataDir))
        return false;

    QJsonArray array;
    for (const Account &account : m_accounts)
        array.append(accountToJson(account));

    QJsonObject root;
    root.insert(QStringLiteral("version"), 1);
    root.insert(QStringLiteral("activeAccountId"), m_activeAccountId);
    root.insert(QStringLiteral("accounts"), array);

    QSaveFile file(m_filePath);
    if (!file.open(QIODevice::WriteOnly))
        return false;
    file.write(QJsonDocument(root).toJson(QJsonDocument::Indented));
    return file.commit();
}

std::optional<Account> AccountStore::activeOrFirst() const
{
    if (auto active = accountById(m_activeAccountId))
        return active;
    if (!m_accounts.isEmpty())
        return m_accounts.first();
    return std::nullopt;
}

std::optional<Account> AccountStore::accountById(const QString &id) const
{
    for (const Account &account : m_accounts) {
        if (account.id == id)
            return account;
    }
    return std::nullopt;
}

bool AccountStore::saveAccount(const Account &account)
{
    for (Account &existing : m_accounts) {
        if (existing.id == account.id) {
            existing = account;
            m_activeAccountId = account.id;
            return persist();
        }
    }
    m_accounts.prepend(account);
    m_activeAccountId = account.id;
    return persist();
}

QString AccountStore::accountDataDir(const QString &id) const
{
    // Nome cartella dall'hash dell'id: l'id contiene username e host,
    // non deve finire in chiaro nei nomi delle cartelle.
    const QString hash = QString::fromLatin1(
        QCryptographicHash::hash(id.toUtf8(), QCryptographicHash::Sha256).toHex());
    return QDir(m_dataDir).filePath(QStringLiteral("account-data/") + hash);
}

bool AccountStore::deleteAccount(const QString &id)
{
    QList<Account> kept;
    for (const Account &account : m_accounts) {
        if (account.id != id)
            kept.append(account);
    }
    m_accounts = kept;
    if (m_activeAccountId == id)
        m_activeAccountId.clear();

    // Dati locali dell'account (preferiti, cronologia, cache: blocchi
    // successivi), come deleteAccount della web app.
    QDir dir(accountDataDir(id));
    if (dir.exists())
        dir.removeRecursively();

    return persist();
}
