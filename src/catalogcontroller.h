#pragma once

#include "account.h"

#include <QAbstractListModel>
#include <QJsonArray>
#include <QNetworkAccessManager>
#include <QObject>
#include <QString>
#include <QHash>
#include <QSet>
#include <QVector>

#include <memory>
#include <optional>

class M3uClient;

struct CatalogCategory {
    QString id;
    QString name;
};

struct CatalogItem {
    QString id;
    QString name;
    QString iconUrl;
    QString categoryId;
    QString ratingText;
    QString badgeText;
    QString subtitle;
    QString year;
    QString genre;
    QString plot;
    QString added;
    QString containerExtension;
    // Solo C++, mai esposti a QML (l'URL può contenere credenziali):
    // stream diretto M3U (direct_source web) e tvg-id per la futura
    // Guida TV. Per Xtream restano vuoti: l'URL si costruisce nel
    // blocco player.
    QString streamUrl;
    QString epgChannelId;
};

struct ParsedM3u {
    QVector<CatalogCategory> categories[3];
    QVector<CatalogItem> items[3];

    int totalItems() const
    {
        return items[0].size() + items[1].size() + items[2].size();
    }
};

class CategoryModel : public QAbstractListModel {
    Q_OBJECT

public:
    enum Roles { CategoryIdRole = Qt::UserRole + 1, NameRole };

    explicit CategoryModel(QObject *parent = nullptr);

    int rowCount(const QModelIndex &parent = {}) const override;
    QVariant data(const QModelIndex &index, int role) const override;
    QHash<int, QByteArray> roleNames() const override;

    void setCategories(QVector<CatalogCategory> categories);
    void clear();
    const QVector<CatalogCategory> &categories() const { return m_categories; }

private:
    QVector<CatalogCategory> m_categories;
};

class CatalogModel : public QAbstractListModel {
    Q_OBJECT

public:
    enum Roles {
        ItemIdRole = Qt::UserRole + 1,
        NameRole,
        IconUrlRole,
        RatingTextRole,
        BadgeTextRole,
        SubtitleRole,
        CategoryIdRole,
        EpgTitleRole,
        EpgStartRole,
        EpgProgressRole,
        IsFavoriteRole,
        YearRole,
        GenreRole,
        PlotRole
    };

    explicit CatalogModel(QObject *parent = nullptr);
    void setType(const QString &type) { m_type = type; }

    int rowCount(const QModelIndex &parent = {}) const override;
    QVariant data(const QModelIndex &index, int role) const override;
    QHash<int, QByteArray> roleNames() const override;

    void setItems(QVector<CatalogItem> items);
    void setCategoryFilter(const QString &categoryId);
    void clear();

    int totalCount() const { return m_items.size(); }
    int displayedCount() const { return m_filtered.size(); }
    QString categoryFilter() const { return m_categoryFilter; }

    // Elemento alla riga visualizzata (filtrata), solo C++: contiene
    // streamUrl, che non deve mai arrivare a QML.
    std::optional<CatalogItem> itemAt(int displayedIndex) const;
    const QVector<CatalogItem> &items() const { return m_items; }
    void setEpgPreview(const QString &itemId, const QString &title,
                       const QString &startText, int progressPercent);
    void setFavoriteKeys(const QSet<QString> &keys, bool m3uAccount);
    QString favoriteKeyFor(const CatalogItem &item) const;

private:
    struct EpgPreview { QString title; QString startText; int progress = -1; };
    QHash<QString, EpgPreview> m_epgPreviews;
    QSet<QString> m_favoriteKeys;
    bool m_m3uAccount = false;
    QString m_type;
    void rebuildFilter();

    QVector<CatalogItem> m_items;
    QVector<int> m_filtered;
    QString m_categoryFilter = QStringLiteral("all");
};

class CatalogController : public QObject {
    Q_OBJECT

    Q_PROPERTY(bool loading READ loading NOTIFY stateChanged)
    Q_PROPERTY(QString liveError READ liveError NOTIFY stateChanged)
    Q_PROPERTY(QString vodError READ vodError NOTIFY stateChanged)
    Q_PROPERTY(QString seriesError READ seriesError NOTIFY stateChanged)
    Q_PROPERTY(int liveCount READ liveCount NOTIFY stateChanged)
    Q_PROPERTY(int vodCount READ vodCount NOTIFY stateChanged)
    Q_PROPERTY(int seriesCount READ seriesCount NOTIFY stateChanged)
    Q_PROPERTY(int liveTotal READ liveTotal NOTIFY stateChanged)
    Q_PROPERTY(int vodTotal READ vodTotal NOTIFY stateChanged)
    Q_PROPERTY(int seriesTotal READ seriesTotal NOTIFY stateChanged)
    Q_PROPERTY(QString liveSelectedCategory READ liveSelectedCategory NOTIFY stateChanged)
    Q_PROPERTY(QString vodSelectedCategory READ vodSelectedCategory NOTIFY stateChanged)
    Q_PROPERTY(QString seriesSelectedCategory READ seriesSelectedCategory NOTIFY stateChanged)

    Q_PROPERTY(QObject *liveModel READ liveModel CONSTANT)
    Q_PROPERTY(QObject *vodModel READ vodModel CONSTANT)
    Q_PROPERTY(QObject *seriesModel READ seriesModel CONSTANT)
    Q_PROPERTY(QObject *liveCategories READ liveCategories CONSTANT)
    Q_PROPERTY(QObject *vodCategories READ vodCategories CONSTANT)
    Q_PROPERTY(QObject *seriesCategories READ seriesCategories CONSTANT)

public:
    explicit CatalogController(QObject *parent = nullptr);
    ~CatalogController() override;

    void setAccount(const std::optional<Account> &account,
                    const std::optional<ParsedM3u> &preloaded = std::nullopt);

    bool loading() const { return m_pending > 0; }
    QString liveError() const { return m_errors[0]; }
    QString vodError() const { return m_errors[1]; }
    QString seriesError() const { return m_errors[2]; }
    int liveCount() const { return m_models[0].displayedCount(); }
    int vodCount() const { return m_models[1].displayedCount(); }
    int seriesCount() const { return m_models[2].displayedCount(); }
    int liveTotal() const { return m_models[0].totalCount(); }
    int vodTotal() const { return m_models[1].totalCount(); }
    int seriesTotal() const { return m_models[2].totalCount(); }
    QString liveSelectedCategory() const { return m_models[0].categoryFilter(); }
    QString vodSelectedCategory() const { return m_models[1].categoryFilter(); }
    QString seriesSelectedCategory() const { return m_models[2].categoryFilter(); }

    QObject *liveModel() { return &m_models[0]; }
    QObject *vodModel() { return &m_models[1]; }
    QObject *seriesModel() { return &m_models[2]; }
    QObject *liveCategories() { return &m_categoryModels[0]; }
    QObject *vodCategories() { return &m_categoryModels[1]; }
    QObject *seriesCategories() { return &m_categoryModels[2]; }

    Q_INVOKABLE void refresh();
    Q_INVOKABLE void selectCategory(const QString &type, const QString &categoryId);
    Q_INVOKABLE void requestPlay(const QString &type, int displayedIndex);
    Q_INVOKABLE void requestQuickPlay(const QString &type, int displayedIndex);
    Q_INVOKABLE void requestEpg(int displayedIndex);
    Q_INVOKABLE void requestToggleFavorite(const QString &type, int displayedIndex);

    std::optional<Account> account() const { return m_account; }
    std::optional<CatalogItem> itemAt(const QString &type, int displayedIndex) const;
    const QVector<CatalogItem> &liveItems() const { return m_models[0].items(); }
    const QVector<CatalogItem> &items(const QString &type) const;
    const QVector<CatalogCategory> &categories(const QString &type) const
    {
        static const QVector<CatalogCategory> empty;
        const int index = typeIndex(type);
        return index < 0 ? empty : m_categoryModels[index].categories();
    }
    quint64 revision() const { return m_revision; }
    void setFavoriteKeys(const QSet<QString> &keys);
    const QVector<CatalogCategory> &liveCategoryList() const
    {
        return m_categoryModels[0].categories();
    }
    quint64 liveRevision() const { return m_liveRevision; }
    void setLiveEpgPreview(const QString &streamId, const QString &title,
                           const QString &startText, int progressPercent)
    {
        m_models[0].setEpgPreview(streamId, title, startText, progressPercent);
    }

    static QVector<CatalogCategory> parseCategories(const QJsonArray &data);
    static QVector<CatalogItem> parseItems(const QString &type, const QJsonArray &data);

signals:
    void stateChanged();
    void playRequested(const QString &type, int displayedIndex);
    void quickPlayRequested(const QString &type, int displayedIndex);
    void epgRequested(int displayedIndex);
    void favoriteToggleRequested(const QString &type, int displayedIndex);

private:
    static int typeIndex(const QString &type);
    void startLoad();
    void startM3uLoad(quint64 generation);
    void applyParsedM3u(const ParsedM3u &parsed);
    void clearAll();
    void fetch(int type, bool categories, bool isRetry, quint64 generation);
    void onFetchDone(int type, bool categories, bool isRetry, quint64 generation,
                     const std::optional<QJsonArray> &data, const QString &error,
                     bool transientError);
    void applyDefaultCategory(int type);

    QNetworkAccessManager m_network;
    std::unique_ptr<M3uClient> m_m3uClient;
    std::optional<Account> m_account;
    CatalogModel m_models[3];
    CategoryModel m_categoryModels[3];
    QString m_errors[3];
    bool m_userSelected[3] = {false, false, false};
    int m_pending = 0;
    quint64 m_generation = 0;
    quint64 m_liveRevision = 0;
    quint64 m_revision = 0;
};
