#pragma once

#include "account.h"

#include <QList>
#include <QString>

#include <optional>

// Salvataggio locale degli account IPTV, come StorageService della web
// app: lista account + account attivo. File JSON nella cartella dati
// dell'app (QStandardPaths::AppDataLocation), scrittura atomica.
//
// Password Xtream e URL M3U NON stanno in chiaro nel file: sono blob
// protetti da CredentialVault (DPAPI su Windows), codificati base64.
// Nel file resta solo host/username in chiaro, come nella lista
// "Playlist Salvate" della web app.
class AccountStore {
public:
    // dataDir vuoto = cartella dati standard dell'app.
    explicit AccountStore(const QString &dataDir = QString());

    QList<Account> accounts() const { return m_accounts; }
    QString activeAccountId() const { return m_activeAccountId; }

    // Come l'avvio della web app: account attivo, o il primo salvato.
    std::optional<Account> activeOrFirst() const;

    std::optional<Account> accountById(const QString &id) const;

    // Inserisce o aggiorna l'account e lo rende attivo (come saveAccount
    // della web app). False se la scrittura su disco fallisce.
    bool saveAccount(const Account &account);

    // Elimina l'account e i suoi dati locali (cartella dedicata, dove
    // finiranno preferiti/cronologia/cache nei blocchi successivi).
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
