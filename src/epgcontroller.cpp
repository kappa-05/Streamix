#include "epgcontroller.h"
#include "appversion.h"

#include "xtreamclient.h"
#include "xmltvcontroller.h"

#include <QJsonDocument>
#include <QJsonObject>
#include <QJsonValue>
#include <QNetworkReply>
#include <QNetworkRequest>
#include <QRegularExpression>
#include <QUrl>
#include <QUrlQuery>

#include <algorithm>
#include <cmath>
#include <memory>

namespace {

constexpr qint64 kCacheTtlMs = 10 * 60 * 1000;
constexpr qint64 kMaxResponseBytes = 64LL * 1024 * 1024;

QString safeImageUrl(const QString &value)
{
    const QString clean = value.trimmed();
    const QUrl url(clean);
    if ((url.scheme() == QStringLiteral("https")
         || url.scheme() == QStringLiteral("http"))
        && !url.host().isEmpty() && !clean.contains(QLatin1Char(' '))
        && !clean.contains(QLatin1Char('\\')))
        return clean;
    return {};
}

QString sanitizeProviderText(const QString &value)
{
    QString clean = value.trimmed();
    static const QRegularExpression urlCredentials(
        QStringLiteral("://[^/\\s:@]+:[^/\\s@]+@"));
    clean.replace(urlCredentials, QStringLiteral("://\u2026@"));
    static const QRegularExpression sensitive(
        QStringLiteral("\\b(password|username|api_key|token)=[^&\\s]+"),
        QRegularExpression::CaseInsensitiveOption);
    clean.replace(sensitive, QStringLiteral("\\1=\u2026"));
    return clean;
}

QString fieldToString(const QJsonValue &value)
{
    if (value.isString())
        return value.toString().trimmed();
    if (value.isDouble()) {
        const double number = value.toDouble();
        if (!std::isfinite(number))
            return {};
        if (number >= -9007199254740991.0 && number <= 9007199254740991.0
            && number == static_cast<double>(static_cast<qint64>(number)))
            return QString::number(static_cast<qint64>(number));
        return QString::number(number);
    }
    return {};
}

}

EpgChannelModel::EpgChannelModel(QObject *parent)
    : QAbstractListModel(parent)
{
}

int EpgChannelModel::rowCount(const QModelIndex &parent) const
{
    return parent.isValid() ? 0 : filtered.size();
}

QVariant EpgChannelModel::data(const QModelIndex &index, int role) const
{
    if (!items || !index.isValid() || index.row() < 0
        || index.row() >= filtered.size())
        return {};
    const int itemIndex = filtered.at(index.row());
    if (itemIndex < 0 || itemIndex >= items->size())
        return {};
    const CatalogItem &item = items->at(itemIndex);
    switch (role) {
    case NameRole:
        return item.name;
    case IconUrlRole:
        return safeImageUrl(item.iconUrl);
    case CurrentTitleRole:
        return currentTitles.value(item.id);
    case SelectedRole:
        return itemIndex == selectedItemIndex;
    default:
        return {};
    }
}

QHash<int, QByteArray> EpgChannelModel::roleNames() const
{
    return {{NameRole, "name"},
            {IconUrlRole, "iconUrl"},
            {CurrentTitleRole, "currentTitle"},
            {SelectedRole, "selected"}};
}

void EpgChannelModel::reset()
{
    beginResetModel();
    endResetModel();
}

void EpgChannelModel::refreshRow(int row)
{
    if (row >= 0 && row < filtered.size())
        emit dataChanged(index(row), index(row));
}

void EpgChannelModel::refreshAll()
{
    if (!filtered.isEmpty())
        emit dataChanged(index(0), index(filtered.size() - 1));
}

EpgProgramModel::EpgProgramModel(QObject *parent)
    : QAbstractListModel(parent)
{
}

int EpgProgramModel::rowCount(const QModelIndex &parent) const
{
    return parent.isValid() ? 0 : m_programs.size();
}

QVariant EpgProgramModel::data(const QModelIndex &index, int role) const
{
    if (!index.isValid() || index.row() < 0 || index.row() >= m_programs.size())
        return {};
    const EpgProgram &program = m_programs.at(index.row());
    switch (role) {
    case TitleRole:
        return XtreamClient::sanitizeDetail(program.title);
    case DescriptionRole:
        return sanitizeProviderText(program.description);
    case StartTextRole:
        return program.startText;
    case EndTextRole:
        return program.endText;
    case NowPlayingRole:
        return program.nowPlaying;
    case ProgressPercentRole:
        return program.progressPercent;
    default:
        return {};
    }
}

QHash<int, QByteArray> EpgProgramModel::roleNames() const
{
    return {{TitleRole, "title"},
            {DescriptionRole, "description"},
            {StartTextRole, "startText"},
            {EndTextRole, "endText"},
            {NowPlayingRole, "nowPlaying"},
            {ProgressPercentRole, "progressPercent"}};
}

void EpgProgramModel::setPrograms(QVector<EpgProgram> programs)
{
    beginResetModel();
    m_programs = std::move(programs);
    endResetModel();
}

void EpgProgramModel::updatePrograms(const QVector<EpgProgram> &programs)
{
    if (programs.size() != m_programs.size()) {
        setPrograms(programs);
        return;
    }
    m_programs = programs;
    if (!m_programs.isEmpty())
        emit dataChanged(index(0), index(m_programs.size() - 1));
}

void EpgProgramModel::clear()
{
    setPrograms({});
}

EpgController::EpgController(QObject *parent)
    : QObject(parent)
{
    m_channelModel.items = &m_items;
    m_progressTimer.setInterval(30000);
    connect(&m_progressTimer, &QTimer::timeout, this, [this]() {
        if (m_schedule.listings.isEmpty())
            return;
        refreshProgress(m_schedule, nowSec());
        m_programModel.updatePrograms(m_schedule.listings);
        publishPreview(m_schedule);
        emit stateChanged();
    });
    m_progressTimer.start();
}

qint64 EpgController::nowSec() const
{
    return m_nowSecOverride >= 0 ? m_nowSecOverride
                                 : QDateTime::currentSecsSinceEpoch();
}

QString EpgController::cacheKey(const CatalogItem &item) const
{
    return (m_account ? m_account->id : QString()) + QLatin1Char('_') + item.id;
}

void EpgController::setSource(const std::optional<Account> &account,
                              const QVector<CatalogItem> &liveItems,
                              const QVector<CatalogCategory> &liveCategories,
                              quint64 revision)
{
    const bool sameAccount = m_account.has_value() == account.has_value()
        && (!account || (m_account->id == account->id
                         && m_account->host == account->host
                         && m_account->username == account->username
                         && m_account->password == account->password
                         && m_account->accountType == account->accountType));
    if (m_hasSource && sameAccount && revision == m_revision)
        return;
    m_hasSource = true;
    m_revision = revision;

    if (!sameAccount) {
        ++m_generation;
        m_cache.clear();
        m_fetchingKeys.clear();
        m_selectedCategory = QStringLiteral("all");
        m_search.clear();
        m_selectedItemIndex = -1;
        m_scheduleItem.reset();
        m_schedule = {};
        m_programModel.clear();
        m_loading = false;
        m_loadingKey.clear();
        m_errorMessage.clear();
        m_modalOpen = false;
        m_modalFromPlayer = false;
        m_modalItem.reset();
        m_playingItem.reset();
        m_channelModel.currentTitles.clear();
    }
    m_account = account;
    m_items = liveItems;
    m_categories = liveCategories;
    m_channelModel.items = &m_items;

    if (m_selectedItemIndex >= m_items.size())
        m_selectedItemIndex = -1;
    rebuildFilter(m_guideActive);
    emit stateChanged();
}

void EpgController::setPlayingItem(const std::optional<CatalogItem> &item)
{
    m_playingItem = item;
}

void EpgController::setXmltvController(XmltvController *xmltv)
{
    if (m_xmltv == xmltv)
        return;
    if (m_xmltv)
        disconnect(m_xmltv, &XmltvController::dataChanged, this,
                   &EpgController::onXmltvChanged);
    m_xmltv = xmltv;
    if (m_xmltv)
        connect(m_xmltv, &XmltvController::dataChanged, this,
                &EpgController::onXmltvChanged);
}

std::optional<EpgSchedule> EpgController::xmltvScheduleFor(
    const CatalogItem &item) const
{
    if (!m_xmltv || !m_xmltv->hasEnabledSources())
        return std::nullopt;
    return m_xmltv->scheduleFor(item, nowSec());
}

void EpgController::onXmltvChanged()
{

    m_cache.clear();
    m_channelModel.currentTitles.clear();
    m_channelModel.refreshAll();
    if (m_scheduleItem)
        showScheduleFor(*m_scheduleItem);
    emit stateChanged();
}

QString EpgController::currentSubtitleFor(const CatalogItem &item) const
{
    const auto it = m_cache.constFind(cacheKey(item));
    const bool cacheUsable = it != m_cache.constEnd()
        && !it->schedule.listings.isEmpty();
    std::optional<EpgSchedule> fallback;
    if (!cacheUsable)
        fallback = xmltvScheduleFor(item);
    if (!cacheUsable && !fallback)
        return {};
    EpgSchedule schedule = cacheUsable ? it->schedule : *fallback;
    refreshProgress(schedule, nowSec());
    if (schedule.currentIndex < 0)
        return {};
    const EpgProgram &current = schedule.listings.at(schedule.currentIndex);
    return QStringLiteral("%1 (%2 - %3)")
        .arg(XtreamClient::sanitizeDetail(current.title), current.startText,
             current.endText);
}

EpgCurrentProgram EpgController::currentProgramFor(
    const CatalogItem &item) const
{
    EpgCurrentProgram result;
    const auto it = m_cache.constFind(cacheKey(item));
    const bool cacheUsable = it != m_cache.constEnd()
        && !it->schedule.listings.isEmpty();
    std::optional<EpgSchedule> fallback;
    if (!cacheUsable)
        fallback = xmltvScheduleFor(item);
    if (!cacheUsable && !fallback)
        return result;
    EpgSchedule schedule = cacheUsable ? it->schedule : *fallback;
    refreshProgress(schedule, nowSec());
    if (schedule.currentIndex < 0)
        return result;
    const EpgProgram &current = schedule.listings.at(schedule.currentIndex);
    result.available = true;
    result.title = XtreamClient::sanitizeDetail(current.title);
    result.startText = current.startText;
    result.endText = current.endText;
    result.progressPercent = current.progressPercent;
    return result;
}

void EpgController::ensureCurrentPrograms(const QVector<CatalogItem> &items)
{
    if (!m_account)
        return;
    const bool xmltvPrimary = m_xmltv && m_xmltv->preferXmltv();
    QSet<QString> xmltvServed;
    if (m_account->accountType == QStringLiteral("m3u") || xmltvPrimary) {
        for (const CatalogItem &item : items) {
            if (const auto schedule = xmltvScheduleFor(item)) {
                xmltvServed.insert(cacheKey(item));
                m_cache.insert(cacheKey(item),
                               {*schedule,
                                m_nowSecOverride >= 0
                                    ? m_nowSecOverride * 1000
                                    : QDateTime::currentMSecsSinceEpoch()});
                publishPreview(*schedule);
            }
        }
        if (m_account->accountType == QStringLiteral("m3u"))
            return;
    }
    const qint64 nowMs = m_nowSecOverride >= 0
        ? m_nowSecOverride * 1000
        : QDateTime::currentMSecsSinceEpoch();
    for (const CatalogItem &item : items) {
        if (item.id.isEmpty() || xmltvServed.contains(cacheKey(item)))
            continue;
        const QString key = cacheKey(item);
        const auto it = m_cache.constFind(key);
        if (it != m_cache.constEnd()
            && nowMs - it->timestampMs < kCacheTtlMs)
            continue;
        if (m_fetchingKeys.contains(key))
            continue;
        fetchSchedule(item, false, m_generation);
    }
}

QVariantList EpgController::categories() const
{
    QVariantList list;
    list.reserve(m_categories.size());
    for (const CatalogCategory &category : m_categories) {
        list.append(QVariantMap{{QStringLiteral("categoryId"), category.id},
                                {QStringLiteral("name"), category.name}});
    }
    return list;
}

void EpgController::setGuideActive(bool active)
{
    if (m_guideActive == active)
        return;
    m_guideActive = active;
    if (active) {
        rebuildFilter(true);
        emit stateChanged();
    }
}

void EpgController::setCategory(const QString &categoryId)
{
    if (m_selectedCategory == categoryId)
        return;
    m_selectedCategory = categoryId;
    rebuildFilter(m_guideActive);
    emit stateChanged();
}

void EpgController::setSearch(const QString &text)
{
    if (m_search == text)
        return;
    m_search = text;
    rebuildFilter(m_guideActive);
    emit stateChanged();
}

void EpgController::rebuildFilter(bool autoSelect)
{
    const QString needle = m_search.trimmed().toLower();
    QVector<int> filtered;
    filtered.reserve(m_items.size());
    for (int i = 0; i < m_items.size(); ++i) {
        const CatalogItem &item = m_items.at(i);
        if (m_selectedCategory != QStringLiteral("all")
            && item.categoryId != m_selectedCategory)
            continue;
        if (!needle.isEmpty() && !item.name.toLower().contains(needle))
            continue;
        filtered.append(i);
    }
    m_channelModel.filtered = filtered;
    m_channelModel.selectedItemIndex = m_selectedItemIndex;
    m_channelModel.reset();

    const bool selectedVisible = m_selectedItemIndex >= 0
        && filtered.contains(m_selectedItemIndex);
    if (!selectedVisible) {
        if (autoSelect && !filtered.isEmpty()) {
            selectItemIndex(filtered.first(), true);
        } else {
            m_selectedItemIndex = -1;
            m_channelModel.selectedItemIndex = -1;
            if (!m_modalOpen) {
                m_scheduleItem.reset();
                m_schedule = {};
                m_programModel.clear();
                m_loading = false;
                m_loadingKey.clear();
            }
        }
    }
}

void EpgController::selectChannel(int filteredIndex)
{
    if (filteredIndex < 0 || filteredIndex >= m_channelModel.filtered.size())
        return;
    selectItemIndex(m_channelModel.filtered.at(filteredIndex), true);
    emit stateChanged();
}

void EpgController::selectItemIndex(int itemIndex, bool load)
{
    if (itemIndex < 0 || itemIndex >= m_items.size())
        return;
    m_selectedItemIndex = itemIndex;
    m_channelModel.selectedItemIndex = itemIndex;
    m_channelModel.refreshAll();
    if (load && !m_modalOpen)
        showScheduleFor(m_items.at(itemIndex));
}

void EpgController::showScheduleFor(const CatalogItem &item)
{
    m_scheduleItem = item;
    m_errorMessage.clear();
    const auto it = m_cache.constFind(cacheKey(item));
    const qint64 nowMs = m_nowSecOverride >= 0
        ? m_nowSecOverride * 1000
        : QDateTime::currentMSecsSinceEpoch();
    if (it != m_cache.constEnd() && !it->schedule.listings.isEmpty()
        && nowMs - it->timestampMs < kCacheTtlMs) {
        m_loading = false;
        m_loadingKey.clear();
        applySchedule(item, it->schedule);
        return;
    }
    m_schedule = {};
    m_schedule.streamId = item.id;
    m_schedule.channelName = item.name;
    m_schedule.channelLogo = safeImageUrl(item.iconUrl);
    m_programModel.clear();
    loadSchedule(item);
}

void EpgController::loadSchedule(const CatalogItem &item)
{
    const std::optional<EpgSchedule> xmltv = xmltvScheduleFor(item);
    const bool xmltvPrimary = m_xmltv && m_xmltv->preferXmltv();
    if (xmltv && xmltvPrimary) {
        m_cache.insert(cacheKey(item),
                       {*xmltv, m_nowSecOverride >= 0
                                    ? m_nowSecOverride * 1000
                                    : QDateTime::currentMSecsSinceEpoch()});
        m_loading = false;
        m_loadingKey.clear();
        applySchedule(item, *xmltv);
        return;
    }
    if (!m_account || m_account->accountType == QStringLiteral("m3u")) {
        EpgSchedule schedule;
        schedule.streamId = item.id;
        schedule.channelName = item.name;
        schedule.channelLogo = safeImageUrl(item.iconUrl);
        if (xmltv)
            schedule = *xmltv;
        if (!schedule.listings.isEmpty()) {
            m_cache.insert(cacheKey(item),
                           {schedule, m_nowSecOverride >= 0
                                          ? m_nowSecOverride * 1000
                                          : QDateTime::currentMSecsSinceEpoch()});
        } else {
            m_cache.remove(cacheKey(item));
        }
        m_loading = false;
        m_loadingKey.clear();
        applySchedule(item, schedule);
        return;
    }
    if (xmltv)
        applySchedule(item, *xmltv);
    m_loading = true;
    m_loadingKey = cacheKey(item);
    fetchSchedule(item, false, m_generation);
}

void EpgController::fetchSchedule(const CatalogItem &item, bool isRetry,
                                  quint64 generation)
{
    if (!m_account)
        return;
    m_fetchingKeys.insert(cacheKey(item));
    QUrl url(m_account->host + QStringLiteral("/player_api.php"));
    QUrlQuery query;
    query.addQueryItem(QStringLiteral("username"), m_account->username);
    query.addQueryItem(QStringLiteral("password"), m_account->password);
    query.addQueryItem(QStringLiteral("action"), QStringLiteral("get_short_epg"));
    query.addQueryItem(QStringLiteral("stream_id"), item.id);
    url.setQuery(query);

    QNetworkRequest request(url);
    request.setTransferTimeout(m_timeoutMs);
    request.setRawHeader("Accept", "application/json");
    request.setRawHeader("User-Agent", STREAMIX_USER_AGENT);
    request.setAttribute(QNetworkRequest::RedirectPolicyAttribute,
                         QNetworkRequest::NoLessSafeRedirectPolicy);

    QNetworkReply *reply = m_network.get(request);
    auto buffer = std::make_shared<QByteArray>();
    auto tooBig = std::make_shared<bool>(false);
    connect(reply, &QNetworkReply::readyRead, this,
            [reply, buffer, tooBig]() {
                buffer->append(reply->readAll());
                if (buffer->size() > kMaxResponseBytes) {
                    *tooBig = true;
                    reply->abort();
                }
            });
    connect(reply, &QNetworkReply::finished, this,
            [this, reply, buffer, tooBig, item, isRetry, generation]() {
                reply->deleteLater();
                if (generation != m_generation)
                    return;
                if (reply->isOpen())
                    buffer->append(reply->readAll());
                const QByteArray body = *buffer;
                const int httpStatus =
                    reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();

                EpgSchedule schedule;
                schedule.streamId = item.id;
                schedule.channelName = item.name;
                schedule.channelLogo = safeImageUrl(item.iconUrl);
                QString error;
                bool transientError = false;

                if (*tooBig || body.size() > kMaxResponseBytes) {
                    error = QStringLiteral(
                        "Risposta EPG troppo grande dal server IPTV.");
                } else if (reply->error() == QNetworkReply::TimeoutError) {
                    error = QStringLiteral("Timeout richiesta (8s). Il server non risponde.");
                    transientError = true;
                } else if (httpStatus >= 400) {
                    const QJsonDocument doc = QJsonDocument::fromJson(body);
                    QString title;
                    QString detail;
                    if (doc.isObject()) {
                        const QJsonObject obj = doc.object();
                        title = cleanError(
                            obj.value(QStringLiteral("error")).toString());
                        if (title.isEmpty())
                            title = cleanError(obj.value(
                                QStringLiteral("message")).toString());
                        detail = cleanError(
                            obj.value(QStringLiteral("detail")).toString());
                    }
                    if (title.isEmpty())
                        title = QStringLiteral("Errore HTTP %1").arg(httpStatus);
                    error = detail.isEmpty() ? title : title + QLatin1Char('\n') + detail;
                } else if (reply->error() != QNetworkReply::NoError) {
                    const QString detail = cleanError(reply->errorString());
                    error = QStringLiteral("Errore di connessione al server IPTV");
                    if (!detail.isEmpty())
                        error += QLatin1Char('\n') + detail;
                    transientError = true;
                } else {
                    const QJsonDocument doc = QJsonDocument::fromJson(body);
                    const QJsonArray listings = doc.isObject()
                        ? doc.object().value(QStringLiteral("epg_listings")).toArray()
                        : QJsonArray();
                    if (!listings.isEmpty()) {
                        schedule = parseListings(item.id, item.name, item.iconUrl,
                                                 listings, nowSec());
                    }
                }

                if (!error.isEmpty() && transientError && !isRetry) {
                    QTimer::singleShot(m_retryDelayMs, this,
                                       [this, item, generation]() {
                                           if (generation == m_generation)
                                               fetchSchedule(item, true, generation);
                                       });
                    return;
                }

                if (schedule.listings.isEmpty()) {
                    if (const auto xmltv = xmltvScheduleFor(item)) {
                        schedule = *xmltv;
                        error.clear();
                    }
                }
                m_fetchingKeys.remove(cacheKey(item));
                m_cache.insert(cacheKey(item),
                               {schedule, m_nowSecOverride >= 0
                                              ? m_nowSecOverride * 1000
                                              : QDateTime::currentMSecsSinceEpoch()});
                if (m_loadingKey == cacheKey(item)) {
                    m_loading = false;
                    m_loadingKey.clear();
                }
                if (m_scheduleItem && cacheKey(*m_scheduleItem) == cacheKey(item)) {
                    m_errorMessage = error;
                    applySchedule(item, schedule);
                } else {
                    publishPreview(schedule);
                }
                emit stateChanged();
            });
}

void EpgController::applySchedule(const CatalogItem &item,
                                  const EpgSchedule &schedule)
{
    m_scheduleItem = item;
    m_schedule = schedule;
    refreshProgress(m_schedule, nowSec());
    m_programModel.setPrograms(m_schedule.listings);
    publishPreview(m_schedule);
}

void EpgController::publishPreview(const EpgSchedule &schedule)
{
    EpgSchedule copy = schedule;
    refreshProgress(copy, nowSec());
    QString title;
    QString startText;
    int progress = -1;
    if (copy.currentIndex >= 0) {
        const EpgProgram &current = copy.listings.at(copy.currentIndex);
        title = XtreamClient::sanitizeDetail(current.title);
        startText = current.startText;
        progress = current.progressPercent;
    }
    if (m_channelModel.currentTitles.value(copy.streamId) != title) {
        if (title.isEmpty())
            m_channelModel.currentTitles.remove(copy.streamId);
        else
            m_channelModel.currentTitles.insert(copy.streamId, title);
        m_channelModel.refreshAll();
    }
    emit previewChanged(copy.streamId, title, startText, progress);
}

QString EpgController::cleanError(const QString &detail) const
{
    QString clean = detail;

    if (m_account && !m_account->password.isEmpty())
        clean.replace(m_account->password, QStringLiteral("…"));
    static const QRegularExpression sensitive(
        QStringLiteral("(password|username)=[^&\\s]+"),
        QRegularExpression::CaseInsensitiveOption);
    clean.replace(sensitive, QStringLiteral("\\1=…"));
    return XtreamClient::sanitizeDetail(clean);
}

void EpgController::playSelected()
{
    if (m_selectedItemIndex >= 0 && m_selectedItemIndex < m_items.size())
        emit playRequested(m_items.at(m_selectedItemIndex));
}

void EpgController::openModal(const CatalogItem &item, bool fromPlayer)
{
    m_modalOpen = true;
    m_modalFromPlayer = fromPlayer;
    m_modalItem = item;
    showScheduleFor(item);
    emit stateChanged();
}

void EpgController::openModalForPlaying()
{
    if (m_playingItem)
        openModal(*m_playingItem, true);
}

void EpgController::playModal()
{
    const std::optional<CatalogItem> item = m_modalItem;
    const bool fromPlayer = m_modalFromPlayer;
    closeModal();
    if (item && !fromPlayer)
        emit playRequested(*item);
}

void EpgController::closeModal()
{
    if (!m_modalOpen)
        return;
    m_modalOpen = false;
    m_modalFromPlayer = false;
    m_modalItem.reset();
    if (m_guideActive && m_selectedItemIndex >= 0
        && m_selectedItemIndex < m_items.size()) {
        showScheduleFor(m_items.at(m_selectedItemIndex));
    } else if (!m_guideActive) {
        m_scheduleItem.reset();
        m_schedule = {};
        m_programModel.clear();
        m_loading = false;
        m_loadingKey.clear();
    }
    emit stateChanged();
}

QString EpgController::decodeMaybeBase64(const QString &text)
{
    const QString clean = text.trimmed();
    if (clean.size() < 4 || clean.size() % 4 != 0 || clean.contains(QLatin1Char(' ')))
        return text;
    static const QRegularExpression base64Chars(
        QStringLiteral("^[A-Za-z0-9+/=]+$"));
    if (!base64Chars.match(clean).hasMatch())
        return text;
    const QByteArray decoded = QByteArray::fromBase64(clean.toLatin1());
    if (decoded.isEmpty()
        || decoded.toBase64() != clean.toLatin1())
        return text;
    const QString decodedText = QString::fromUtf8(decoded);
    if (decodedText.contains(QChar::ReplacementCharacter))
        return text;
    for (const QChar c : decodedText) {
        if (c.unicode() < 0x20 && c != QLatin1Char('\n') && c != QLatin1Char('\t'))
            return text;
    }
    return decodedText;
}

qint64 EpgController::parseTimestamp(const QJsonValue &value,
                                     const QString &fallbackText,
                                     const QTimeZone &timeZone)
{
    qint64 timestamp = 0;
    const auto clampTimestamp = [](double number) {
        if (!std::isfinite(number) || number <= 0)
            return qint64(0);
        return static_cast<qint64>(
            std::clamp(number, 0.0, 253402300799999.0));
    };
    if (value.isDouble()) {
        timestamp = clampTimestamp(value.toDouble());
    } else if (value.isString()) {
        bool ok = false;
        const double number = value.toString().trimmed().toDouble(&ok);
        if (ok)
            timestamp = clampTimestamp(number);
    }
    if (timestamp > 100000000000LL)
        timestamp /= 1000;
    if (timestamp > 0)
        return timestamp;

    const QString text = fallbackText.trimmed();
    if (text.isEmpty())
        return 0;
    QDateTime dateTime;
    for (const QString &format : {QStringLiteral("yyyy-MM-dd HH:mm:ss"),
                                  QStringLiteral("yyyy-MM-dd HH:mm")}) {
        dateTime = QDateTime::fromString(text, format);
        if (dateTime.isValid()) {
            dateTime.setTimeZone(timeZone);
            break;
        }
    }
    if (!dateTime.isValid())
        dateTime = QDateTime::fromString(text, Qt::ISODate);
    return dateTime.isValid() ? dateTime.toSecsSinceEpoch() : 0;
}

QString EpgController::formatTime(qint64 timestampSec, const QTimeZone &timeZone)
{
    return QDateTime::fromSecsSinceEpoch(timestampSec, timeZone)
        .toString(QStringLiteral("HH:mm"));
}

void EpgController::refreshProgress(EpgSchedule &schedule, qint64 nowSec)
{
    schedule.currentIndex = -1;
    schedule.nextIndex = -1;
    for (int i = 0; i < schedule.listings.size(); ++i) {
        EpgProgram &program = schedule.listings[i];
        program.nowPlaying = program.startTimestamp <= nowSec
            && nowSec < program.stopTimestamp;
        program.progressPercent = -1;
        if (program.nowPlaying) {
            const qint64 total = program.stopTimestamp - program.startTimestamp;
            if (total > 0) {
                const double percent = 100.0 * double(nowSec - program.startTimestamp)
                    / double(total);
                program.progressPercent = std::clamp(
                    static_cast<int>(std::lround(percent)), 0, 100);
            }
            if (schedule.currentIndex < 0)
                schedule.currentIndex = i;
        }
    }
    if (schedule.currentIndex >= 0) {
        if (schedule.currentIndex + 1 < schedule.listings.size())
            schedule.nextIndex = schedule.currentIndex + 1;
    } else {
        for (int i = 0; i < schedule.listings.size(); ++i) {
            if (schedule.listings.at(i).startTimestamp > nowSec) {
                schedule.nextIndex = i;
                break;
            }
        }
    }
}

EpgSchedule EpgController::parseListings(const QString &streamId,
                                         const QString &channelName,
                                         const QString &channelLogo,
                                         const QJsonArray &listings,
                                         qint64 nowSec,
                                         const QTimeZone &timeZone)
{
    EpgSchedule schedule;
    schedule.streamId = streamId;
    schedule.channelName = sanitizeProviderText(channelName);
    schedule.channelLogo = safeImageUrl(channelLogo);
    schedule.listings.reserve(listings.size());
    int index = 0;
    for (const QJsonValue &value : listings) {
        if (!value.isObject()) {
            ++index;
            continue;
        }
        const QJsonObject obj = value.toObject();
        EpgProgram program;
        program.id = fieldToString(obj.value(QStringLiteral("id")));
        if (program.id.isEmpty())
            program.id = QStringLiteral("epg_%1_%2").arg(streamId).arg(index);
        const QString title = obj.value(QStringLiteral("title")).toString();
        program.title = XtreamClient::sanitizeDetail(decodeMaybeBase64(title));
        program.description = sanitizeProviderText(decodeMaybeBase64(
            obj.value(QStringLiteral("description")).toString()));
        program.startTimestamp = parseTimestamp(
            obj.value(QStringLiteral("start_timestamp")),
            obj.value(QStringLiteral("start")).toString(), timeZone);
        program.stopTimestamp = parseTimestamp(
            obj.value(QStringLiteral("stop_timestamp")),
            obj.value(QStringLiteral("end")).toString(), timeZone);
        ++index;
        if (program.startTimestamp <= 0 || program.stopTimestamp <= program.startTimestamp)
            continue;
        program.startText = formatTime(program.startTimestamp, timeZone);
        program.endText = formatTime(program.stopTimestamp, timeZone);
        schedule.listings.append(program);
    }
    std::sort(schedule.listings.begin(), schedule.listings.end(),
              [](const EpgProgram &a, const EpgProgram &b) {
                  if (a.startTimestamp != b.startTimestamp)
                      return a.startTimestamp < b.startTimestamp;
                  return a.stopTimestamp < b.stopTimestamp;
              });
    refreshProgress(schedule, nowSec);
    return schedule;
}
