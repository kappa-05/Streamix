#include "xtreamclient.h"
#include "appversion.h"

#include <QDateTime>
#include <QJsonDocument>
#include <QNetworkReply>
#include <QNetworkRequest>
#include <QRegularExpression>
#include <QUrl>
#include <QUrlQuery>

namespace {

constexpr int kTimeoutMs = 15000; // Come fetchJSON della web app.

// exp_date arriva come stringa o numero (timestamp): la web app lo
// salva come stringa.
QString variantToString(const QJsonValue &value)
{
    if (value.isString())
        return value.toString();
    if (value.isDouble()) {
        const double number = value.toDouble();
        if (number == static_cast<double>(static_cast<qint64>(number)))
            return QString::number(static_cast<qint64>(number));
        return QString::number(number);
    }
    return {};
}

} // namespace

XtreamClient::XtreamClient(QObject *parent)
    : QObject(parent)
{
}

QString XtreamClient::normalizeHost(const QString &host)
{
    QString clean = host.trimmed();
    if (clean.isEmpty())
        return {};

    if (!clean.startsWith(QStringLiteral("http://"), Qt::CaseInsensitive)
        && !clean.startsWith(QStringLiteral("https://"), Qt::CaseInsensitive)) {
        clean = QStringLiteral("http://") + clean;
    }

    const QUrl url(clean);
    if (!url.isValid() || url.host().isEmpty()) {
        // Come il catch della web app: almeno via gli slash finali.
        while (clean.endsWith(QLatin1Char('/')))
            clean.chop(1);
        return clean;
    }

    QString path = url.path();
    static const QRegularExpression suffix(
        QStringLiteral("/(player_api\\.php|get\\.php|xmltv\\.php|c|portal|stalker|client_area)$"),
        QRegularExpression::CaseInsensitiveOption);
    path.remove(suffix);
    while (path.endsWith(QLatin1Char('/')))
        path.chop(1);

    QString hostPart = url.host();
    if (hostPart.contains(QLatin1Char(':')))
        hostPart = QLatin1Char('[') + hostPart + QLatin1Char(']'); // IPv6
    if (url.port() != -1)
        hostPart += QLatin1Char(':') + QString::number(url.port());

    return url.scheme().toLower() + QStringLiteral("://") + hostPart + path;
}

QString XtreamClient::sanitizeDetail(const QString &detail)
{
    QString clean = detail.trimmed();
    if (clean.isEmpty())
        return {};
    // Mai mostrare credenziali: maschera user:password negli URL.
    static const QRegularExpression credentials(
        QStringLiteral("://[^/\\s:@]+:[^/\\s@]+@"));
    clean.replace(credentials, QStringLiteral("://…@"));
    if (clean.size() > 300)
        clean = clean.left(300).trimmed() + QStringLiteral("…");
    return clean;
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
        const QString message = data.value(QStringLiteral("message")).toString();
        if (error)
            *error = message.isEmpty() ? QStringLiteral("Dati utente non trovati.") : message;
        return std::nullopt;
    }

    const QJsonValue auth = userInfo.value(QStringLiteral("auth"));
    const QString status = userInfo.value(QStringLiteral("status")).toString();
    const bool isAuth = (auth.isDouble() && auth.toDouble() == 1)
        || auth.toString() == QStringLiteral("1")
        || auth.toBool()
        || status.compare(QStringLiteral("active"), Qt::CaseInsensitive) == 0;
    if (!isAuth) {
        if (error) {
            const QString lowered = status.toLower();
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
    account.id = username + QLatin1Char('@') + QUrl(host).host();
    const QString message = userInfo.value(QStringLiteral("message")).toString();
    account.name = message.isEmpty() ? username : message;
    account.accountType = QStringLiteral("xtream");
    account.host = host;
    account.username = username;
    account.password = password;
    account.expDate = variantToString(userInfo.value(QStringLiteral("exp_date")));
    account.isTrial = userInfo.value(QStringLiteral("is_trial")).toVariant();
    account.activeCons = userInfo.value(QStringLiteral("active_cons")).toVariant();
    account.maxCons = userInfo.value(QStringLiteral("max_connections")).toVariant();
    account.status = status;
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
    connect(reply, &QNetworkReply::finished, this,
            [this, reply, host, username, password, isFallback, primaryError]() {
        reply->deleteLater();
        const QByteArray body = reply->isOpen() ? reply->readAll() : QByteArray();
        const int httpStatus =
            reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();

        AttemptResult result;
        if (reply->error() == QNetworkReply::TimeoutError) {
            result.error = QStringLiteral("Timeout richiesta (15s). Il server non risponde.");
        } else if (httpStatus >= 400) {
            // Come fetchJSON: titolo/dettaglio dal corpo se c'è, altrimenti
            // "Errore HTTP {status}".
            const QJsonDocument doc = QJsonDocument::fromJson(body);
            QString title;
            QString detail;
            if (doc.isObject()) {
                const QJsonObject obj = doc.object();
                title = obj.value(QStringLiteral("error")).toString().trimmed();
                if (title.isEmpty())
                    title = obj.value(QStringLiteral("message")).toString().trimmed();
                detail = sanitizeDetail(obj.value(QStringLiteral("detail")).toString());
            }
            if (title.isEmpty())
                title = QStringLiteral("Errore HTTP %1").arg(httpStatus);
            result.error = detail.isEmpty() ? title : title + QLatin1Char('\n') + detail;
        } else if (reply->error() != QNetworkReply::NoError) {
            // Errore di rete (host irraggiungibile, TLS, ecc.): titolo
            // generico come il fallback della modale web, dettaglio
            // tecnico sanificato sotto. Mai l'URL con le credenziali.
            const QString detail = sanitizeDetail(reply->errorString());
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
                // Come la web app: se anche il fallback fallisce, si
                // mostra l'errore del primo tentativo.
                finishWithError(primaryError);
            } else {
                // Risposta ricevuta ma account non valido: niente
                // fallback, l'errore è quello vero (come la web app).
                finishWithError(parseError);
            }
            return;
        }

        if (!isFallback) {
            // Fallback automatico http<->https, come la web app.
            QString altHost;
            if (host.startsWith(QStringLiteral("http://")))
                altHost = QStringLiteral("https://") + host.mid(7);
            else if (host.startsWith(QStringLiteral("https://")))
                altHost = QStringLiteral("http://") + host.mid(8);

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
