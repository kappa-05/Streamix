#pragma once

#include "account.h"
#include "catalogcontroller.h"

#include <QAbstractListModel>
#include <QDateTime>
#include <QHash>
#include <QJsonArray>
#include <QNetworkAccessManager>
#include <QSet>
#include <QObject>
#include <QString>
#include <QTimeZone>
#include <QTimer>
#include <QUrl>
#include <QVariantList>
#include <QVector>

#include <optional>

class XmltvController;

struct EpgProgram {
    QString id;
    QString title;
    QString description;
    qint64 startTimestamp = 0;
    qint64 stopTimestamp = 0;
    QString startText;
    QString endText;
    bool nowPlaying = false;
    int progressPercent = -1;
};

struct EpgCurrentProgram {
    bool available = false;
    QString title;
    QString startText;
    QString endText;
    int progressPercent = -1;
};

struct EpgSchedule {
    QString streamId;
    QString channelName;
    QString channelLogo;
    QVector<EpgProgram> listings;
    int currentIndex = -1;
    int nextIndex = -1;
};

class EpgChannelModel : public QAbstractListModel {
    Q_OBJECT
public:
    enum Roles {
        NameRole = Qt::UserRole + 1,
        IconUrlRole,
        CurrentTitleRole,
        SelectedRole
    };
    explicit EpgChannelModel(QObject *parent = nullptr);
    int rowCount(const QModelIndex &parent = {}) const override;
    QVariant data(const QModelIndex &index, int role) const override;
    QHash<int, QByteArray> roleNames() const override;
    void reset();
    void refreshRow(int row);
    void refreshAll();

    const QVector<CatalogItem> *items = nullptr;
    QVector<int> filtered;
    int selectedItemIndex = -1;
    QHash<QString, QString> currentTitles;
};

class EpgProgramModel : public QAbstractListModel {
    Q_OBJECT
public:
    enum Roles {
        TitleRole = Qt::UserRole + 1,
        DescriptionRole,
        StartTextRole,
        EndTextRole,
        NowPlayingRole,
        ProgressPercentRole
    };
    explicit EpgProgramModel(QObject *parent = nullptr);
    int rowCount(const QModelIndex &parent = {}) const override;
    QVariant data(const QModelIndex &index, int role) const override;
    QHash<int, QByteArray> roleNames() const override;
    void setPrograms(QVector<EpgProgram> programs);
    void updatePrograms(const QVector<EpgProgram> &programs);
    void clear();

private:
    QVector<EpgProgram> m_programs;
};

class EpgController : public QObject {
    Q_OBJECT

    Q_PROPERTY(bool loading READ loading NOTIFY stateChanged)
    Q_PROPERTY(bool modalOpen READ modalOpen NOTIFY stateChanged)
    Q_PROPERTY(bool modalFromPlayer READ modalFromPlayer NOTIFY stateChanged)
    Q_PROPERTY(QString errorMessage READ errorMessage NOTIFY stateChanged)
    Q_PROPERTY(QVariantList categories READ categories NOTIFY stateChanged)
    Q_PROPERTY(int totalChannels READ totalChannels NOTIFY stateChanged)
    Q_PROPERTY(int filteredChannels READ filteredChannels NOTIFY stateChanged)
    Q_PROPERTY(QString selectedCategory READ selectedCategory NOTIFY stateChanged)
    Q_PROPERTY(bool hasScheduleChannel READ hasScheduleChannel NOTIFY stateChanged)
    Q_PROPERTY(QString scheduleChannelName READ scheduleChannelName NOTIFY stateChanged)
    Q_PROPERTY(QString scheduleChannelIcon READ scheduleChannelIcon NOTIFY stateChanged)
    Q_PROPERTY(int scheduleProgramCount READ scheduleProgramCount NOTIFY stateChanged)
    Q_PROPERTY(QObject *channelsModel READ channelsModel CONSTANT)
    Q_PROPERTY(QObject *programsModel READ programsModel CONSTANT)

public:
    explicit EpgController(QObject *parent = nullptr);

    void setSource(const std::optional<Account> &account,
                   const QVector<CatalogItem> &liveItems,
                   const QVector<CatalogCategory> &liveCategories,
                   quint64 revision);

    void setPlayingItem(const std::optional<CatalogItem> &item);
    void setXmltvController(XmltvController *xmltv);

    QString currentSubtitleFor(const CatalogItem &item) const;
    EpgCurrentProgram currentProgramFor(const CatalogItem &item) const;
    void ensureCurrentPrograms(const QVector<CatalogItem> &items);

    bool loading() const { return m_loading; }
    bool modalOpen() const { return m_modalOpen; }
    bool modalFromPlayer() const { return m_modalFromPlayer; }
    QString errorMessage() const { return m_errorMessage; }
    QVariantList categories() const;
    int totalChannels() const { return m_items.size(); }
    int filteredChannels() const { return m_channelModel.filtered.size(); }
    QString selectedCategory() const { return m_selectedCategory; }
    bool hasScheduleChannel() const { return m_scheduleItem.has_value(); }
    QString scheduleChannelName() const
    {
        return m_scheduleItem ? m_scheduleItem->name : QString();
    }
    QString scheduleChannelIcon() const
    {
        if (!m_scheduleItem)
            return {};
        const QString clean = m_scheduleItem->iconUrl.trimmed();
        const QUrl url(clean);
        return (url.scheme() == QStringLiteral("https")
                || url.scheme() == QStringLiteral("http"))
                && !url.host().isEmpty()
            ? clean
            : QString();
    }
    int scheduleProgramCount() const { return m_schedule.listings.size(); }
    QObject *channelsModel() { return &m_channelModel; }
    QObject *programsModel() { return &m_programModel; }

    Q_INVOKABLE void setGuideActive(bool active);
    Q_INVOKABLE void setCategory(const QString &categoryId);
    Q_INVOKABLE void setSearch(const QString &text);
    Q_INVOKABLE void selectChannel(int filteredIndex);
    Q_INVOKABLE void playSelected();
    Q_INVOKABLE void playModal();
    Q_INVOKABLE void closeModal();
    Q_INVOKABLE void openModalForPlaying();

    void openModal(const CatalogItem &item, bool fromPlayer);

    static EpgSchedule parseListings(const QString &streamId,
                                     const QString &channelName,
                                     const QString &channelLogo,
                                     const QJsonArray &listings,
                                     qint64 nowSec,
                                     const QTimeZone &timeZone = QTimeZone::systemTimeZone());
    static QString decodeMaybeBase64(const QString &text);
    static qint64 parseTimestamp(const QJsonValue &value, const QString &fallbackText,
                                 const QTimeZone &timeZone);
    static QString formatTime(qint64 timestampSec, const QTimeZone &timeZone);
    static void refreshProgress(EpgSchedule &schedule, qint64 nowSec);

    void setTimeoutMsForTest(int ms) { m_timeoutMs = ms; }
    void setRetryDelayMsForTest(int ms) { m_retryDelayMs = ms; }
    void setNowSecForTest(qint64 nowSec) { m_nowSecOverride = nowSec; }
    int cacheSizeForTest() const { return m_cache.size(); }

signals:
    void stateChanged();
    void playRequested(const CatalogItem &item);
    void previewChanged(const QString &streamId, const QString &title,
                        const QString &startText, int progressPercent);

private:
    struct CacheEntry {
        EpgSchedule schedule;
        qint64 timestampMs = 0;
    };

    qint64 nowSec() const;
    QString cacheKey(const CatalogItem &item) const;
    void rebuildFilter(bool autoSelect);
    void selectItemIndex(int itemIndex, bool loadSchedule);
    void showScheduleFor(const CatalogItem &item);
    void loadSchedule(const CatalogItem &item);
    void fetchSchedule(const CatalogItem &item, bool isRetry, quint64 generation);
    void applySchedule(const CatalogItem &item, const EpgSchedule &schedule);
    void publishPreview(const EpgSchedule &schedule);
    std::optional<EpgSchedule> xmltvScheduleFor(const CatalogItem &item) const;
    void onXmltvChanged();
    QString cleanError(const QString &detail) const;
    void clearAll();

    QNetworkAccessManager m_network;
    XmltvController *m_xmltv = nullptr;
    QTimer m_progressTimer;
    std::optional<Account> m_account;
    QVector<CatalogItem> m_items;
    QVector<CatalogCategory> m_categories;
    quint64 m_revision = 0;
    bool m_hasSource = false;
    quint64 m_generation = 0;

    bool m_guideActive = false;
    QString m_selectedCategory = QStringLiteral("all");
    QString m_search;
    int m_selectedItemIndex = -1;

    std::optional<CatalogItem> m_scheduleItem;
    EpgSchedule m_schedule;
    bool m_loading = false;
    QString m_loadingKey;
    QString m_errorMessage;

    bool m_modalOpen = false;
    bool m_modalFromPlayer = false;
    std::optional<CatalogItem> m_modalItem;
    std::optional<CatalogItem> m_playingItem;

    QHash<QString, CacheEntry> m_cache;
    QSet<QString> m_fetchingKeys;
    EpgChannelModel m_channelModel;
    EpgProgramModel m_programModel;

    int m_timeoutMs = 8000;
    int m_retryDelayMs = 1000;
    qint64 m_nowSecOverride = -1;
};
