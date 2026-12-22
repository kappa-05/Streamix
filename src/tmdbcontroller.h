#pragma once

#include <QJsonObject>
#include <QNetworkAccessManager>
#include <QObject>
#include <QString>
#include <QVector>

#include <optional>

struct TmdbMetadata {
    QString plot;
    QString genre;
    QString ratingText;
    QString releaseYear;
    QString durationText;
    QString director;
    QString cast;
    QString posterUrl;
    QString backdropUrl;
};

class TmdbController : public QObject {
    Q_OBJECT

    Q_PROPERTY(bool enabled READ enabled NOTIFY changed)
    Q_PROPERTY(bool hasKey READ hasKey NOTIFY changed)
    Q_PROPERTY(QString language READ language NOTIFY changed)
    Q_PROPERTY(QString lastError READ lastError NOTIFY changed)
    Q_PROPERTY(int cacheCount READ cacheCount NOTIFY changed)

public:
    explicit TmdbController(const QString &dataDir = QString(),
                            QObject *parent = nullptr);

    bool enabled() const { return m_enabled; }
    bool hasKey() const { return !m_key.isEmpty(); }
    QString language() const { return m_language; }
    QString lastError() const { return m_lastError; }
    int cacheCount() const { return m_cache.size(); }

    Q_INVOKABLE void setEnabled(bool enabled);
    Q_INVOKABLE bool saveKey(const QString &key);
    Q_INVOKABLE void removeKey();
    Q_INVOKABLE void setLanguage(const QString &language);
    Q_INVOKABLE void clearCache();

    void enrich(quint64 token, const QString &rawTitle, const QString &year,
                bool isSeries);
    void cancelEnrich();

    void setBaseUrlForTest(const QString &baseUrl) { m_baseUrl = baseUrl; }

    static QString cleanTitle(const QString &rawTitle, QString *yearOut = nullptr);
    static QString normalizeTitle(const QString &title);
    static int matchScore(const QString &queryTitle, const QString &queryYear,
                          const QJsonObject &candidate, bool isSeries);
    static std::optional<QJsonObject> pickBestMatch(
        const QString &queryTitle, const QString &queryYear, bool isSeries,
        const QVector<QJsonObject> &candidates);
    static TmdbMetadata parseDetails(const QJsonObject &data, bool isSeries);
    static QString cacheKey(const QString &title, const QString &year,
                            bool isSeries, const QString &language);

signals:
    void changed();
    void enrichmentReady(quint64 token, const TmdbMetadata &metadata);

private:
    struct CacheEntry {
        QString key;
        qint64 fetchedAt = 0;
        TmdbMetadata metadata;
    };

    void loadSettings();
    bool persistSettings() const;
    void loadCache();
    bool persistCache() const;
    void pruneCache();
    std::optional<TmdbMetadata> cached(const QString &key) const;
    void storeInCache(const QString &key, const TmdbMetadata &metadata);
    void setLastError(const QString &error);
    void fetchDetails(quint64 token, qint64 tmdbId, bool isSeries,
                      const QString &key);
    void handleHttpError(int httpStatus);

    QString m_dataDir;
    QString m_settingsPath;
    QString m_cachePath;
    QString m_baseUrl = QStringLiteral("https://api.themoviedb.org/3");
    bool m_enabled = false;
    QString m_language = QStringLiteral("it");
    QString m_key;
    QString m_lastError;
    QVector<CacheEntry> m_cache;
    QNetworkAccessManager m_network;
    quint64 m_activeToken = 0;
    bool m_hasActiveToken = false;
};
