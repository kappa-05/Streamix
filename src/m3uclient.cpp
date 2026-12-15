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

#include <thread>
#include <utility>

namespace {

// Attributo #EXTINF tra virgolette singole o doppie, come le regex
// della web app (tvg-id, tvg-name, tvg-logo, group-title).
QString attributeValue(const QString &line, const QString &attribute)
{
    static const QHash<QString, QRegularExpression> patterns = [] {
        QHash<QString, QRegularExpression> map;
        for (const QString &name : {QStringLiteral("tvg-id"), QStringLiteral("tvg-name"),
                                    QStringLiteral("tvg-logo"),
                                    QStringLiteral("group-title")}) {
            map.insert(name,
                       QRegularExpression(name + QStringLiteral("\\s*=\\s*[\"'](.*?)[\"']"),
                                          QRegularExpression::CaseInsensitiveOption));
        }
        return map;
    }();
    const QRegularExpressionMatch match = patterns.value(attribute).match(line);
    return match.hasMatch() ? match.captured(1).trimmed() : QString();
}

// Nome del contenuto: testo dopo la prima virgola fuori dalle
// virgolette degli attributi (la web usa l'ultima virgola e tronca i
// nomi che ne contengono).
QString extInfTitle(const QString &line)
{
    bool inSingle = false;
    bool inDouble = false;
    for (int i = 0; i < line.size(); ++i) {
        const QChar c = line.at(i);
        if (c == QLatin1Char('\'') && !inDouble)
            inSingle = !inSingle;
        else if (c == QLatin1Char('"') && !inSingle)
            inDouble = !inDouble;
        else if (c == QLatin1Char(',') && !inSingle && !inDouble)
            return line.mid(i + 1).trimmed();
    }
    return {};
}

// Id categoria dal nome, come slugify della web app: minuscolo, via i
// caratteri non [a-z0-9_], spazi in underscore. Categorie con nomi
// diversi ma stesso slug si fondono, come sul web.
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

// Estensione contenitore per il badge film, come extractExtension web.
QString extractExtension(const QString &url)
{
    const QString path = QUrl(url).path();
    const int dot = path.lastIndexOf(QLatin1Char('.'));
    const int slash = path.lastIndexOf(QLatin1Char('/'));
    if (dot > slash && dot + 1 < path.size())
        return path.mid(dot + 1);
    return QStringLiteral("mp4");
}

// Testo playlist: UTF-8, con ripiego Latin-1 se compaiono caratteri di
// sostituzione (playlist vecchie con accenti non UTF-8).
QString decodePlaylistText(const QByteArray &body)
{
    QString text = QString::fromUtf8(body);
    if (text.contains(QChar::ReplacementCharacter)) {
        const QString latin = QString::fromLatin1(body);
        if (!latin.contains(QChar::ReplacementCharacter))
            text = latin;
    }
    return text;
}

} // namespace

M3uClient::M3uClient(QObject *parent)
    : QObject(parent)
{
}

bool M3uClient::isValidPlaylistText(const QString &content)
{
    return content.contains(QStringLiteral("#EXTM3U"))
        || content.contains(QStringLiteral("#EXTINF"));
}

int M3uClient::detectMediaType(const QString &group, const QString &url,
                               const QString &name)
{
    const QString g = group.toLower();
    const QString u = url.toLower();
    const QString n = name.toLower();

    // Stesse regex di detectMediaType della web app, stessi errori di
    // classificazione inclusi: i cataloghi non devono cambiare sotto
    // l'utente passando dal web alla nativa.
    static const QRegularExpression seriesPattern(
        QStringLiteral("(?:s\\d{1,2}\\s*[ex]\\s*\\d{1,2}|\\b\\d{1,2}x\\d{1,2}\\b"
                       "|\\bstagione\\s*\\d+|\\bseason\\s*\\d+|\\bepisod[io]\\s*\\d+"
                       "|\\bep\\s*\\d+)"),
        QRegularExpression::CaseInsensitiveOption);
    static const QRegularExpression seriesKeywords(
        QStringLiteral("(serie|series|serial|tv-show|stagione|season|fiction|sitcom"
                       "|anime|dramacool)"),
        QRegularExpression::CaseInsensitiveOption);

    if (seriesPattern.match(n).hasMatch() || seriesPattern.match(g).hasMatch()
        || seriesKeywords.match(g).hasMatch()
        || u.contains(QStringLiteral("/series/"))
        || u.contains(QStringLiteral("series_id"))) {
        return 2;
    }

    if (g.contains(QStringLiteral("movie")) || g.contains(QStringLiteral("film"))
        || g.contains(QStringLiteral("vod")) || g.contains(QStringLiteral("cinema"))
        || u.contains(QStringLiteral("/movie/"))
        || u.endsWith(QStringLiteral(".mp4")) || u.endsWith(QStringLiteral(".mkv"))
        || u.endsWith(QStringLiteral(".avi"))) {
        return 1;
    }

    return 0;
}

ParsedM3u M3uClient::parse(const QString &content)
{
    ParsedM3u parsed;
    QHash<QString, int> categoryIndex[3];

    struct Meta {
        QString name;
        QString tvgId;
        QString tvgName;
        QString logo;
        QString group;
    };
    std::optional<Meta> meta;
    int streamIndex = 1;

    const QStringList lines = content.split(QLatin1Char('\n'));
    for (const QString &rawLine : lines) {
        const QString line = rawLine.trimmed();
        if (line.isEmpty())
            continue;

        if (line.startsWith(QStringLiteral("#EXTINF:"))) {
            Meta next;
            next.name = extInfTitle(line);
            next.tvgId = attributeValue(line, QStringLiteral("tvg-id"));
            next.tvgName = attributeValue(line, QStringLiteral("tvg-name"));
            next.logo = attributeValue(line, QStringLiteral("tvg-logo"));
            next.group = attributeValue(line, QStringLiteral("group-title"));
            meta = next;
            continue;
        }
        if (line.startsWith(QLatin1Char('#')) || !meta)
            continue; // Commenti e URL orfani: ignorati, come la web app.

        const QString streamUrl = line;
        const QString categoryName =
            meta->group.isEmpty() ? QStringLiteral("Generale") : meta->group;
        const QString categoryId = slugify(categoryName);
        QString name = meta->name;
        if (name.isEmpty())
            name = meta->tvgName;
        if (name.isEmpty())
            name = QStringLiteral("Canale %1").arg(streamIndex);
        const int type = detectMediaType(meta->group, streamUrl, name);

        if (!categoryIndex[type].contains(categoryId)) {
            categoryIndex[type].insert(categoryId, parsed.categories[type].size());
            parsed.categories[type].append({categoryId, categoryName});
        }

        CatalogItem item;
        item.name = name;
        item.iconUrl = meta->logo;
        item.categoryId = categoryId;
        item.streamUrl = streamUrl;
        if (type == 1) {
            item.id = QStringLiteral("m3u_%1").arg(streamIndex);
            item.containerExtension = extractExtension(streamUrl).toLower();
            item.badgeText = item.containerExtension.toUpper();
        } else if (type == 2) {
            item.id = QStringLiteral("m3u_s_%1").arg(streamIndex);
            item.badgeText = QStringLiteral("SERIE");
            item.subtitle = categoryName; // genre = categoria, come la web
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
    if (!scheme.match(clean).hasMatch()) {
        clean = QStringLiteral("http://") + clean;
    } else if (!clean.startsWith(QStringLiteral("http://"), Qt::CaseInsensitive)
               && !clean.startsWith(QStringLiteral("https://"), Qt::CaseInsensitive)) {
        return {};
    }

    const QUrl parsed(clean);
    if (!parsed.isValid() || parsed.host().isEmpty())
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
    // Id dall'hash dell'URL: l'URL può contenere credenziali e l'id
    // finisce in chiaro nel file degli account.
    account.id = QStringLiteral("m3u_")
        + QString::fromLatin1(
              QCryptographicHash::hash(cleanUrl.toUtf8(), QCryptographicHash::Sha256)
                  .toHex());
    account.name = playlistName;
    account.accountType = QStringLiteral("m3u");
    account.host = url.host(); // Solo l'host, mai l'URL completo.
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
        // Come loadM3U della web app.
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
    connect(reply, &QNetworkReply::finished, this,
            [this, reply, generation, cleanUrl, name]() {
                reply->deleteLater();
                if (generation != m_generation)
                    return; // Sostituito o annullato: ignora.
                const QByteArray body = reply->isOpen() ? reply->readAll() : QByteArray();
                const int httpStatus =
                    reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();

                if (reply->error() == QNetworkReply::TimeoutError) {
                    finishWithError(QStringLiteral(
                        "Timeout richiesta (60s). Il server non risponde."));
                    return;
                }
                if (httpStatus >= 400) {
                    // Come loadM3U web: titolo/dettaglio JSON se c'è,
                    // altrimenti "Errore caricamento M3U: HTTP {status}".
                    const QJsonDocument doc = QJsonDocument::fromJson(body);
                    QString title;
                    QString detail;
                    if (doc.isObject()) {
                        const QJsonObject obj = doc.object();
                        title = obj.value(QStringLiteral("error")).toString().trimmed();
                        if (title.isEmpty())
                            title = obj.value(QStringLiteral("message"))
                                        .toString()
                                        .trimmed();
                        detail = XtreamClient::sanitizeDetail(
                            obj.value(QStringLiteral("detail")).toString());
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
                    detail.remove(cleanUrl); // Mai l'URL con le credenziali.
                    detail = XtreamClient::sanitizeDetail(detail);
                    QString error =
                        QStringLiteral("Impossibile scaricare la playlist M3U.");
                    if (!detail.isEmpty())
                        error += QLatin1Char('\n') + detail;
                    finishWithError(error);
                    return;
                }

                const QString text = decodePlaylistText(body);
                if (!isValidPlaylistText(text)) {
                    // Come loadM3U della web app. Una playlist valida ma
                    // vuota (solo #EXTM3U) invece entra, con cataloghi
                    // vuoti e stato vuoto onesto, come sul web.
                    finishWithError(QStringLiteral(
                        "Il link fornito non contiene una playlist M3U valida "
                        "(#EXTM3U mancante)."));
                    return;
                }

                // Parsing su thread separato: playlist enormi non devono
                // bloccare l'interfaccia.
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
                            self->m_busy = false;
                            emit self->succeeded(account, parsed);
                        },
                        Qt::QueuedConnection);
                }).detach();
            });
}
