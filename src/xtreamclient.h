#pragma once

#include "account.h"

#include <QJsonObject>
#include <QNetworkAccessManager>
#include <QObject>
#include <QString>
#include <QStringList>

#include <optional>

// Le credenziali viaggiano solo nella richiesta al provider: mai in log,
// mai nei messaggi di errore mostrati.
class XtreamClient : public QObject {
    Q_OBJECT

public:
    explicit XtreamClient(QObject *parent = nullptr);

    static QString normalizeHost(const QString &host);

    static std::optional<Account> parseLoginResponse(const QJsonObject &data,
                                                     const QString &host,
                                                     const QString &username,
                                                     const QString &password,
                                                     QString *error);

    static QString sanitizeDetail(const QString &detail);
    static QString sanitizeDetail(const QString &detail,
                                  const QStringList &secrets);

    static QString accountIdFor(const QString &host, const QString &username);
    static QString legacyAccountIdFor(const QString &host,
                                      const QString &username);
    static bool isLegacyAccountId(const QString &id, const QString &host,
                                  const QString &username);

    bool busy() const { return m_busy; }

    void login(const QString &host, const QString &username, const QString &password);

signals:
    void succeeded(const Account &account);
    void failed(const QString &message);

private:
    struct AttemptResult {
        bool ok = false;
        QJsonObject data;
        QString error;
    };

    void attempt(const QString &host, const QString &username, const QString &password,
                 bool isFallback, const QString &primaryError);
    void finishWithError(const QString &message);

    QNetworkAccessManager m_network;
    bool m_busy = false;
};
