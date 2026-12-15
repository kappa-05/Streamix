#pragma once

#include "account.h"

#include <QJsonObject>
#include <QNetworkAccessManager>
#include <QObject>
#include <QString>

#include <optional>

// Client Xtream Codes minimale: solo autenticazione in questo blocco
// (cataloghi nel Blocco 3b). Comportamento e messaggi di errore identici
// alla web app (src/services/api.ts): normalizzazione host, timeout
// 15 s, fallback automatico http<->https se il primo tentativo fallisce.
//
// Le credenziali viaggiano solo nella richiesta al provider: mai in log,
// mai nei messaggi di errore mostrati.
class XtreamClient : public QObject {
    Q_OBJECT

public:
    explicit XtreamClient(QObject *parent = nullptr);

    // Come XtreamAPI.normalizeHost della web app: aggiunge http:// se
    // manca lo schema, rimuove suffissi noti (/player_api.php, /get.php,
    // /xmltv.php, /c, /portal, /stalker, /client_area) e slash finali.
    static QString normalizeHost(const QString &host);

    // Interpreta la risposta di player_api.php. In caso di errore
    // restituisce nullopt e scrive in *error il messaggio in italiano
    // (stessi testi della web app).
    static std::optional<Account> parseLoginResponse(const QJsonObject &data,
                                                     const QString &host,
                                                     const QString &username,
                                                     const QString &password,
                                                     QString *error);

    // Rende sicuro un dettaglio tecnico prima di mostrarlo: maschera
    // eventuali credenziali negli URL e tronca a 300 caratteri, come
    // sanitizeDetail della web app.
    static QString sanitizeDetail(const QString &detail);

    bool busy() const { return m_busy; }

    // Avvia il login asincrono; esito via succeeded()/failed().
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
