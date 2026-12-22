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

    // Account da collegare all'avvio: quello attivo scelto. Se l'utente
    // ha eliminato l'account collegato, nessun altro viene collegato da
    // solo; il ripiego sul primo vale solo per file vecchi senza il
    // campo activeAccountChosen e senza attivo registrato.
    std::optional<Account> activeAccount() const;
    std::optional<Account> activeOrFirst() const { return activeAccount(); }

    std::optional<Account> accountById(const QString &id) const;

    // False se id vuoto, credenziali illeggibili, protezione DPAPI
    // fallita o scrittura fallita: in quel caso lo stato in memoria
    // resta quello precedente.
    bool saveAccount(const Account &account);

    // False se l'account non esiste o la persistenza fallisce: in quel
    // caso i dati per-account NON vengono rimossi.
    bool deleteAccount(const QString &id);

    // Deseleziona l'attivo senza eliminare l'account (logout quando
    // l'eliminazione non è riuscita: niente ricollegamento automatico).
    bool clearActiveAccount();

private:
    void load();
    bool persist(const QList<Account> &accounts, const QString &activeId,
                 bool activeChosen) const;
    QString accountDataDir(const QString &id) const;
    bool migrateLegacyDataDir(const Account &account,
                              const QList<Account> &allAccounts) const;

    QString m_dataDir;
    QString m_filePath;
    QList<Account> m_accounts;
    QString m_activeAccountId;
    bool m_activeChosen = true;
    mutable bool m_corruptBackupPending = false;
};
