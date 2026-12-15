#pragma once

#include "account.h"

#include <QString>
#include <QVector>

#include <optional>

// Tipi condivisi tra dettaglio, player e cronologia (Blocco 4b).
// Vivono solo in C++: streamUrl/directSource possono contenere
// credenziali e non devono mai arrivare a QML, log o errori.

// Episodio di una serie Xtream da get_series_info (o voce M3U singola).
struct EpisodeInfo {
    QString id;                 // id episodio provider
    QString title;
    QString episodeNum;         // come lo manda il provider ("1", "01"...)
    QString seasonNum;
    QString durationText;       // info.duration, se presente
    QString plot;               // info.plot, se presente
    QString containerExtension; // minuscola, senza punto; vuota = mp4
    QString streamUrl;          // direct_source, solo C++
};

// Contesto di una riproduzione: tutto ciò che serve al player per
// costruire l'URL in C++, mostrare titolo/sottotitolo, salvare la
// posizione e proporre il prossimo episodio.
struct PlaybackContext {
    Account account;
    QString type; // "live" | "vod" | "series"
    QString title;
    QString subtitle;
    QString contentId;  // stream_id film / id episodio / id canale
    QString seriesId;   // solo serie Xtream
    QString seasonNum;
    QString episodeNum;
    QString seriesName;
    QString containerExtension; // film/episodio Xtream, minuscola
    QString streamUrl;          // M3U/direct_source, solo C++
    QString historyKey;         // chiave cronologia locale (vuota = live)
    // Episodi della stagione corrente ordinati per numero (solo serie
    // Xtream): servono all'auto-next senza nuove chiamate al provider.
    QVector<EpisodeInfo> seasonEpisodes;
    int episodeIndex = -1; // indice in seasonEpisodes, -1 se non noto
};

// Scelta del prossimo episodio nella stessa stagione: indice successivo
// o -1 (fine stagione / indice non valido). Logica pura, testabile.
inline int nextEpisodeIndex(const QVector<EpisodeInfo> &episodes, int currentIndex)
{
    if (currentIndex < 0 || currentIndex + 1 >= episodes.size())
        return -1;
    return currentIndex + 1;
}
