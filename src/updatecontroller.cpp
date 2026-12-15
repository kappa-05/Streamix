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
            bool ok = false;
            const int value = part.toInt(&ok);
            if (!ok || value < 0)
                return QList<int>();
            result.append(value);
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
    if (tag.isEmpty() || compareVersions(tag, tag) != 0
        || tag.split(QLatin1Char('.')).size() < 2)
        return false;
    for (const QString &part : tag.split(QLatin1Char('.'))) {
        bool ok = false;
        part.toInt(&ok);
        if (!ok)
            return false;
    }
    const QString expectedName =
        QStringLiteral("Streamix-Setup-%1.exe").arg(tag);
    for (const QJsonValue &value : root.value(QStringLiteral("assets")).toArray()) {
        const QJsonObject asset = value.toObject();
        if (asset.value(QStringLiteral("name")).toString() != expectedName)
            continue;
        const QUrl url(asset.value(QStringLiteral("browser_download_url")).toString());
        if (!url.isValid() || (url.scheme() != QStringLiteral("https")
                               && url.scheme() != QStringLiteral("http")))
            return false;
        info->version = tag;
        info->downloadUrl = url;
        info->size = asset.value(QStringLiteral("size")).toVariant().toLongLong();
        QString digest = asset.value(QStringLiteral("digest")).toString().trimmed();
        if (digest.startsWith(QStringLiteral("sha256:"), Qt::CaseInsensitive))
            digest.remove(0, 7);
        info->sha256 = digest.toLower();
        return true;
    }
    return false;
}

bool UpdateController::verifyFile(const QString &path, qint64 expectedSize,
                                  const QString &expectedSha256, QString *error)
{
    QFile file(path);
    if (!file.open(QIODevice::ReadOnly)) {
        if (error)
            *error = QStringLiteral("Impossibile leggere il file scaricato.");
        return false;
    }
    if (expectedSize > 0 && file.size() != expectedSize) {
        if (error)
            *error = QStringLiteral("Download incompleto: dimensione non corretta.");
        return false;
    }
    if (!expectedSha256.isEmpty()) {
        QCryptographicHash hash(QCryptographicHash::Sha256);
        if (!hash.addData(&file)) {
            if (error)
                *error = QStringLiteral("Impossibile verificare il file scaricato.");
            return false;
        }
        if (QString::fromLatin1(hash.result().toHex()) != expectedSha256.toLower()) {
            if (error)
                *error = QStringLiteral(
                    "Verifica di integrità non riuscita: aggiornamento annullato.");
            return false;
        }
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
                suppressed = dismissedVersion == info.version && dismissedAt.isValid()
                    && dismissedAt.secsTo(QDateTime::currentDateTime()) < 24 * 3600;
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
    m_installAfterDownload = true;
    downloadUpdate();
}

void UpdateController::downloadUpdate()
{
    if (!m_updateAvailable || m_downloading || m_checking)
        return;
    m_downloading = true;
    m_downloadPercent = 0;
    m_errorText.clear();
    m_bannerVisible = true;
    m_statusText = QStringLiteral("Download di Streamix %1 in corso…").arg(m_latestVersion);
    emit stateChanged();

    const QString dir = QStandardPaths::writableLocation(QStandardPaths::TempLocation);
    QDir().mkpath(dir);
    const QString finalPath =
        QDir(dir).filePath(QStringLiteral("Streamix-Setup-%1.exe").arg(m_latestVersion));
    const QString partPath = finalPath + QStringLiteral(".part");
    QFile::remove(partPath);
    auto *file = new QFile(partPath, this);
    if (!file->open(QIODevice::WriteOnly)) {
        m_downloading = false;
        m_installAfterDownload = false;
        m_errorText = QStringLiteral("Impossibile salvare il download sul disco.");
        m_statusText = m_errorText;
        file->deleteLater();
        emit stateChanged();
        return;
    }

    QNetworkRequest request(m_release.downloadUrl);
    request.setHeader(QNetworkRequest::UserAgentHeader,
                      QStringLiteral(STREAMIX_USER_AGENT));
    request.setAttribute(QNetworkRequest::RedirectPolicyAttribute,
                         QNetworkRequest::NoLessSafeRedirectPolicy);
    request.setTransferTimeout(120000);
    m_reply = m_network.get(request);
    connect(m_reply, &QNetworkReply::readyRead, this, [this, file]() {
        file->write(m_reply->readAll());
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
    connect(m_reply, &QNetworkReply::finished, this, [this, file, partPath, finalPath]() {
        QNetworkReply *reply = m_reply;
        m_reply = nullptr;
        file->write(reply->readAll());
        file->close();
        const bool networkOk = reply->error() == QNetworkReply::NoError;
        reply->deleteLater();
        m_downloading = false;
        QString error;
        if (!networkOk) {
            error = QStringLiteral("Download non riuscito. Controlla la connessione e riprova.");
        } else if (!verifyFile(partPath, m_release.size, m_release.sha256, &error)) {
            // error già valorizzato
        }
        if (!error.isEmpty()) {
            QFile::remove(partPath);
            m_installAfterDownload = false;
            m_errorText = error;
            m_statusText = error;
            file->deleteLater();
            emit stateChanged();
            return;
        }
        QFile::remove(finalPath);
        if (!QFile::rename(partPath, finalPath)) {
            m_installAfterDownload = false;
            m_errorText = QStringLiteral("Impossibile completare il download sul disco.");
            m_statusText = m_errorText;
            file->deleteLater();
            emit stateChanged();
            return;
        }
        m_downloadedPath = finalPath;
        m_downloadPercent = 100;
        m_statusText = QStringLiteral("Download completato e verificato.");
        file->deleteLater();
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
