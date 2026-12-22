#include "xtreamclient.h"
#include "appversion.h"

#include <QDateTime>
#include <QJsonDocument>
#include <QNetworkReply>
#include <QNetworkRequest>
#include <QRegularExpression>
#include <QStringList>
#include <QUrl>
#include <QUrlQuery>

#include <cmath>
#include <memory>

namespace {

constexpr int kTimeoutMs = 15000;
constexpr qint64 kMaxLoginBytes = 64LL * 1024 * 1024;

QString variantToString(const QJsonValue &value)
{
    if (value.isString())
        return value.toString();
    if (value.isDouble()) {
        const double number = value.toDouble();
        if (!std::isfinite(number))
            return {};
        if (number >= -9223372036854775808.0
            && number < 9223372036854775808.0
            && number == std::trunc(number))
            return QString::number(static_cast<qint64>(number));
        return QString::number(number);
    }
    return {};
}

}

XtreamClient::XtreamClient(QObject *parent)
    : QObject(parent)
{
}

QString XtreamClient::normalizeHost(const QString &host)
{
    QString clean = host.trimmed();
    if (clean.isEmpty())
        return {};

    static const QRegularExpression scheme(
        QStringLiteral("^[a-z][a-z0-9+.-]*://"),
        QRegularExpression::CaseInsensitiveOption);
    if (scheme.match(clean).hasMatch()) {
        if (!clean.startsWith(QStringLiteral("http://"), Qt::CaseInsensitive)
            && !clean.startsWith(QStringLiteral("https://"),
                                  Qt::CaseInsensitive))
            return {};
    } else if (clean.startsWith(QStringLiteral("//"))) {
        clean = QStringLiteral("http:") + clean;
    } else {
        clean = QStringLiteral("http://") + clean;
    }

    const QUrl url(clean);
    if (!url.isValid() || url.host().isEmpty())
        return {};

    const QString authority = clean.mid(clean.indexOf(QStringLiteral("://")) + 3)
                                  .section(QLatin1Char('/'), 0, 0)
                                  .section(QLatin1Char('?'), 0, 0)
                                  .section(QLatin1Char('#'), 0, 0);
    const QString hostPort = authority.section(QLatin1Char('@'), -1);
    QString portText;
    if (hostPort.startsWith(QLatin1Char('['))) {
        const int close = hostPort.indexOf(QLatin1Char(']'));
        if (close >= 0 && close + 1 < hostPort.size()
            && hostPort.at(close + 1) == QLatin1Char(':'))
            portText = hostPort.mid(close + 2);
    } else if (hostPort.contains(QLatin1Char(':'))) {
        portText = hostPort.section(QLatin1Char(':'), -1);
    }
    if (!portText.isEmpty()) {
        bool ok = false;
        const int port = portText.toInt(&ok);
        if (!ok || port < 1 || port > 65535)
            return {};
    } else if (hostPort.endsWith(QLatin1Char(':'))) {
        return {};
    }

    QString path = url.path();
    static const QRegularExpression suffix(
        QStringLiteral("/(player_api\\.php|get\\.php|xmltv\\.php|c|portal|stalker|client_area)$"),
        QRegularExpression::CaseInsensitiveOption);
    for (;;) {
        while (path.endsWith(QLatin1Char('/')))
            path.chop(1);
        const QString before = path;
        path.remove(suffix);
        if (path == before)
            break;
    }

    QString hostPart = url.host();
    if (hostPart.contains(QLatin1Char(':')))
        hostPart = QLatin1Char('[') + hostPart + QLatin1Char(']');
    if (url.port() != -1)
        hostPart += QLatin1Char(':') + QString::number(url.port());

    return url.scheme().toLower() + QStringLiteral("://") + hostPart + path;
}

QString XtreamClient::sanitizeDetail(const QString &detail)
{
    return sanitizeDetail(detail, {});
}

QString XtreamClient::sanitizeDetail(const QString &detail,
                                     const QStringList &secrets)
{
    QString clean = detail.trimmed();
    if (clean.isEmpty())
        return {};
    for (const QString &secret : secrets) {
        if (secret.isEmpty())
            continue;
        clean.replace(secret, QStringLiteral("…"));
        const QString encoded =
            QString::fromLatin1(QUrl::toPercentEncoding(secret));
        if (encoded != secret)
            clean.replace(encoded, QStringLiteral("…"), Qt::CaseInsensitive);
    }
    static const QRegularExpression credentials(
        QStringLiteral("://[^\\s/]*@"));
    clean.replace(credentials, QStringLiteral("://…@"));
    static const QRegularExpression keyValue(
        QStringLiteral(
            "(\\b(?:username|user_name|user|password|passwd|pwd|pass|token|"
            "access_token|api[_-]?key|auth|secret|session)\\b\\s*[:=]\\s*)"
            "(?:\"[^\"]*\"|'[^']*'|[^\\s&\"'<>},;]+)"),
        QRegularExpression::CaseInsensitiveOption);
    clean.replace(keyValue, QStringLiteral("…"));
    static const QRegularExpression jsonKeyValue(
        QStringLiteral(
            "(\"(?:username|user_name|user|password|passwd|pwd|pass|token|"
            "access_token|api[_-]?key|auth|secret|session)\"\\s*:\\s*\")[^\"]*\""),
        QRegularExpression::CaseInsensitiveOption);
    clean.replace(jsonKeyValue, QStringLiteral("\\1…\""));
    if (clean.size() > 300)
        clean = clean.left(300).trimmed() + QStringLiteral("…");
    return clean;
}

QString XtreamClient::accountIdFor(const QString &host,
                                   const QString &username)
{
    const QString normalized = normalizeHost(host);
    const QString base = normalized.isEmpty() ? host.trimmed() : normalized;
    return QStringLiteral("xtream:") + base + QLatin1Char('#')
        + QString::fromLatin1(QUrl::toPercentEncoding(username));
}

QString XtreamClient::legacyAccountIdFor(const QString &host,
                                         const QString &username)
{
    return username + QLatin1Char('@') + QUrl(normalizeHost(host)).host();
}

bool XtreamClient::isLegacyAccountId(const QString &id, const QString &host,
                                     const QString &username)
{
    return !id.isEmpty() && id == legacyAccountIdFor(host, username)
        && id != accountIdFor(host, username);
}

std::optional<Account> XtreamClient::parseLoginResponse(const QJsonObject &data,
                                                        const QString &host,
                                                        const QString &username,
                                                        const QString &password,
                                                        QString *error)
{
    QJsonObject userInfo = data.value(QStringLiteral("user_info")).toObject();
    if (userInfo.isEmpty())
        userInfo = data.value(QStringLiteral("userInfo")).toObject();
    if (userInfo.isEmpty()) {
        const QString message = sanitizeDetail(
            data.value(QStringLiteral("message")).toString(),
            {username, password});
        const QString fallback = sanitizeDetail(
            data.value(QStringLiteral("error")).toString(),
            {username, password});
        if (error)
            *error = !message.isEmpty() ? message
                     : !fallback.isEmpty() ? fallback
                                           : QStringLiteral("Dati utente non trovati.");
        return std::nullopt;
    }

    const QJsonValue auth = userInfo.value(QStringLiteral("auth"));
    const QString status = userInfo.value(QStringLiteral("status")).toString();
    const QString lowered = status.trimmed().toLower();
    const bool blocked = lowered == QStringLiteral("expired")
        || lowered == QStringLiteral("banned")
        || lowered == QStringLiteral("disabled");
    const bool isAuth = (auth.isDouble() && auth.toDouble() == 1)
        || auth.toString().trimmed() == QStringLiteral("1")
        || (auth.isBool() && auth.toBool());
    if (!isAuth || blocked) {
        if (error) {
            if (lowered == QStringLiteral("expired"))
                *error = QStringLiteral("Account IPTV scaduto.");
            else if (lowered == QStringLiteral("banned")
                     || lowered == QStringLiteral("disabled"))
                *error = QStringLiteral("Account disabilitato dal fornitore.");
            else
                *error = QStringLiteral("Credenziali non valide o accesso non autorizzato.");
        }
        return std::nullopt;
    }

    Account account;
    account.id = accountIdFor(host, username);
    const QString message = sanitizeDetail(
        userInfo.value(QStringLiteral("message")).toString(),
        {username, password});
    account.name = message.isEmpty()
            || message == QStringLiteral("…")
        ? username
        : message;
    account.accountType = QStringLiteral("xtream");
    account.host = host;
    account.username = username;
    account.password = password;
    account.expDate = variantToString(userInfo.value(QStringLiteral("exp_date")));
    account.isTrial = userInfo.value(QStringLiteral("is_trial")).toVariant();
    account.activeCons = userInfo.value(QStringLiteral("active_cons")).toVariant();
    account.maxCons = userInfo.value(QStringLiteral("max_connections")).toVariant();
    account.status = sanitizeDetail(status, {username, password});
    account.createdAt = QDateTime::currentMSecsSinceEpoch();
    return account;
}

void XtreamClient::login(const QString &host, const QString &username, const QString &password)
{
    if (m_busy)
        return;

    const QString cleanHost = normalizeHost(host);
    if (cleanHost.isEmpty()) {
        emit failed(QStringLiteral("Inserisci un URL del server valido."));
        return;
    }

    m_busy = true;
    attempt(cleanHost, username, password, false, QString());
}

void XtreamClient::finishWithError(const QString &message)
{
    m_busy = false;
    emit failed(message);
}

void XtreamClient::attempt(const QString &host, const QString &username,
                           const QString &password, bool isFallback,
                           const QString &primaryError)
{
    QUrl url(host + QStringLiteral("/player_api.php"));
    QUrlQuery query;
    query.addQueryItem(QStringLiteral("username"), username);
    query.addQueryItem(QStringLiteral("password"), password);
    url.setQuery(query);

    QNetworkRequest request(url);
    request.setTransferTimeout(kTimeoutMs);
    request.setRawHeader("Accept", "application/json");
    request.setRawHeader("User-Agent", STREAMIX_USER_AGENT);
    request.setAttribute(QNetworkRequest::RedirectPolicyAttribute,
                         QNetworkRequest::NoLessSafeRedirectPolicy);

    QNetworkReply *reply = m_network.get(request);
    const auto tooLarge = std::make_shared<bool>(false);
    const auto checkSize = [reply, tooLarge]() {
        const QVariant length =
            reply->header(QNetworkRequest::ContentLengthHeader);
        if ((length.isValid() && length.toLongLong() > kMaxLoginBytes)
            || reply->bytesAvailable() > kMaxLoginBytes) {
            *tooLarge = true;
            reply->abort();
        }
    };
    connect(reply, &QNetworkReply::metaDataChanged, reply, checkSize);
    connect(reply, &QNetworkReply::readyRead, reply, checkSize);
    connect(reply, &QNetworkReply::finished, this,
            [this, reply, host, username, password, isFallback, primaryError,
             tooLarge]() {
        reply->deleteLater();
        const QByteArray body = reply->isOpen() ? reply->readAll() : QByteArray();
        const int httpStatus =
            reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();

        AttemptResult result;
        if (*tooLarge || body.size() > kMaxLoginBytes) {
            result.error =
                QStringLiteral("Risposta del server troppo grande.");
        } else if (reply->error() == QNetworkReply::TimeoutError) {
            result.error = QStringLiteral("Timeout richiesta (15s). Il server non risponde.");
        } else if (httpStatus >= 400) {
            const QJsonDocument doc = QJsonDocument::fromJson(body);
            QString title;
            QString detail;
            if (doc.isObject()) {
                const QJsonObject obj = doc.object();
                title = sanitizeDetail(
                    obj.value(QStringLiteral("error")).toString(),
                    {username, password});
                if (title.isEmpty())
                    title = sanitizeDetail(
                        obj.value(QStringLiteral("message")).toString(),
                        {username, password});
                detail = sanitizeDetail(
                    obj.value(QStringLiteral("detail")).toString(),
                    {username, password});
            }
            if (title.isEmpty())
                title = QStringLiteral("Errore HTTP %1").arg(httpStatus);
            result.error = detail.isEmpty() ? title : title + QLatin1Char('\n') + detail;
        } else if (reply->error() != QNetworkReply::NoError) {
            const QString detail =
                sanitizeDetail(reply->errorString(), {username, password});
            result.error = QStringLiteral("Errore di connessione al server IPTV");
            if (!detail.isEmpty())
                result.error += QLatin1Char('\n') + detail;
        } else {
            const QJsonDocument doc = QJsonDocument::fromJson(body);
            if (!doc.isObject()) {
                result.error = QStringLiteral(
                    "Risposta del server non valida. Verifica URL e credenziali.");
            } else {
                result.ok = true;
                result.data = doc.object();
            }
        }

        if (result.ok) {
            QString parseError;
            const auto account = parseLoginResponse(result.data, host, username,
                                                    password, &parseError);
            if (account) {
                m_busy = false;
                emit succeeded(*account);
                return;
            }
            if (isFallback) {
                finishWithError(primaryError);
            } else {
                finishWithError(parseError);
            }
            return;
        }

        if (!isFallback && !*tooLarge) {
            QString altHost;
            if (host.startsWith(QStringLiteral("http://")))
                altHost = QStringLiteral("https://") + host.mid(7);

            if (!altHost.isEmpty()) {
                attempt(altHost, username, password, true, result.error);
                return;
            }
            finishWithError(result.error);
        } else {
            finishWithError(primaryError);
        }
    });
}
