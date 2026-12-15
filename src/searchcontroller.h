#pragma once

#include "catalogcontroller.h"

#include <QAbstractListModel>
#include <QHash>
#include <QObject>
#include <QString>
#include <QStringView>
#include <QTimer>
#include <QVector>

#include <thread>

class LibraryController;

struct SearchResult {
    QString type;
    CatalogItem item;
    int score = 0;
};

class SearchModel : public QAbstractListModel {
    Q_OBJECT
    Q_PROPERTY(int count READ rowCount NOTIFY countChanged)
public:
    enum Roles {
        TypeRole = Qt::UserRole + 1,
        TitleRole,
        IconUrlRole,
        RatingTextRole,
        BadgeTextRole,
        SubtitleRole,
        YearRole,
        TypeBadgeRole,
        IsFavoriteRole,
        GenreRole,
        PlotRole
    };
    explicit SearchModel(QObject *parent = nullptr);
    int rowCount(const QModelIndex &parent = {}) const override;
    QVariant data(const QModelIndex &index, int role) const override;
    QHash<int, QByteArray> roleNames() const override;
    void setResults(QVector<SearchResult> results,
                    const QVector<bool> &favorites);
    void setFavorites(const QVector<bool> &favorites);
    const QVector<SearchResult> &results() const { return m_results; }

signals:
    void countChanged();

private:
    QVector<SearchResult> m_results;
    QVector<bool> m_favorites;
};

class SearchController : public QObject {
    Q_OBJECT

    Q_PROPERTY(QString query READ query NOTIFY stateChanged)
    Q_PROPERTY(QString filter READ filter NOTIFY stateChanged)
    Q_PROPERTY(int resultCount READ resultCount NOTIFY stateChanged)
    Q_PROPERTY(bool hasQuery READ hasQuery NOTIFY stateChanged)
    Q_PROPERTY(bool loading READ loading NOTIFY stateChanged)
    Q_PROPERTY(QString errorText READ errorText NOTIFY stateChanged)
    Q_PROPERTY(QObject *resultsModel READ resultsModel CONSTANT)

public:
    SearchController(CatalogController *catalog, LibraryController *library,
                     QObject *parent = nullptr);
    ~SearchController() override;

    QString query() const { return m_query; }
    QString filter() const { return m_filter; }
    int resultCount() const { return m_model.results().size(); }
    bool hasQuery() const { return !m_debouncedQuery.trimmed().isEmpty(); }
    bool loading() const;
    QString errorText() const;
    QObject *resultsModel() { return &m_model; }

    Q_INVOKABLE void setQuery(const QString &query);
    Q_INVOKABLE void setFilter(const QString &filter);
    Q_INVOKABLE void openResult(int index);
    Q_INVOKABLE void playResult(int index);
    Q_INVOKABLE void detailsResult(int index);
    Q_INVOKABLE void toggleFavorite(int index);

    static QString normalize(const QString &value);
    static int levenshtein(const QString &a, const QString &b);

signals:
    void stateChanged();
    void openItemRequested(const QString &type, const CatalogItem &item);
    void quickPlayItemRequested(const QString &type, const CatalogItem &item);
    void detailsItemRequested(const QString &type, const CatalogItem &item);
    void favoriteToggleRequested(const QString &type, const CatalogItem &item);

private:
    struct Document {
        QString type;
        CatalogItem item;
        QString title;
        QVector<QStringView> titleTokens;
        QString joinedFields;
    };

    struct Posting {
        int lastDocument = 0;
        QVector<int> documents;
    };

    struct IndexData {
        QVector<Document> documents;
        QHash<QString, Posting> inverted;
        QStringList vocabulary;
        QHash<int, QVector<QString>> vocabularyByLength;
    };

    struct CatalogSnapshot {
        QVector<CatalogItem> items[3];
        QVector<CatalogCategory> categories[3];
        int total = 0;
    };

    bool indexReady() const;
    QString currentAccountId() const;
    void scheduleIndexBuild();
    void startIndexBuild();
    void installIndex(IndexData data, quint64 generation, quint64 revision,
                      const QString &accountId);
    static IndexData buildIndex(const CatalogSnapshot &snapshot);
    void runSearch();
    void refreshFavorites();

    CatalogController *m_catalog = nullptr;
    LibraryController *m_library = nullptr;
    SearchModel m_model;
    QTimer m_debounce;
    QTimer m_indexTimer;
    QString m_query;
    QString m_debouncedQuery;
    QString m_filter = QStringLiteral("all");

    QVector<Document> m_documents;
    QHash<QString, Posting> m_inverted;
    QStringList m_vocabulary;
    QHash<int, QVector<QString>> m_vocabularyByLength;
    quint64 m_indexedRevision = 0;
    QString m_indexedAccountId;
    bool m_indexBuilt = false;
    std::thread m_indexThread;
    quint64 m_indexGeneration = 0;
    bool m_indexBuilding = false;
    bool m_searchPending = false;
};
