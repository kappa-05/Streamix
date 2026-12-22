#pragma once

#include "account.h"
#include "catalogcontroller.h"
#include "historystore.h"
#include "playbacktypes.h"
#include "tmdbcontroller.h"

#include <QAbstractListModel>
#include <QJsonObject>
#include <QMap>
#include <QNetworkAccessManager>
#include <QObject>
#include <QString>
#include <QVector>

#include <optional>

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
    QString number;
    QString name;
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
    Q_PROPERTY(bool tmdbUsed READ tmdbUsed NOTIFY stateChanged)
    Q_PROPERTY(QString tmdbRatingText READ tmdbRatingText NOTIFY stateChanged)
    Q_PROPERTY(bool quickPlayLoading READ quickPlayLoading NOTIFY stateChanged)
    Q_PROPERTY(QObject *seasonsModel READ seasonsModel CONSTANT)
    Q_PROPERTY(QObject *episodesModel READ episodesModel CONSTANT)

public:
    explicit DetailController(HistoryStore *history, TmdbController *tmdb = nullptr,
                              QObject *parent = nullptr);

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
    bool quickPlayLoading() const { return m_quickPlayLoading; }
    bool tmdbUsed() const { return m_tmdbInfo.has_value(); }
    QString tmdbRatingText() const
    {
        return m_tmdbInfo ? m_tmdbInfo->ratingText : QString();
    }
    void setFavorite(bool favorite);
    std::optional<Account> account() const { return m_account; }
    CatalogItem item() const { return m_item; }
    QString type() const { return m_type; }
    QObject *seasonsModel() { return &m_seasonModel; }
    QObject *episodesModel() { return &m_episodeModel; }

    void openDetail(const Account &account, const CatalogItem &item,
                    const QString &type);
    void quickPlay(const Account &account, const CatalogItem &item,
                   const QString &type);
    void cancelQuickPlay();

    Q_INVOKABLE void close();
    Q_INVOKABLE void refreshResume();
    Q_INVOKABLE void selectSeason(const QString &seasonNumber);
    Q_INVOKABLE void playFilm();
    Q_INVOKABLE void playFilmResume();
    Q_INVOKABLE void playFilmRestart();
    Q_INVOKABLE void playEpisode(int index);
    Q_INVOKABLE void toggleFavorite();

    static DetailInfo parseVodInfo(const QJsonObject &data, const CatalogItem &item);
    static DetailInfo parseSeriesInfo(const QJsonObject &data, const CatalogItem &item,
                                      QVector<SeasonInfo> *seasons,
                                      QMap<QString, QVector<EpisodeInfo>> *episodes);
    static DetailInfo infoFromCatalog(const CatalogItem &item, bool isSeries);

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
    void favoriteToggleRequested();
    void noticeRequested(const QString &message);
    void playRequested(const PlaybackContext &context,
                       const std::optional<double> &explicitSeek);

private:
    void fetchDetail(bool isRetry, quint64 generation);
    void fetchQuickSeries(const Account &account, const CatalogItem &item,
                          const std::optional<HistoryEntry> &historyEntry,
                          bool isRetry, quint64 generation);
    void finishQuickPlay();
    void applyMergedInfo();
    void applySeasons();

    HistoryStore *m_history = nullptr;
    TmdbController *m_tmdb = nullptr;
    QNetworkAccessManager m_network;

    bool m_open = false;
    bool m_loading = false;
    QString m_type;
    QString m_errorMessage;
    std::optional<Account> m_account;
    CatalogItem m_item;
    DetailInfo m_info;
    DetailInfo m_providerInfo;
    std::optional<TmdbMetadata> m_tmdbInfo;
    QVector<SeasonInfo> m_seasons;
    QMap<QString, QVector<EpisodeInfo>> m_episodesBySeason;
    QVector<EpisodeInfo> m_currentEpisodes;
    QString m_selectedSeason;
    std::optional<double> m_resumePosition;
    int m_resumePercent = 0;
    bool m_isFavorite = false;
    quint64 m_generation = 0;
    quint64 m_quickGeneration = 0;
    bool m_quickPlayLoading = false;

    SeasonModel m_seasonModel;
    EpisodeModel m_episodeModel;
};
