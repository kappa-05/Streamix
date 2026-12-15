#pragma once

#include "account.h"
#include "catalogcontroller.h"

#include <QNetworkAccessManager>
#include <QObject>
#include <QString>

#include <optional>

// Caricamento playlist M3U (Blocco 3c): download diretto dall'URL e
// parsing #EXTINF, come loadM3U + M3UParser della web app
// (src/services/api.ts, src/services/m3uParser.ts). Stessa
// classificazione live/film/serie da gruppo, URL e nome, stesse
// categorie da group-title (default "Generale"), stessi messaggi di
// errore in italiano. Nella nativa non c'è proxy: connessione diretta.
//
// L'URL della playlist può contenere credenziali: resta in C++, mai a
// QML, mai in log o nei messaggi di errore (dettagli sanificati).
//
// Timeout 60 s (web: 20 s): coerente coi cataloghi Xtream del Blocco
// 3b, le playlist vere possono pesare decine di MB. Niente retry, come
// la web app: il download M3U è il percorso di "login" dell'account.
// Il parsing gira su un thread separato: anche con decine di migliaia
// di voci l'interfaccia non si blocca.
class M3uClient : public QObject {
    Q_OBJECT

public:
    explicit M3uClient(QObject *parent = nullptr);

    // Interpreta il testo di una playlist, come M3UParser.parse della
    // web app. Unica differenza: il nome dopo #EXTINF è quello dopo la
    // prima virgola fuori dalle virgolette degli attributi, così i nomi
    // con virgole ("Film, Parte 1") restano interi (la web li tronca
    // all'ultima virgola).
    static ParsedM3u parse(const QString &content);

    // Come loadM3U web: valida solo se contiene #EXTM3U o #EXTINF.
    static bool isValidPlaylistText(const QString &content);

    // Classificazione live/film/serie, stessa euristica web
    // (detectMediaType): 0 live, 1 vod, 2 series.
    static int detectMediaType(const QString &group, const QString &url,
                               const QString &name);

    // URL ripulito pronto da scaricare: aggiunge http:// se manca lo
    // schema (come normalizeHost per Xtream). Vuoto se non è un URL
    // http/https con host.
    static QString normalizeUrl(const QString &url);

    // Account da salvare dopo un download riuscito, come loadM3U web:
    // nome dato dall'utente, altrimenti nome file dell'URL o host.
    // Differenze di sicurezza: id dall'hash dell'URL e host con il solo
    // nome host (la web mette l'URL completo in id e host, e qui
    // finirebbero in chiaro su disco).
    static Account makeAccount(const QString &cleanUrl, const QString &name);

    bool busy() const { return m_busy; }

    // Solo per i test locali: accorcia il timeout di trasferimento.
    void setTimeoutMs(int timeoutMs) { m_timeoutMs = timeoutMs; }

    // Avvia download + parsing asincroni; esito via succeeded()/failed().
    // Una nuova chiamata sostituisce quella in corso.
    void load(const QString &url, const QString &name);

    // Annulla il caricamento in corso: nessun segnale verrà emesso.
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
