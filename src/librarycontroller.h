#pragma once

#include "account.h"
#include "catalogcontroller.h"
#include "favoritesstore.h"
#include "epgcontroller.h"
#include "historystore.h"
#include "recentlivestore.h"
#include "playbacktypes.h"

#include <QAbstractListModel>
#include <QObject>
#include <QString>
#include <QVector>

#include <optional>

struct LibraryCard {
    QString type;
    QString title;
    QString subtitle;
    QString iconUrl;
    QString ratingText;
    QString badgeText;
    QString year;
    QString genre;
    QString plot;
    QString detailText;
    int percent = 0;
    int progressPercent = 0;
    bool isFavorite = false;
    QString key;
    std::optional<CatalogItem> item;
    std::optional<HistoryEntry> history;
    std::optional<FavoriteEntry> favorite;
};

class LibraryModel : public QAbstractListModel {
    Q_OBJECT
    Q_PROPERTY(int count READ rowCount NOTIFY countChanged)
public:
    enum Roles {
        TypeRole = Qt::UserRole + 1,
        TitleRole,
        SubtitleRole,
        IconUrlRole,
        RatingTextRole,
        BadgeTextRole,
        YearRole,
        PercentRole,
        ProgressPercentRole,
        IsFavoriteRole,
        GenreRole,
        PlotRole,
        DetailTextRole
    };
    explicit LibraryModel(QObject *parent = nullptr);
    int rowCount(const QModelIndex &parent = {}) const override;
    QVariant data(const QModelIndex &index, int role) const override;
    QHash<int, QByteArray> roleNames() const override;
    void setCards(QVector<LibraryCard> cards);
    const QVector<LibraryCard> &cards() const { return m_cards; }

signals:
    void countChanged();

private:
    QVector<LibraryCard> m_cards;
};

class LibraryController : public QObject {
    Q_OBJECT

    Q_PROPERTY(int favoritesCount READ favoritesCount NOTIFY stateChanged)
    Q_PROPERTY(int favoritesShownCount READ favoritesShownCount NOTIFY stateChanged)
    Q_PROPERTY(QString favoriteSearch READ favoriteSearch NOTIFY stateChanged)
    Q_PROPERTY(bool homeLoading READ homeLoading NOTIFY stateChanged)
    Q_PROPERTY(QString homeError READ homeError NOTIFY stateChanged)
    Q_PROPERTY(bool homeHasContent READ homeHasContent NOTIFY stateChanged)
    Q_PROPERTY(bool heroVisible READ heroVisible NOTIFY stateChanged)
    Q_PROPERTY(QString heroTitle READ heroTitle NOTIFY stateChanged)
    Q_PROPERTY(QString heroKicker READ heroKicker NOTIFY stateChanged)
    Q_PROPERTY(QString heroMeta READ heroMeta NOTIFY stateChanged)
    Q_PROPERTY(QString heroPlot READ heroPlot NOTIFY stateChanged)
    Q_PROPERTY(QString heroPoster READ heroPoster NOTIFY stateChanged)
    Q_PROPERTY(QString heroPrimaryLabel READ heroPrimaryLabel NOTIFY stateChanged)
    Q_PROPERTY(bool heroShowMoreInfo READ heroShowMoreInfo NOTIFY stateChanged)
    Q_PROPERTY(int historyCount READ historyCount NOTIFY stateChanged)
    Q_PROPERTY(int newCount READ newCount NOTIFY stateChanged)
    Q_PROPERTY(int homeFilmCount READ homeFilmCount NOTIFY stateChanged)
    Q_PROPERTY(int homeSeriesCount READ homeSeriesCount NOTIFY stateChanged)
    Q_PROPERTY(int favoriteLiveCount READ favoriteLiveCount NOTIFY stateChanged)
    Q_PROPERTY(int recentLiveCount READ recentLiveCount NOTIFY stateChanged)

    Q_PROPERTY(QObject *favoritesModel READ favoritesModel CONSTANT)
    Q_PROPERTY(QObject *historyModel READ historyModel CONSTANT)
    Q_PROPERTY(QObject *vodHistoryModel READ vodHistoryModel CONSTANT)
    Q_PROPERTY(QObject *seriesHistoryModel READ seriesHistoryModel CONSTANT)
    Q_PROPERTY(QObject *newModel READ newModel CONSTANT)
    Q_PROPERTY(QObject *filmModel READ filmModel CONSTANT)
    Q_PROPERTY(QObject *seriesModel READ seriesModel CONSTANT)
    Q_PROPERTY(QObject *favoriteLiveModel READ favoriteLiveModel CONSTANT)
    Q_PROPERTY(QObject *recentLiveModel READ recentLiveModel CONSTANT)

public:
    LibraryController(CatalogController *catalog, HistoryStore *history,
                      FavoritesStore *favorites, const QString &dataDir = QString(),
                      QObject *parent = nullptr);

    void setAccount(const std::optional<Account> &account);
    void setEpgController(EpgController *epg) { m_epg = epg; }
    void refresh();
    void recordRecentLive(const CatalogItem &item);

    int favoritesCount() const { return m_favorites->entries().size(); }
    int favoritesShownCount() const { return m_favoritesModel.cards().size(); }
    QString favoriteSearch() const { return m_favoriteSearch; }
    bool homeLoading() const;
    QString homeError() const;
    bool homeHasContent() const;
    bool heroVisible() const { return m_hero.has_value(); }
    QString heroTitle() const { return m_hero ? m_hero->title : QString(); }
    QString heroKicker() const { return m_heroKicker; }
    QString heroMeta() const { return m_heroMeta; }
    QString heroPlot() const { return m_heroPlot; }
    QString heroPoster() const { return m_hero ? m_hero->iconUrl : QString(); }
    QString heroPrimaryLabel() const { return m_heroPrimaryLabel; }
    bool heroShowMoreInfo() const { return m_heroShowMoreInfo; }
    int historyCount() const { return m_historyModel.cards().size(); }
    int newCount() const { return m_newModel.cards().size(); }
    int homeFilmCount() const { return m_filmModel.cards().size(); }
    int homeSeriesCount() const { return m_seriesModel.cards().size(); }
    int favoriteLiveCount() const { return m_favoriteLiveModel.cards().size(); }
    int recentLiveCount() const { return m_recentLiveModel.cards().size(); }

    QObject *favoritesModel() { return &m_favoritesModel; }
    QObject *historyModel() { return &m_historyModel; }
    QObject *vodHistoryModel() { return &m_vodHistoryModel; }
    QObject *seriesHistoryModel() { return &m_seriesHistoryModel; }
    QObject *newModel() { return &m_newModel; }
    QObject *filmModel() { return &m_filmModel; }
    QObject *seriesModel() { return &m_seriesModel; }
    QObject *favoriteLiveModel() { return &m_favoriteLiveModel; }
    QObject *recentLiveModel() { return &m_recentLiveModel; }

    Q_INVOKABLE void setFavoriteSearch(const QString &query);
    Q_INVOKABLE void openCard(const QString &section, int index);
    Q_INVOKABLE void playCard(const QString &section, int index);
    Q_INVOKABLE void heroPrimary();
    Q_INVOKABLE void heroMoreInfo();
    Q_INVOKABLE void toggleCardFavorite(const QString &section, int index);
    Q_INVOKABLE void openHistory(const QString &filter, int index);
    Q_INVOKABLE void removeHistory(const QString &filter, int index);
    Q_INVOKABLE void removeRecentLive(int index);

    bool toggleFavorite(const CatalogItem &item, const QString &type);
    bool isFavorite(const CatalogItem &item, const QString &type) const;
    QString favoriteKey(const CatalogItem &item, const QString &type) const;

    static QString historySubtitle(const HistoryEntry &entry);
    static QString historyBadge(const HistoryEntry &entry);
    static int historyProgressPercent(const HistoryEntry &entry);
    static qint64 parseProviderAddedMs(const QString &added);
    static bool matchesFavoriteSearch(const QString &title, const QString &query);

signals:
    void stateChanged();
    void openItemRequested(const QString &type, const CatalogItem &item);
    void quickPlayItemRequested(const QString &type, const CatalogItem &item);
    void playContextRequested(const PlaybackContext &context);
    void noticeRequested(const QString &message);

private:
    struct NewEntry {
        QString type;
        QString contentId;
        QString title;
        qint64 detectedAt = 0;
    };

    LibraryCard cardForItem(const CatalogItem &item, const QString &type) const;
    std::optional<CatalogItem> resolveItem(const QString &type,
                                           const QString &contentId,
                                           const QString &key) const;
    void rebuild();
    void rebuildFavorites();
    void rebuildHistory();
    void rebuildHome();
    void rebuildLiveRows();
    QString liveCategoryName(const QString &categoryId) const;
    void updateNewContent();
    QString newContentPath() const;
    void openResolved(const QString &type, const std::optional<CatalogItem> &item,
                      const QString &fallbackTitle);
    void openHistoryEntry(const HistoryEntry &entry);
    const LibraryModel *modelForSection(const QString &section) const;

    CatalogController *m_catalog = nullptr;
    HistoryStore *m_history = nullptr;
    FavoritesStore *m_favorites = nullptr;
    EpgController *m_epg = nullptr;
    RecentLiveStore m_recentLive;
    QString m_dataDir;
    std::optional<Account> m_account;
    QString m_favoriteSearch;

    LibraryModel m_favoritesModel;
    LibraryModel m_historyModel;
    LibraryModel m_vodHistoryModel;
    LibraryModel m_seriesHistoryModel;
    LibraryModel m_newModel;
    LibraryModel m_filmModel;
    LibraryModel m_seriesModel;
    LibraryModel m_favoriteLiveModel;
    LibraryModel m_recentLiveModel;

    std::optional<LibraryCard> m_hero;
    QString m_heroKind;
    QString m_heroKicker;
    QString m_heroMeta;
    QString m_heroPlot;
    QString m_heroPrimaryLabel;
    bool m_heroShowMoreInfo = false;

    bool m_newInitialized = false;
    QString m_newContentCorruptPath;
    bool m_newContentErrorNotified = false;
    QSet<QString> m_seenVod;
    QSet<QString> m_seenSeries;
    QVector<NewEntry> m_newEntries;
    quint64 m_catalogRevisionSeen = 0;
    bool m_catalogSeenOnce = false;
};
