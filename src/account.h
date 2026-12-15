#pragma once

#include <QMetaType>
#include <QString>
#include <QVariant>

// Account IPTV salvato in locale, stessi campi della web app
// (src/types/index.ts). Nella nativa non esiste useProxy: la connessione
// è sempre diretta. Password e URL M3U in memoria sono in chiaro solo
// durante l'uso; su disco vanno protetti (vedi AccountStore).
struct Account {
    QString id;
    QString name;
    QString accountType = QStringLiteral("xtream"); // "xtream" | "m3u"
    QString host;
    QString username;
    QString password;
    QString m3uUrl;
    QString expDate;
    QVariant isTrial;
    QVariant activeCons;
    QVariant maxCons;
    QString status;
    qint64 createdAt = 0;

    // False se le credenziali salvate non sono leggibili su questo
    // utente Windows (es. dati copiati da un altro PC): vanno reinserite.
    bool credentialsReadable = true;
};

Q_DECLARE_METATYPE(Account)
