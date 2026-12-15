#pragma once

#include <QMetaType>
#include <QString>
#include <QVariant>

struct Account {
    QString id;
    QString name;
    QString accountType = QStringLiteral("xtream");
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

    bool credentialsReadable = true;
};

Q_DECLARE_METATYPE(Account)
