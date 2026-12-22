#pragma once

#include "catalogcontroller.h"
#include "epgcontroller.h"

#include <QHash>
#include <QNetworkAccessManager>
#include <QObject>
#include <QSet>
#include <QString>
#include <QTimer>
#include <QVariantList>
#include <QVector>

#include <memory>
#include <optional>

struct XmltvChannelInfo {
    QString id;
    QStringList names;
    QString iconUrl;
};

struct XmltvProgramInfo {
    QString channelId;
    QString title;
    QString description;
    QString category;
    qint64 startTimestamp = 0;
    qint64 stopTimestamp = 0;
};

struct XmltvIndexedData {
    QHash<QString, XmltvChannelInfo> channelsById;
    QHash<QString, QString> channelIdByNormalizedName;
    QSet<QString> ambiguousNames;
    QHash<QString, QVector<XmltvProgramInfo>> programsByChannel;
    int programCount = 0;
};

class XmltvController : public QObject {
    Q_OBJECT

    Q_PROPERTY(QVariantList sources READ sources NOTIFY changed)
    Q_PROPERTY(bool preferXmltv READ preferXmltv NOTIFY changed)
    Q_PROPERTY(int offsetMinutes READ offsetMinutes NOTIFY changed)
    Q_PROPERTY(bool anyUpdating READ anyUpdating NOTIFY changed)
    Q_PROPERTY(QString formError READ formError NOTIFY changed)

public:
    explicit XmltvController(const QString &dataDir = QString(),
                             QObject *parent = nullptr);
    ~XmltvController() override;

    QVariantList sources() const;
    bool preferXmltv() const { return m_preferXmltv; }
    int offsetMinutes() const { return m_offsetMinutes; }
    bool anyUpdating() const;
    QString formError() const { return m_formError; }
    bool hasEnabledSources() const;

    Q_INVOKABLE bool addUrlSource(const QString &name, const QString &url);
    Q_INVOKABLE bool addFileSource(const QString &name, const QString &pathOrUrl);
    Q_INVOKABLE void removeSource(const QString &id);
    Q_INVOKABLE void setSourceEnabled(const QString &id, bool enabled);
    Q_INVOKABLE void refreshSource(const QString &id);
    Q_INVOKABLE void refreshAll();
    Q_INVOKABLE void setPreferXmltv(bool prefer);
    Q_INVOKABLE void setOffsetMinutes(int minutes);

    std::optional<EpgSchedule> scheduleFor(const CatalogItem &item,
                                           qint64 nowSec) const;

    void setNowSecForTest(qint64 nowSec) { m_nowSecOverride = nowSec; }
    int sourceCountForTest() const { return m_sources.size(); }

    static QString normalizeChannelName(const QString &name);
    static qint64 parseXmltvDateTime(const QString &text);
    static std::optional<QByteArray> decompressMaybeGzip(
        const QByteArray &data, qsizetype maxOutput, QString *errorOut);
    static std::shared_ptr<XmltvIndexedData> parseXmltv(
        const QByteArray &data, qint64 nowSec, QString *errorOut);
    static std::shared_ptr<XmltvIndexedData> indexData(
        const QVector<XmltvChannelInfo> &channels,
        const QVector<XmltvProgramInfo> &programs);

signals:
    void changed();
    void dataChanged();

private:
    struct Source {
        QString id;
        QString name;
        QString type;
        QString location;
        bool enabled = true;
        qint64 lastUpdatedMs = 0;
        int channelCount = 0;
        int programCount = 0;
        QString error;
        bool updating = false;
        quint64 generation = 0;
        std::shared_ptr<XmltvIndexedData> data;
    };

    qint64 nowSec() const;
    qint64 nowMs() const;
    Source *findSource(const QString &id);
    const Source *findSource(const QString &id) const;
    QString cachePathFor(const QString &id) const;
    void loadSettings();
    bool persistSettings() const;
    void loadCacheAsync(const QString &id);
    void refreshIfStale();
    void startRefresh(Source &source);
    void applyParsed(const QString &id, quint64 generation,
                     const std::shared_ptr<XmltvIndexedData> &data,
                     const QString &error, bool fromCache);
    void setFormError(const QString &error);
    QString locationLabel(const Source &source) const;

    QString m_dataDir;
    QString m_settingsPath;
    QVector<Source> m_sources;
    bool m_preferXmltv = false;
    int m_offsetMinutes = 0;
    QString m_formError;
    QNetworkAccessManager m_network;
    QTimer m_dailyTimer;
    qint64 m_nowSecOverride = -1;
};
