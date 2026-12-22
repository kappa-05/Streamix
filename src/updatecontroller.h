#pragma once

#include <QByteArray>
#include <QNetworkAccessManager>
#include <QObject>
#include <QString>
#include <QUrl>

class QFile;
class QNetworkReply;

struct UpdateReleaseInfo {
    QString version;
    QUrl downloadUrl;
    qint64 size = -1;
    QString sha256;
};

class UpdateController : public QObject
{
    Q_OBJECT
    Q_PROPERTY(QString currentVersion READ currentVersion CONSTANT)
    Q_PROPERTY(QString latestVersion READ latestVersion NOTIFY stateChanged)
    Q_PROPERTY(bool updateAvailable READ updateAvailable NOTIFY stateChanged)
    Q_PROPERTY(bool bannerVisible READ bannerVisible NOTIFY stateChanged)
    Q_PROPERTY(bool checking READ checking NOTIFY stateChanged)
    Q_PROPERTY(bool downloading READ downloading NOTIFY stateChanged)
    Q_PROPERTY(int downloadPercent READ downloadPercent NOTIFY stateChanged)
    Q_PROPERTY(QString statusText READ statusText NOTIFY stateChanged)
    Q_PROPERTY(QString errorText READ errorText NOTIFY stateChanged)

public:
    explicit UpdateController(QObject *parent = nullptr);

    QString currentVersion() const;
    QString latestVersion() const { return m_latestVersion; }
    bool updateAvailable() const { return m_updateAvailable; }
    bool bannerVisible() const { return m_bannerVisible; }
    bool checking() const { return m_checking; }
    bool downloading() const { return m_downloading; }
    int downloadPercent() const { return m_downloadPercent; }
    QString statusText() const { return m_statusText; }
    QString errorText() const { return m_errorText; }

    Q_INVOKABLE void checkForUpdates(bool manual);
    Q_INVOKABLE void dismissBanner();
    Q_INVOKABLE void startUpdate();
    Q_INVOKABLE void downloadUpdate();

    void setEndpointForTesting(const QUrl &url) { m_endpoint = url; }
    void setCurrentVersionForTesting(const QString &version) { m_currentVersion = version; }
    QString downloadedPath() const { return m_downloadedPath; }

    static int compareVersions(const QString &a, const QString &b);
    static bool parseRelease(const QByteArray &json, UpdateReleaseInfo *info);
    static bool verifyFile(const QString &path, qint64 expectedSize,
                           const QString &expectedSha256, QString *error);

signals:
    void stateChanged();

private:
    void setStatus(const QString &text);
    void finishCheck(bool manual, bool ok);
    void launchInstaller();
    void beginDownload(bool installAfter);
    void startDownloadRequest(const QUrl &url, int redirectsLeft);
    void failDownload(const QString &error);

    QNetworkAccessManager m_network;
    QUrl m_endpoint;
    QString m_currentVersion;
    QString m_latestVersion;
    UpdateReleaseInfo m_release;
    bool m_updateAvailable = false;
    bool m_bannerVisible = false;
    bool m_checking = false;
    bool m_downloading = false;
    bool m_installAfterDownload = false;
    int m_downloadPercent = 0;
    QString m_statusText;
    QString m_errorText;
    QString m_downloadedPath;
    QString m_partPath;
    QString m_finalPath;
    QFile *m_downloadFile = nullptr;
    QNetworkReply *m_reply = nullptr;
};
