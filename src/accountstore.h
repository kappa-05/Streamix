#pragma once

#include "account.h"

#include <QList>
#include <QString>

#include <optional>

// Password Xtream e URL M3U NON stanno in chiaro nel file: sono blob
// protetti da CredentialVault (DPAPI su Windows), codificati base64.
// Nel file resta solo host/username in chiaro, come nella lista
// "Playlist Salvate" della web app.
class AccountStore {
public:
    explicit AccountStore(const QString &dataDir = QString());

    QList<Account> accounts() const { return m_accounts; }
    QString activeAccountId() const { return m_activeAccountId; }

    std::optional<Account> activeOrFirst() const;

    std::optional<Account> accountById(const QString &id) const;

    bool saveAccount(const Account &account);

    bool deleteAccount(const QString &id);

private:
    void load();
    bool persist() const;
    QString accountDataDir(const QString &id) const;

    QString m_dataDir;
    QString m_filePath;
    QList<Account> m_accounts;
    QString m_activeAccountId;
};
