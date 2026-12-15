#pragma once

#include "account.h"
#include "catalogcontroller.h"

#include <QNetworkAccessManager>
#include <QObject>
#include <QString>

#include <optional>

// L'URL della playlist può contenere credenziali: resta in C++, mai a
// QML, mai in log o nei messaggi di errore (dettagli sanificati).
class M3uClient : public QObject {
    Q_OBJECT

public:
    explicit M3uClient(QObject *parent = nullptr);

    static ParsedM3u parse(const QString &content);

    static bool isValidPlaylistText(const QString &content);

    static int detectMediaType(const QString &group, const QString &url,
                               const QString &name);

    static QString normalizeUrl(const QString &url);

    static Account makeAccount(const QString &cleanUrl, const QString &name);

    bool busy() const { return m_busy; }

    void setTimeoutMs(int timeoutMs) { m_timeoutMs = timeoutMs; }

    void load(const QString &url, const QString &name);

    void cancel();

signals:
    void succeeded(const Account &account, const ParsedM3u &parsed);
    void failed(const QString &message);

private:
    void finishWithError(const QString &message);

    QNetworkAccessManager m_network;
    bool m_busy = false;
    int m_timeoutMs = 60000;
    quint64 m_generation = 0;
};

Q_DECLARE_METATYPE(ParsedM3u)
