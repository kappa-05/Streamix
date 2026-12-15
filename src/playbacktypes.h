#pragma once

#include "account.h"

#include <QString>
#include <QVector>

#include <optional>

// Tipi condivisi tra dettaglio, player e cronologia (Blocco 4b).
// Vivono solo in C++: streamUrl/directSource possono contenere
// credenziali e non devono mai arrivare a QML, log o errori.

struct EpisodeInfo {
    QString id;
    QString title;
    QString episodeNum;
    QString seasonNum;
    QString durationText;
    QString plot;
    QString containerExtension;
    QString streamUrl;
};

struct PlaybackContext {
    Account account;
    QString type;
    QString title;
    QString subtitle;
    QString contentId;
    QString seriesId;
    QString seasonNum;
    QString episodeNum;
    QString seriesName;
    QString containerExtension;
    QString streamUrl;
    QString historyKey;
    QVector<EpisodeInfo> seasonEpisodes;
    int episodeIndex = -1;
};

inline int nextEpisodeIndex(const QVector<EpisodeInfo> &episodes, int currentIndex)
{
    if (currentIndex < 0 || currentIndex + 1 >= episodes.size())
        return -1;
    return currentIndex + 1;
}
