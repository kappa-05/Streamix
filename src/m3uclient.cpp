#include "m3uclient.h"
#include "appversion.h"

#include "xtreamclient.h"

#include <QCoreApplication>
#include <QCryptographicHash>
#include <QDateTime>
#include <QHash>
#include <QJsonDocument>
#include <QJsonObject>
#include <QNetworkReply>
#include <QNetworkRequest>
#include <QPointer>
#include <QRegularExpression>
#include <QUrl>
#include <QUrlQuery>

#include <memory>
#include <thread>
#include <utility>

namespace {

constexpr qint64 kMaxPlaylistBytes = 128LL * 1024 * 1024;

QString attributeValue(const QString &line, const QString &attribute)
{
    static const QHash<QString, QRegularExpression> patterns = [] {
        QHash<QString, QRegularExpression> map;
        for (const QString &name : {QStringLiteral("tvg-id"), QStringLiteral("tvg-name"),
                                    QStringLiteral("tvg-logo"),
                                    QStringLiteral("group-title")}) {
            map.insert(name,
                       QRegularExpression(
                           QStringLiteral("(?<![\\w-])") + name
                               + QStringLiteral(
                                     "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s,]+))"),
                           QRegularExpression::CaseInsensitiveOption));
        }
        return map;
    }();
    const QRegularExpressionMatch match = patterns.value(attribute).match(line);
    if (!match.hasMatch())
        return {};
    for (int group = 1; group <= 3; ++group) {
        if (!match.captured(group).isNull())
            return match.captured(group).trimmed();
    }
    return {};
}

QString extInfTitle(const QString &line)
{
    QChar quote;
    for (int i = 0; i < line.size(); ++i) {
        const QChar c = line.at(i);
        if (!quote.isNull()) {
            if (c == quote)
                quote = QChar();
            continue;
        }
        if (c == QLatin1Char('"') || c == QLatin1Char('\'')) {
            int j = i - 1;
            while (j >= 0 && line.at(j).isSpace())
                --j;
            if (j >= 0 && line.at(j) == QLatin1Char('='))
                quote = c;
        } else if (c == QLatin1Char(',')) {
            return line.mid(i + 1).trimmed();
        }
    }
    return {};
}

QString slugify(const QString &text)
{
    static const QRegularExpression unwanted(QStringLiteral("[^a-z0-9_\\s-]"));
    static const QRegularExpression spaces(QStringLiteral("\\s+"));
    QString slug = text.toLower();
    slug.remove(unwanted);
    slug = slug.trimmed();
    slug.replace(spaces, QStringLiteral("_"));
    return slug.isEmpty() ? QStringLiteral("cat_gen") : slug;
}

QString urlPathOnly(const QString &url)
{
    QString path = url;
    const int query = path.indexOf(QLatin1Char('?'));
    if (query >= 0)
        path.truncate(query);
    const int fragment = path.indexOf(QLatin1Char('#'));
    if (fragment >= 0)
        path.truncate(fragment);
    return path;
}

QString extractExtension(const QString &url)
{
    const QString path = QUrl(urlPathOnly(url)).path();
    const QString effective = path.isEmpty() ? urlPathOnly(url) : path;
    const int dot = effective.lastIndexOf(QLatin1Char('.'));
    const int slash = effective.lastIndexOf(QLatin1Char('/'));
    if (dot > slash && dot + 1 < effective.size()) {
        QString extension;
        for (int i = dot + 1; i < effective.size(); ++i) {
            if (!effective.at(i).isLetterOrNumber())
                break;
            extension.append(effective.at(i).toLower());
        }
        return extension;
    }
    return {};
}

QString safeImageUrl(const QString &url)
{
    QString clean = url.trimmed();
    if (clean.startsWith(QStringLiteral("//")))
        clean = QStringLiteral("http:") + clean;
    const QUrl parsed(clean);
    const QString scheme = parsed.scheme().toLower();
    if ((scheme != QStringLiteral("http") && scheme != QStringLiteral("https"))
        || parsed.host().isEmpty())
        return {};
    return clean;
}

QString normalizeStreamUrl(const QString &url)
{
    QString clean = url.trimmed();
    if (clean.startsWith(QStringLiteral("//")))
        return QStringLiteral("http:") + clean;
    static const QRegularExpression scheme(
        QStringLiteral("^[a-z][a-z0-9+.-]*://"),
        QRegularExpression::CaseInsensitiveOption);
    if (scheme.match(clean).hasMatch() || clean.startsWith(QLatin1Char('/'))
        || clean.startsWith(QLatin1Char('.')))
        return clean;
    const QString firstSegment = clean.section(QLatin1Char('/'), 0, 0);
    if (firstSegment.contains(QLatin1Char('.'))
        || firstSegment.contains(QLatin1Char(':'))
        || firstSegment.compare(QStringLiteral("localhost"),
                                Qt::CaseInsensitive) == 0)
        return QStringLiteral("http://") + clean;
    return clean;
}

QString decodeWindows1252(const QByteArray &body)
{
    static const ushort high[32] = {
        0x20AC, 0xFFFD, 0x201A, 0x0192, 0x201E, 0x2026, 0x2020, 0x2021,
        0x02C6, 0x2030, 0x0160, 0x2039, 0x0152, 0xFFFD, 0x017D, 0xFFFD,
        0xFFFD, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014,
        0x02DC, 0x2122, 0x0161, 0x203A, 0x0153, 0xFFFD, 0x017E, 0x0178};
    QString text;
    text.reserve(body.size());
    for (const char byte : body) {
        const auto code = static_cast<unsigned char>(byte);
        if (code >= 0x80 && code < 0xA0)
            text.append(QChar(high[code - 0x80]));
        else
            text.append(QChar(code));
    }
    return text;
}

QString decodePlaylistText(const QByteArray &body)
{
    if (body.size() >= 2
        && static_cast<unsigned char>(body.at(0)) == 0xFF
        && static_cast<unsigned char>(body.at(1)) == 0xFE) {
        return QString::fromUtf16(
            reinterpret_cast<const char16_t *>(body.constData() + 2),
            (body.size() - 2) / 2);
    }
    if (body.size() >= 2
        && static_cast<unsigned char>(body.at(0)) == 0xFE
        && static_cast<unsigned char>(body.at(1)) == 0xFF) {
        QByteArray swapped;
        swapped.reserve(body.size() - 2);
        for (int i = 2; i + 1 < body.size(); i += 2) {
            swapped.append(body.at(i + 1));
            swapped.append(body.at(i));
        }
        return QString::fromUtf16(
            reinterpret_cast<const char16_t *>(swapped.constData()),
            swapped.size() / 2);
    }
    if (body.size() >= 4) {
        int nulOdd = 0;
        int nulEven = 0;
        const int sample = qMin(body.size(), 512);
        for (int i = 0; i < sample; ++i) {
            if (body.at(i) != '\0')
                continue;
            if (i % 2)
                ++nulOdd;
            else
                ++nulEven;
        }
        if (nulOdd > sample / 8 && nulEven == 0) {
            return QString::fromUtf16(
                reinterpret_cast<const char16_t *>(body.constData()),
                body.size() / 2);
        }
        if (nulEven > sample / 8 && nulOdd == 0) {
            QByteArray swapped;
            swapped.reserve(body.size());
            for (int i = 0; i + 1 < body.size(); i += 2) {
                swapped.append(body.at(i + 1));
                swapped.append(body.at(i));
            }
            return QString::fromUtf16(
                reinterpret_cast<const char16_t *>(swapped.constData()),
                swapped.size() / 2);
        }
    }
    QString text = QString::fromUtf8(body);
    if (text.contains(QChar::ReplacementCharacter)) {
        const QString legacy = decodeWindows1252(body);
        if (!legacy.contains(QChar::ReplacementCharacter)
            || text.count(QChar::ReplacementCharacter)
                   > legacy.count(QChar::ReplacementCharacter))
            text = legacy;
    }
    if (!text.isEmpty() && text.at(0) == QChar(0xFEFF))
        text.remove(0, 1);
    return text;
}

QStringList playlistSecrets(const QString &cleanUrl)
{
    QStringList secrets;
    const QUrl url(cleanUrl);
    if (!url.userName().isEmpty())
        secrets.append(url.userName());
    if (!url.password().isEmpty())
        secrets.append(url.password());
    const QUrlQuery query(url);
    for (const auto &item : query.queryItems(QUrl::FullyDecoded)) {
        const QString key = item.first.toLower();
        if (key.contains(QStringLiteral("user"))
            || key.contains(QStringLiteral("pass"))
            || key.contains(QStringLiteral("token"))
            || key.contains(QStringLiteral("auth"))
            || key == QStringLiteral("key"))
            secrets.append(item.second);
    }
    return secrets;
}

bool hasInvalidPort(const QString &clean)
{
    const int schemeEnd = clean.indexOf(QStringLiteral("://"));
    if (schemeEnd < 0)
        return false;
    const QString authority = clean.mid(schemeEnd + 3)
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
    if (portText.isEmpty())
        return hostPort.endsWith(QLatin1Char(':'));
    bool ok = false;
    const int port = portText.toInt(&ok);
    return !ok || port < 1 || port > 65535;
}

}

M3uClient::M3uClient(QObject *parent)
    : QObject(parent)
{
}

bool M3uClient::isValidPlaylistText(const QString &content)
{
    QString clean = content;
    if (!clean.isEmpty() && clean.at(0) == QChar(0xFEFF))
        clean.remove(0, 1);
    clean = clean.trimmed();
    if (!clean.startsWith(QStringLiteral("#EXTM3U"), Qt::CaseInsensitive))
        return false;
    if (clean.size() == 7)
        return true;
    const QChar next = clean.at(7);
    return next.isSpace() || next == QLatin1Char('\r')
        || next == QLatin1Char('\n');
}

int M3uClient::detectMediaType(const QString &group, const QString &url,
                               const QString &name)
{
    const QString g = group.toLower();
    const QString u = urlPathOnly(url).toLower();
    const QString n = name.toLower();

    static const QRegularExpression seriesPattern(
        QStringLiteral(
            "(?:\\bs\\d{1,2}\\s*[ex]\\s*\\d{1,3}\\b|\\b\\d{1,2}x\\d{2,3}\\b"
            "|\\bstagione\\s*\\d+|\\bseason\\s*\\d+"
            "|\\bepisod(?:io|i|e)?\\s*\\d+|\\bepisode\\s*\\d+"
            "|\\bep\\s*\\d+)"),
        QRegularExpression::CaseInsensitiveOption);
    static const QRegularExpression seriesKeywords(
        QStringLiteral("(serie|series|serial|tv-show|stagione|season|fiction|sitcom"
                       "|anime|dramacool)"),
        QRegularExpression::CaseInsensitiveOption);

    if (seriesPattern.match(n).hasMatch() || seriesPattern.match(g).hasMatch()
        || seriesKeywords.match(g).hasMatch()
        || u.contains(QStringLiteral("/series/"))
        || u.contains(QStringLiteral("/serie/"))
        || url.toLower().contains(QStringLiteral("series_id"))) {
        return 2;
    }

    static const QStringList movieExtensions = {
        QStringLiteral("mp4"), QStringLiteral("mkv"), QStringLiteral("avi"),
        QStringLiteral("mov"), QStringLiteral("webm"), QStringLiteral("m4v"),
        QStringLiteral("mpg"), QStringLiteral("mpeg"), QStringLiteral("wmv"),
        QStringLiteral("flv")};
    if (g.contains(QStringLiteral("movie")) || g.contains(QStringLiteral("film"))
        || g.contains(QStringLiteral("vod")) || g.contains(QStringLiteral("cinema"))
        || u.contains(QStringLiteral("/movie/"))
        || movieExtensions.contains(extractExtension(url))) {
        return 1;
    }

    return 0;
}

ParsedM3u M3uClient::parse(const QString &content)
{
    ParsedM3u parsed;
    QHash<QString, QString> categoryIdByName[3];
    QHash<QString, QString> categoryNameById[3];

    struct Meta {
        QString name;
        QString tvgId;
        QString tvgName;
        QString logo;
        QString group;
    };
    std::optional<Meta> meta;
    QString pendingGroup;
    int streamIndex = 1;

    QString normalized = content;
    if (!normalized.isEmpty() && normalized.at(0) == QChar(0xFEFF))
        normalized.remove(0, 1);
    normalized.replace(QStringLiteral("\r\n"), QStringLiteral("\n"));
    normalized.replace(QLatin1Char('\r'), QLatin1Char('\n'));
    const QStringList lines = normalized.split(QLatin1Char('\n'));
    for (const QString &rawLine : lines) {
        QString line = rawLine.trimmed();
        if (!line.isEmpty() && line.at(0) == QChar(0xFEFF))
            line.remove(0, 1);
        line = line.trimmed();
        if (line.isEmpty())
            continue;

        const bool isExtInf = line.startsWith(QStringLiteral("#EXTINF"),
                                             Qt::CaseInsensitive)
            && (line.size() == 7 || line.at(7) == QLatin1Char(':')
                || line.at(7).isSpace() || line.at(7) == QLatin1Char(','));
        if (isExtInf) {
            Meta next;
            next.name = extInfTitle(line);
            next.tvgId = attributeValue(line, QStringLiteral("tvg-id"));
            next.tvgName = attributeValue(line, QStringLiteral("tvg-name"));
            next.logo = safeImageUrl(
                attributeValue(line, QStringLiteral("tvg-logo")));
            next.group = attributeValue(line, QStringLiteral("group-title"));
            if (next.group.isEmpty())
                next.group = pendingGroup;
            pendingGroup.clear();
            meta = next;
            continue;
        }
        if (line.startsWith(QStringLiteral("#EXTGRP:"), Qt::CaseInsensitive)
            || line.startsWith(QStringLiteral("#EXTGRP "),
                               Qt::CaseInsensitive)) {
            const QString group = line.mid(8).trimmed();
            if (!group.isEmpty()) {
                if (meta && meta->group.isEmpty())
                    meta->group = group;
                else if (!meta)
                    pendingGroup = group;
            }
            continue;
        }
        if (line.startsWith(QLatin1Char('#')) || !meta)
            continue;

        const QString streamUrl = normalizeStreamUrl(line);
        const QString categoryName =
            meta->group.isEmpty() ? QStringLiteral("Generale") : meta->group;
        QString name = meta->name;
        if (name.isEmpty())
            name = meta->tvgName;
        if (name.isEmpty())
            name = QStringLiteral("Canale %1").arg(streamIndex);
        const int type = detectMediaType(meta->group, streamUrl, name);

        QString categoryId = categoryIdByName[type].value(categoryName);
        if (categoryId.isEmpty()) {
            const QString base = slugify(categoryName);
            categoryId = base;
            for (int suffix = 2;
                 categoryNameById[type].contains(categoryId)
                 && categoryNameById[type].value(categoryId) != categoryName;
                 ++suffix) {
                categoryId = base + QLatin1Char('_') + QString::number(suffix);
            }
            categoryIdByName[type].insert(categoryName, categoryId);
            categoryNameById[type].insert(categoryId, categoryName);
            parsed.categories[type].append({categoryId, categoryName});
        }

        CatalogItem item;
        item.name = name;
        item.iconUrl = meta->logo;
        item.categoryId = categoryId;
        item.streamUrl = streamUrl;
        if (type == 1) {
            item.id = QStringLiteral("m3u_%1").arg(streamIndex);
            item.containerExtension = extractExtension(streamUrl);
            if (item.containerExtension.isEmpty())
                item.containerExtension = QStringLiteral("mp4");
            item.badgeText = item.containerExtension.toUpper();
        } else if (type == 2) {
            item.id = QStringLiteral("m3u_s_%1").arg(streamIndex);
            item.badgeText = QStringLiteral("SERIE");
            item.subtitle = categoryName;
        } else {
            item.id = QStringLiteral("m3u_%1").arg(streamIndex);
            item.epgChannelId = meta->tvgId.isEmpty() ? meta->tvgName : meta->tvgId;
        }
        parsed.items[type].append(item);

        ++streamIndex;
        meta.reset();
    }
    return parsed;
}

QString M3uClient::normalizeUrl(const QString &url)
{
    QString clean = url.trimmed();
    if (clean.isEmpty())
        return {};

    static const QRegularExpression scheme(
        QStringLiteral("^[a-z][a-z0-9+.-]*://"),
        QRegularExpression::CaseInsensitiveOption);
    if (clean.startsWith(QStringLiteral("//"))) {
        clean = QStringLiteral("http:") + clean;
    } else if (!scheme.match(clean).hasMatch()) {
        clean = QStringLiteral("http://") + clean;
    } else if (!clean.startsWith(QStringLiteral("http://"), Qt::CaseInsensitive)
               && !clean.startsWith(QStringLiteral("https://"), Qt::CaseInsensitive)) {
        return {};
    }

    const QUrl parsed(clean);
    if (!parsed.isValid() || parsed.host().isEmpty() || hasInvalidPort(clean))
        return {};
    return clean;
}

Account M3uClient::makeAccount(const QString &cleanUrl, const QString &name)
{
    QString playlistName = name.trimmed();
    const QUrl url(cleanUrl);
    if (playlistName.isEmpty()) {
        const QString filename = url.path().section(QLatin1Char('/'), -1);
        playlistName = filename.size() > 2 ? filename : url.host();
        if (playlistName.isEmpty())
            playlistName = QStringLiteral("Playlist M3U");
    }

    Account account;
    account.id = QStringLiteral("m3u_")
        + QString::fromLatin1(
              QCryptographicHash::hash(cleanUrl.toUtf8(), QCryptographicHash::Sha256)
                  .toHex());
    account.name = playlistName;
    account.accountType = QStringLiteral("m3u");
    account.host = url.host();
    account.username = playlistName;
    account.m3uUrl = cleanUrl;
    account.createdAt = QDateTime::currentMSecsSinceEpoch();
    return account;
}

void M3uClient::cancel()
{
    ++m_generation;
    m_busy = false;
}

void M3uClient::finishWithError(const QString &message)
{
    m_busy = false;
    emit failed(message);
}

void M3uClient::load(const QString &url, const QString &name)
{
    const quint64 generation = ++m_generation;

    const QString cleanUrl = normalizeUrl(url);
    if (cleanUrl.isEmpty()) {
        finishWithError(QStringLiteral("Inserisci un URL M3U valido."));
        return;
    }

    m_busy = true;

    QNetworkRequest request{QUrl(cleanUrl)};
    request.setTransferTimeout(m_timeoutMs);
    request.setRawHeader("Accept", "*/*");
    request.setRawHeader("User-Agent", STREAMIX_USER_AGENT);
    request.setAttribute(QNetworkRequest::RedirectPolicyAttribute,
                         QNetworkRequest::NoLessSafeRedirectPolicy);

    QNetworkReply *reply = m_network.get(request);
    const auto tooLarge = std::make_shared<bool>(false);
    const auto checkSize = [reply, tooLarge]() {
        const QVariant length =
            reply->header(QNetworkRequest::ContentLengthHeader);
        if ((length.isValid() && length.toLongLong() > kMaxPlaylistBytes)
            || reply->bytesAvailable() > kMaxPlaylistBytes) {
            *tooLarge = true;
            reply->abort();
        }
    };
    connect(reply, &QNetworkReply::metaDataChanged, reply, checkSize);
    connect(reply, &QNetworkReply::readyRead, reply, checkSize);
    connect(reply, &QNetworkReply::finished, this,
            [this, reply, generation, cleanUrl, name, tooLarge]() {
                reply->deleteLater();
                if (generation != m_generation)
                    return;
                const QByteArray body = reply->isOpen() ? reply->readAll() : QByteArray();
                const int httpStatus =
                    reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();

                if (*tooLarge || body.size() > kMaxPlaylistBytes) {
                    finishWithError(
                        QStringLiteral("Playlist M3U troppo grande."));
                    return;
                }
                if (reply->error() == QNetworkReply::TimeoutError) {
                    finishWithError(QStringLiteral(
                        "Timeout richiesta (60s). Il server non risponde."));
                    return;
                }
                if (httpStatus >= 400) {
                    const QJsonDocument doc = QJsonDocument::fromJson(body);
                    QString title;
                    QString detail;
                    if (doc.isObject()) {
                        const QJsonObject obj = doc.object();
                        const QStringList secrets = playlistSecrets(cleanUrl);
                        title = XtreamClient::sanitizeDetail(
                            obj.value(QStringLiteral("error")).toString(),
                            secrets);
                        if (title.isEmpty())
                            title = XtreamClient::sanitizeDetail(
                                obj.value(QStringLiteral("message")).toString(),
                                secrets);
                        detail = XtreamClient::sanitizeDetail(
                            obj.value(QStringLiteral("detail")).toString(),
                            secrets);
                    }
                    if (title.isEmpty())
                        title = QStringLiteral("Errore caricamento M3U: HTTP %1")
                                    .arg(httpStatus);
                    finishWithError(detail.isEmpty()
                                        ? title
                                        : title + QLatin1Char('\n') + detail);
                    return;
                }
                if (reply->error() != QNetworkReply::NoError) {
                    QString detail = reply->errorString();
                    detail.remove(cleanUrl);
                    detail = XtreamClient::sanitizeDetail(
                        detail, playlistSecrets(cleanUrl));
                    QString error =
                        QStringLiteral("Impossibile scaricare la playlist M3U.");
                    if (!detail.isEmpty())
                        error += QLatin1Char('\n') + detail;
                    finishWithError(error);
                    return;
                }

                const QString text = decodePlaylistText(body);
                if (!isValidPlaylistText(text)) {
                    finishWithError(QStringLiteral(
                        "Il link fornito non contiene una playlist M3U valida "
                        "(#EXTM3U mancante)."));
                    return;
                }

                const Account account = makeAccount(cleanUrl, name);
                QPointer<M3uClient> self(this);
                std::thread([self, generation, account, text]() {
                    ParsedM3u parsed = M3uClient::parse(text);
                    QMetaObject::invokeMethod(
                        QCoreApplication::instance(),
                        [self, generation, account,
                         parsed = std::move(parsed)]() mutable {
                            if (!self || generation != self->m_generation)
                                return;
                            if (parsed.totalItems() == 0) {
                                self->finishWithError(QStringLiteral(
                                    "La playlist M3U non contiene voci."));
                                return;
                            }
                            self->m_busy = false;
                            emit self->succeeded(account, parsed);
                        },
                        Qt::QueuedConnection);
                }).detach();
            });
}
