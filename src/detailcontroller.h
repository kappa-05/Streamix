#pragma once

#include "account.h"
#include "catalogcontroller.h"
#include "historystore.h"
#include "playbacktypes.h"

#include <QAbstractListModel>
#include <QJsonObject>
#include <QMap>
#include <QNetworkAccessManager>
#include <QObject>
#include <QString>
#include <QVector>

#include <optional>

// Dettaglio film/serie (Blocco 4b), esposto a QML come "Detail".
// Come ContentDetailsScreen della web app: dati da get_vod_info /
// get_series_info Xtream con fallback ai dati di catalogo se la
// chiamata fallisce o mancano campi; per M3U nessuna chiamata, dati
// dalla playlist. A QML arrivano solo metadati sicuri e modelli
// stagioni/episodi (mai URL stream o credenziali): la riproduzione si
// richiede per indice e il contesto viaggia in C++ verso il player.

struct DetailInfo {
    QString title;
    QString coverUrl;
    QString backdropUrl;
    QString plot;
    QString genre;
    QString ratingText;
    QString releaseYear;
    QString durationText;
    QString director;
    QString cast;
};

struct SeasonInfo {
    QString number; // chiave in episodes ("1", "2"...)
    QString name;   // "Stagione 1" o nome provider
};

class SeasonModel : public QAbstractListModel {
    Q_OBJECT
public:
    enum Roles { NumberRole = Qt::UserRole + 1, NameRole };
    explicit SeasonModel(QObject *parent = nullptr);
    int rowCount(const QModelIndex &parent = {}) const override;
    QVariant data(const QModelIndex &index, int role) const override;
    QHash<int, QByteArray> roleNames() const override;
    void setSeasons(QVector<SeasonInfo> seasons);
    void clear();

private:
    QVector<SeasonInfo> m_seasons;
};

class EpisodeModel : public QAbstractListModel {
    Q_OBJECT
public:
    enum Roles {
        EpisodeNumRole = Qt::UserRole + 1,
        TitleRole,
        DurationTextRole,
        PlotRole
    };
    explicit EpisodeModel(QObject *parent = nullptr);
    int rowCount(const QModelIndex &parent = {}) const override;
    QVariant data(const QModelIndex &index, int role) const override;
    QHash<int, QByteArray> roleNames() const override;
    void setEpisodes(QVector<EpisodeInfo> episodes);
    void clear();

private:
    QVector<EpisodeInfo> m_episodes;
};

class DetailController : public QObject {
    Q_OBJECT

    Q_PROPERTY(bool open READ open NOTIFY stateChanged)
    Q_PROPERTY(bool loading READ loading NOTIFY stateChanged)
    Q_PROPERTY(bool isSeries READ isSeries NOTIFY stateChanged)
    Q_PROPERTY(QString errorMessage READ errorMessage NOTIFY stateChanged)
    Q_PROPERTY(QString title READ title NOTIFY stateChanged)
    Q_PROPERTY(QString coverUrl READ coverUrl NOTIFY stateChanged)
    Q_PROPERTY(QString backdropUrl READ backdropUrl NOTIFY stateChanged)
    Q_PROPERTY(QString plot READ plot NOTIFY stateChanged)
    Q_PROPERTY(QString genre READ genre NOTIFY stateChanged)
    Q_PROPERTY(QString ratingText READ ratingText NOTIFY stateChanged)
    Q_PROPERTY(QString releaseYear READ releaseYear NOTIFY stateChanged)
    Q_PROPERTY(QString durationText READ durationText NOTIFY stateChanged)
    Q_PROPERTY(QString director READ director NOTIFY stateChanged)
    Q_PROPERTY(QString cast READ cast NOTIFY stateChanged)
    Q_PROPERTY(bool hasResume READ hasResume NOTIFY stateChanged)
    Q_PROPERTY(int resumePercent READ resumePercent NOTIFY stateChanged)
    Q_PROPERTY(QString selectedSeason READ selectedSeason NOTIFY stateChanged)
    Q_PROPERTY(int episodeCount READ episodeCount NOTIFY stateChanged)
    Q_PROPERTY(bool isFavorite READ isFavorite NOTIFY stateChanged)
    Q_PROPERTY(QObject *seasonsModel READ seasonsModel CONSTANT)
    Q_PROPERTY(QObject *episodesModel READ episodesModel CONSTANT)

public:
    explicit DetailController(HistoryStore *history, QObject *parent = nullptr);

    bool open() const { return m_open; }
    bool loading() const { return m_loading; }
    bool isSeries() const { return m_type == QStringLiteral("series"); }
    QString errorMessage() const { return m_errorMessage; }
    QString title() const { return m_info.title; }
    QString coverUrl() const { return m_info.coverUrl; }
    QString backdropUrl() const { return m_info.backdropUrl; }
    QString plot() const { return m_info.plot; }
    QString genre() const { return m_info.genre; }
    QString ratingText() const { return m_info.ratingText; }
    QString releaseYear() const { return m_info.releaseYear; }
    QString durationText() const { return m_info.durationText; }
    QString director() const { return m_info.director; }
    QString cast() const { return m_info.cast; }
    bool hasResume() const { return m_resumePosition.has_value(); }
    int resumePercent() const { return m_resumePercent; }
    QString selectedSeason() const { return m_selectedSeason; }
    int episodeCount() const { return m_currentEpisodes.size(); }
    bool isFavorite() const { return m_isFavorite; }
    void setFavorite(bool favorite);
    // Elemento/account correnti per il toggle preferito (solo C++).
    std::optional<Account> account() const { return m_account; }
    CatalogItem item() const { return m_item; }
    QString type() const { return m_type; }
    QObject *seasonsModel() { return &m_seasonModel; }
    QObject *episodesModel() { return &m_episodeModel; }

    // Apre il dettaglio di un film o di una serie Xtream/M3U (film).
    // Le serie M3U non passano di qui: riproduzione diretta (main.cpp).
    void openDetail(const Account &account, const CatalogItem &item,
                    const QString &type);

    Q_INVOKABLE void close();
    // Rilegge la posizione salvata (al ritorno dal player film).
    Q_INVOKABLE void refreshResume();
    Q_INVOKABLE void selectSeason(const QString &seasonNumber);
    // Film: Riproduci (nessuna posizione esplicita), Riprendi e
    // Ricomincia (esplicite, niente prompt nel player).
    Q_INVOKABLE void playFilm();
    Q_INVOKABLE void playFilmResume();
    Q_INVOKABLE void playFilmRestart();
    // Episodio della stagione selezionata, per riga visualizzata.
    Q_INVOKABLE void playEpisode(int index);
    Q_INVOKABLE void toggleFavorite();

    // Parsing (statico, testabile) con fallback ai dati catalogo.
    static DetailInfo parseVodInfo(const QJsonObject &data, const CatalogItem &item);
    static DetailInfo parseSeriesInfo(const QJsonObject &data, const CatalogItem &item,
                                      QVector<SeasonInfo> *seasons,
                                      QMap<QString, QVector<EpisodeInfo>> *episodes);
    static DetailInfo infoFromCatalog(const CatalogItem &item, bool isSeries);

    // Contesti di riproduzione (statici, testabili): URL e chiavi
    // cronologia restano in C++.
    static PlaybackContext filmContext(const Account &account, const CatalogItem &item);
    static PlaybackContext episodeContext(const Account &account,
                                          const CatalogItem &seriesItem,
                                          const QString &seriesTitle,
                                          const QVector<EpisodeInfo> &seasonEpisodes,
                                          int episodeIndex);
    static PlaybackContext m3uSeriesContext(const Account &account,
                                            const CatalogItem &item);
    static QString historyKeyForItem(const Account &account, const CatalogItem &item,
                                     const QString &type);

signals:
    void stateChanged();
    // explicitSeek: nullopt = nessuna posizione esplicita (il player
    // può mostrare il prompt di ripresa), valore = seek esplicito.
    void favoriteToggleRequested();
    void playRequested(const PlaybackContext &context,
                       const std::optional<double> &explicitSeek);

private:
    void fetchDetail(bool isRetry, quint64 generation);
    void applySeasons();

    HistoryStore *m_history = nullptr;
    QNetworkAccessManager m_network;

    bool m_open = false;
    bool m_loading = false;
    QString m_type;
    QString m_errorMessage;
    std::optional<Account> m_account;
    CatalogItem m_item;
    DetailInfo m_info;
    QVector<SeasonInfo> m_seasons;
    QMap<QString, QVector<EpisodeInfo>> m_episodesBySeason;
    QVector<EpisodeInfo> m_currentEpisodes;
    QString m_selectedSeason;
    std::optional<double> m_resumePosition;
    int m_resumePercent = 0;
    bool m_isFavorite = false;
    quint64 m_generation = 0;

    SeasonModel m_seasonModel;
    EpisodeModel m_episodeModel;
};
