#include "updatecontroller.h"

#include "appversion.h"

#include <QCryptographicHash>
#include <QCoreApplication>
#include <QDateTime>
#include <QDir>
#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QNetworkReply>
#include <QNetworkRequest>
#include <QProcess>
#include <QSettings>
#include <QStandardPaths>
#include <QUuid>

namespace {

bool isAllowedUpdateUrl(const QUrl &url)
{
    if (!url.isValid() || url.scheme() != QStringLiteral("https")
        || !url.userInfo().isEmpty()
        || (url.port() != -1 && url.port() != 443))
        return false;
    const QString host = url.host().toLower();
    return host == QStringLiteral("github.com")
        || host == QStringLiteral("api.github.com")
        || host == QStringLiteral("release-assets.githubusercontent.com")
        || host == QStringLiteral("objects.githubusercontent.com");
}

QString normalizedSha256(QString value)
{
    value = value.trimmed();
    if (value.startsWith(QStringLiteral("sha256:"), Qt::CaseInsensitive))
        value.remove(0, 7);
    value = value.toLower();
    if (value.size() != 64)
        return QString();
    for (const QChar c : value) {
        if (!c.isDigit() && (c < QLatin1Char('a') || c > QLatin1Char('f')))
            return QString();
    }
    return value;
}

bool isStrictVersionComponent(const QString &part)
{
    if (part.isEmpty() || part.size() > 6)
        return false;
    if (part.size() > 1 && part.startsWith(QLatin1Char('0')))
        return false;
    for (const QChar c : part) {
        if (!c.isDigit())
            return false;
    }
    return true;
}

}

UpdateController::UpdateController(QObject *parent)
    : QObject(parent)
    , m_endpoint(QStringLiteral(
          "https://api.github.com/repos/kappa-05/Streamix/releases/latest"))
    , m_currentVersion(QStringLiteral(STREAMIX_VERSION))
{
}

QString UpdateController::currentVersion() const
{
    return m_currentVersion;
}

int UpdateController::compareVersions(const QString &a, const QString &b)
{
    const auto parts = [](QString version) {
        version = version.trimmed();
        if (version.startsWith(QLatin1Char('v')) || version.startsWith(QLatin1Char('V')))
            version.remove(0, 1);
        const int dash = version.indexOf(QLatin1Char('-'));
        if (dash >= 0)
            version.truncate(dash);
        QList<int> result;
        for (const QString &part : version.split(QLatin1Char('.'))) {
            if (!isStrictVersionComponent(part))
                return QList<int>();
            result.append(part.toInt());
        }
        return result;
    };
    const QList<int> left = parts(a);
    const QList<int> right = parts(b);
    if (left.isEmpty() || right.isEmpty())
        return 0;
    const int count = qMax(left.size(), right.size());
    for (int i = 0; i < count; ++i) {
        const int l = i < left.size() ? left.at(i) : 0;
        const int r = i < right.size() ? right.at(i) : 0;
        if (l != r)
            return l < r ? -1 : 1;
    }
    return 0;
}

bool UpdateController::parseRelease(const QByteArray &json, UpdateReleaseInfo *info)
{
    if (!info)
        return false;
    const QJsonDocument doc = QJsonDocument::fromJson(json);
    if (!doc.isObject())
        return false;
    const QJsonObject root = doc.object();
    if (root.value(QStringLiteral("draft")).toBool()
        || root.value(QStringLiteral("prerelease")).toBool())
        return false;
    QString tag = root.value(QStringLiteral("tag_name")).toString().trimmed();
    if (tag.startsWith(QLatin1Char('v')) || tag.startsWith(QLatin1Char('V')))
        tag.remove(0, 1);
    const QStringList tagParts = tag.split(QLatin1Char('.'));
    if (tagParts.size() < 2 || tagParts.size() > 3)
        return false;
    for (const QString &part : tagParts) {
        if (!isStrictVersionComponent(part))
            return false;
    }
    const QString expectedName =
        QStringLiteral("Streamix-Setup-%1.exe").arg(tag);
    for (const QJsonValue &value : root.value(QStringLiteral("assets")).toArray()) {
        const QJsonObject asset = value.toObject();
        if (asset.value(QStringLiteral("name")).toString() != expectedName)
            continue;
        const QUrl url(asset.value(QStringLiteral("browser_download_url")).toString());
        if (!isAllowedUpdateUrl(url))
            return false;
        const QJsonValue sizeValue = asset.value(QStringLiteral("size"));
        if (!sizeValue.isDouble())
            return false;
        const double sizeDouble = sizeValue.toDouble();
        const qint64 size = sizeValue.toVariant().toLongLong();
        if (size <= 0 || sizeDouble != double(size))
            return false;
        const QString sha256 =
            normalizedSha256(asset.value(QStringLiteral("digest")).toString());
        if (sha256.isEmpty())
            return false;
        info->version = tag;
        info->downloadUrl = url;
        info->size = size;
        info->sha256 = sha256;
        return true;
    }
    return false;
}

bool UpdateController::verifyFile(const QString &path, qint64 expectedSize,
                                  const QString &expectedSha256, QString *error)
{
    const QString sha256 = normalizedSha256(expectedSha256);
    if (expectedSize <= 0 || sha256.isEmpty()) {
        if (error)
            *error = QStringLiteral(
                "Verifica di integrità non riuscita: aggiornamento annullato.");
        return false;
    }
    QFile file(path);
    if (!file.open(QIODevice::ReadOnly)) {
        if (error)
            *error = QStringLiteral("Impossibile leggere il file scaricato.");
        return false;
    }
    if (file.size() <= 0 || file.size() != expectedSize) {
        if (error)
            *error = QStringLiteral("Download incompleto: dimensione non corretta.");
        return false;
    }
    QCryptographicHash hash(QCryptographicHash::Sha256);
    if (!hash.addData(&file)) {
        if (error)
            *error = QStringLiteral("Impossibile verificare il file scaricato.");
        return false;
    }
    if (QString::fromLatin1(hash.result().toHex()) != sha256) {
        if (error)
            *error = QStringLiteral(
                "Verifica di integrità non riuscita: aggiornamento annullato.");
        return false;
    }
    return true;
}

void UpdateController::setStatus(const QString &text)
{
    m_statusText = text;
    emit stateChanged();
}

void UpdateController::checkForUpdates(bool manual)
{
    if (m_checking || m_downloading)
        return;
    m_checking = true;
    m_errorText.clear();
    if (manual)
        m_statusText = QStringLiteral("Controllo aggiornamenti in corso…");
    emit stateChanged();

    QNetworkRequest request(m_endpoint);
    request.setHeader(QNetworkRequest::UserAgentHeader,
                      QStringLiteral(STREAMIX_USER_AGENT));
    request.setRawHeader("Accept", "application/vnd.github+json");
    request.setTransferTimeout(15000);
    m_reply = m_network.get(request);
    connect(m_reply, &QNetworkReply::finished, this, [this, manual]() {
        QNetworkReply *reply = m_reply;
        m_reply = nullptr;
        m_checking = false;
        const QByteArray body = reply->readAll();
        const bool networkOk = reply->error() == QNetworkReply::NoError;
        reply->deleteLater();
        UpdateReleaseInfo info;
        if (!networkOk || !parseRelease(body, &info)) {
            if (manual) {
                m_errorText = QStringLiteral(
                    "Impossibile controllare gli aggiornamenti. Riprova più tardi.");
                m_statusText = m_errorText;
            }
            emit stateChanged();
            return;
        }
        m_release = info;
        m_latestVersion = info.version;
        m_updateAvailable = compareVersions(info.version, m_currentVersion) > 0;
        if (m_updateAvailable) {
            m_statusText = QStringLiteral("È disponibile Streamix %1.").arg(info.version);
            bool suppressed = false;
            if (!manual) {
                QSettings settings;
                const QString dismissedVersion =
                    settings.value(QStringLiteral("updates/dismissedVersion")).toString();
                const QDateTime dismissedAt = settings
                    .value(QStringLiteral("updates/dismissedAt")).toDateTime();
                const qint64 dismissedAge = dismissedAt.isValid()
                    ? dismissedAt.secsTo(QDateTime::currentDateTime()) : -1;
                suppressed = dismissedVersion == info.version
                    && dismissedAge >= 0 && dismissedAge < 24 * 3600;
            }
            m_bannerVisible = !suppressed;
        } else {
            m_bannerVisible = false;
            if (manual)
                m_statusText = QStringLiteral("Streamix è aggiornato (versione %1).")
                                   .arg(m_currentVersion);
        }
        emit stateChanged();
    });
}

void UpdateController::dismissBanner()
{
    m_bannerVisible = false;
    QSettings settings;
    settings.setValue(QStringLiteral("updates/dismissedVersion"), m_latestVersion);
    settings.setValue(QStringLiteral("updates/dismissedAt"), QDateTime::currentDateTime());
    emit stateChanged();
}

void UpdateController::startUpdate()
{
    beginDownload(true);
}

void UpdateController::downloadUpdate()
{
    beginDownload(false);
}

void UpdateController::beginDownload(bool installAfter)
{
    if (!m_updateAvailable || m_downloading || m_checking)
        return;
    if (!isAllowedUpdateUrl(m_release.downloadUrl)
        || m_release.size <= 0 || normalizedSha256(m_release.sha256).isEmpty()) {
        m_installAfterDownload = false;
        m_errorText = QStringLiteral(
            "Aggiornamento non scaricabile in sicurezza: manca la verifica "
            "di integrità. Scaricalo dalla pagina delle release su GitHub.");
        m_statusText = m_errorText;
        m_bannerVisible = true;
        emit stateChanged();
        return;
    }
    m_installAfterDownload = installAfter;
    m_downloading = true;
    m_downloadPercent = 0;
    m_errorText.clear();
    m_bannerVisible = true;
    m_statusText = QStringLiteral("Download di Streamix %1 in corso…").arg(m_latestVersion);
    emit stateChanged();

    const QString dir = QStandardPaths::writableLocation(QStandardPaths::TempLocation);
    QDir().mkpath(dir);
    const QString unique = QUuid::createUuid().toString(QUuid::WithoutBraces);
    m_finalPath = QDir(dir).filePath(
        QStringLiteral("Streamix-Setup-%1-%2.exe").arg(m_latestVersion, unique));
    m_partPath = m_finalPath + QStringLiteral(".part");
    m_downloadFile = new QFile(m_partPath, this);
    if (!m_downloadFile->open(QIODevice::WriteOnly | QIODevice::NewOnly)) {
        failDownload(QStringLiteral("Impossibile salvare il download sul disco."));
        return;
    }
    startDownloadRequest(m_release.downloadUrl, 5);
}

void UpdateController::failDownload(const QString &error)
{
    if (m_downloadFile) {
        m_downloadFile->close();
        m_downloadFile->deleteLater();
        m_downloadFile = nullptr;
    }
    if (!m_partPath.isEmpty())
        QFile::remove(m_partPath);
    m_downloading = false;
    m_installAfterDownload = false;
    m_errorText = error;
    m_statusText = error;
    emit stateChanged();
}

void UpdateController::startDownloadRequest(const QUrl &url, int redirectsLeft)
{
    QNetworkRequest request(url);
    request.setHeader(QNetworkRequest::UserAgentHeader,
                      QStringLiteral(STREAMIX_USER_AGENT));
    request.setAttribute(QNetworkRequest::RedirectPolicyAttribute,
                         QNetworkRequest::ManualRedirectPolicy);
    request.setTransferTimeout(120000);
    m_reply = m_network.get(request);
    connect(m_reply, &QNetworkReply::readyRead, this, [this]() {
        if (!m_reply)
            return;
        const int status = m_reply
            ->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();
        const QByteArray chunk = m_reply->readAll();
        if (m_downloadFile && status >= 200 && status < 300)
            m_downloadFile->write(chunk);
    });
    connect(m_reply, &QNetworkReply::downloadProgress, this,
            [this](qint64 received, qint64 total) {
                const qint64 expected = total > 0 ? total : m_release.size;
                if (expected > 0) {
                    m_downloadPercent =
                        int(qMin<qint64>(100, received * 100 / expected));
                    emit stateChanged();
                }
            });
    connect(m_reply, &QNetworkReply::finished, this, [this, redirectsLeft]() {
        QNetworkReply *reply = m_reply;
        m_reply = nullptr;
        const int status = reply
            ->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();
        const QUrl redirect = reply
            ->attribute(QNetworkRequest::RedirectionTargetAttribute).toUrl();
        if (status >= 300 && status < 400 && !redirect.isEmpty()) {
            const QUrl target = reply->url().resolved(redirect);
            reply->deleteLater();
            if (redirectsLeft <= 0 || !isAllowedUpdateUrl(target)) {
                failDownload(QStringLiteral(
                    "Download non riuscito. Controlla la connessione e riprova."));
                return;
            }
            startDownloadRequest(target, redirectsLeft - 1);
            return;
        }
        if (m_downloadFile)
            m_downloadFile->write(reply->readAll());
        const bool networkOk = reply->error() == QNetworkReply::NoError
            && status >= 200 && status < 300;
        reply->deleteLater();
        if (!networkOk) {
            failDownload(QStringLiteral(
                "Download non riuscito. Controlla la connessione e riprova."));
            return;
        }
        if (m_downloadFile) {
            m_downloadFile->close();
            m_downloadFile->deleteLater();
            m_downloadFile = nullptr;
        }
        m_downloading = false;
        QString error;
        if (!verifyFile(m_partPath, m_release.size, m_release.sha256, &error)) {
            failDownload(error);
            return;
        }
        QFile::remove(m_finalPath);
        if (!QFile::rename(m_partPath, m_finalPath)) {
            failDownload(QStringLiteral(
                "Impossibile completare il download sul disco."));
            return;
        }
        m_downloadedPath = m_finalPath;
        m_downloadPercent = 100;
        m_statusText = QStringLiteral("Download completato e verificato.");
        emit stateChanged();
        if (m_installAfterDownload) {
            m_installAfterDownload = false;
            launchInstaller();
        }
    });
}

void UpdateController::launchInstaller()
{
#ifdef Q_OS_WIN
    const bool started = QProcess::startDetached(
        m_downloadedPath,
        {QStringLiteral("/SILENT"), QStringLiteral("/SUPPRESSMSGBOXES"),
         QStringLiteral("/NORESTART")});
    if (started) {
        QCoreApplication::quit();
        return;
    }
    m_errorText = QStringLiteral("Impossibile avviare l'installer di aggiornamento.");
#else
    m_errorText = QStringLiteral("L'aggiornamento diretto è disponibile solo su Windows.");
#endif
    m_statusText = m_errorText;
    emit stateChanged();
}
