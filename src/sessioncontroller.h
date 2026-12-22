#pragma once

#include "account.h"
#include "accountstore.h"
#include "catalogcontroller.h"
#include "m3uclient.h"
#include "xtreamclient.h"

#include <QObject>
#include <QString>
#include <QVariantList>

#include <optional>

class SessionController : public QObject {
    Q_OBJECT

    Q_PROPERTY(bool connected READ connected NOTIFY stateChanged)
    Q_PROPERTY(QString username READ username NOTIFY stateChanged)
    Q_PROPERTY(QString accountType READ accountType NOTIFY stateChanged)
    // Info account per Impostazioni (Blocco 8a): solo dati sicuri.
    // Per M3U l'host è il solo nome host dell'URL (mai l'URL completo,
    // può contenere credenziali); scadenza/stato/connessioni sono i
    // dati reali del provider Xtream, vuoti se assenti.
    Q_PROPERTY(QString accountName READ accountName NOTIFY stateChanged)
    Q_PROPERTY(QString accountHost READ accountHost NOTIFY stateChanged)
    Q_PROPERTY(QString accountMeta READ accountMeta NOTIFY stateChanged)
    Q_PROPERTY(int savedCount READ savedCount NOTIFY stateChanged)
    Q_PROPERTY(bool busy READ busy NOTIFY stateChanged)
    Q_PROPERTY(QString errorMessage READ errorMessage NOTIFY stateChanged)
    Q_PROPERTY(QVariantList savedAccounts READ savedAccounts NOTIFY stateChanged)

public:
    explicit SessionController(QObject *parent = nullptr);

    bool connected() const { return m_current.has_value(); }
    QString username() const;
    QString accountType() const;
    QString accountName() const;
    QString accountHost() const;
    QString accountMeta() const;
    int savedCount() const { return m_store.accounts().size(); }
    bool busy() const { return m_busy; }
    QString errorMessage() const { return m_errorMessage; }

    // Playlist salvate per la modale: id, nome, username, host da
    // mostrare e tipo. Mai password o URL M3U completi (possono
    // contenere credenziali): per le M3U si mostra solo l'host.
    QVariantList savedAccounts() const;

    Q_INVOKABLE void loginXtream(const QString &host, const QString &username,
                                 const QString &password);
    Q_INVOKABLE void loginM3u(const QString &name, const QString &url);
    Q_INVOKABLE void connectSaved(const QString &id);
    Q_INVOKABLE void deleteSaved(const QString &id);
    Q_INVOKABLE void logout();
    Q_INVOKABLE void clearError();

    // Account attivo per i cataloghi (solo C++: le credenziali non
    // arrivano mai a QML).
    std::optional<Account> currentAccount() const { return m_current; }

    std::optional<ParsedM3u> parsedM3uForCurrent() const
    {
        if (m_current && m_parsedM3u && m_parsedM3uAccountId == m_current->id)
            return m_parsedM3u;
        return std::nullopt;
    }

signals:
    void stateChanged();
    void loginSucceeded();
    void accountChanged();

private:
    // Identità di una playlist eliminata mentre un login era in corso:
    // se quel login riesce dopo, non deve "resuscitarla".
    struct DeletedDuringLogin {
        QString id;
        QString accountType;
        QString username;
        QString host;
        QString m3uUrl;
    };

    void setBusy(bool busy);
    void setError(const QString &message);
    void onLoginSucceeded(const Account &account);
    void onM3uLoginSucceeded(const Account &account, const ParsedM3u &parsed);
    void onLoginFailed(const QString &message);

    AccountStore m_store;
    XtreamClient m_client;
    M3uClient m_m3uClient;
    std::optional<Account> m_current;
    std::optional<ParsedM3u> m_parsedM3u;
    QString m_parsedM3uAccountId;
    bool m_busy = false;
    QString m_errorMessage;
    QList<DeletedDuringLogin> m_deletedDuringLogin;
    bool m_cancelPendingLogin = false;
};
