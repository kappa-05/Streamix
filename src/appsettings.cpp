#include "appsettings.h"

#include <QGuiApplication>
#include <QScreen>
#include <QSettings>

#include <algorithm>
#include <cmath>
#include <limits>

namespace {

constexpr int kDefaultWidth = 1280;
constexpr int kDefaultHeight = 720;
constexpr int kMinimumWidth = 960;
constexpr int kMinimumHeight = 540;

// AVVISO: QVariant::toBool() considera vera qualsiasi stringa non
// vuota ("banana" inclusa): qui valgono solo valori riconosciuti,
// il resto ricade sul default acceso delle righe Home.
bool readRow(const QString &key)
{
    const QVariant value = QSettings().value(key);
    if (!value.isValid())
        return true;
    if (value.typeId() == QMetaType::Bool)
        return value.toBool();
    if (value.typeId() == QMetaType::QString) {
        const QString text = value.toString().trimmed().toLower();
        if (text == QStringLiteral("true") || text == QStringLiteral("1")
            || text == QStringLiteral("yes") || text == QStringLiteral("on"))
            return true;
        if (text == QStringLiteral("false") || text == QStringLiteral("0")
            || text == QStringLiteral("no") || text == QStringLiteral("off"))
            return false;
        return true;
    }
    bool ok = false;
    const double number = value.toDouble(&ok);
    if (ok && std::isfinite(number)) {
        if (number == 0.0)
            return false;
        if (number == 1.0)
            return true;
    }
    return true;
}

QString readString(const QString &key, const QString &fallback)
{
    const QVariant value = QSettings().value(key);
    return value.typeId() == QMetaType::QString ? value.toString() : fallback;
}

int readInt(const QSettings &settings, const QString &key)
{
    const QVariant value = settings.value(key);
    if (!value.isValid() || value.typeId() == QMetaType::Bool)
        return 0;
    if (value.typeId() == QMetaType::QString) {
        bool ok = false;
        const qint64 number = value.toString().trimmed().toLongLong(&ok);
        if (!ok)
            return 0;
        return static_cast<int>(std::clamp<qint64>(
            number, std::numeric_limits<int>::min(),
            std::numeric_limits<int>::max()));
    }
    bool ok = false;
    const double number = value.toDouble(&ok);
    if (!ok || !std::isfinite(number))
        return 0;
    return static_cast<int>(std::clamp(
        number, static_cast<double>(std::numeric_limits<int>::min()),
        static_cast<double>(std::numeric_limits<int>::max())));
}

}

AppSettings::AppSettings(QObject *parent)
    : QObject(parent)
{
    m_startupSection = normalizeStartupSection(
        readString(QStringLiteral("startup/section"), QStringLiteral("home")));
    m_windowMode = normalizeWindowMode(
        readString(QStringLiteral("startup/windowMode"), QStringLiteral("last")));
    m_lastTab = readString(QStringLiteral("startup/lastTab"),
                           QStringLiteral("home"));
    if (!isValidTab(m_lastTab))
        m_lastTab = QStringLiteral("home");
    m_showContinueRow = readRow(QStringLiteral("home/showContinue"));
    m_showFavoriteLiveRow = readRow(QStringLiteral("home/showFavoriteLive"));
    m_showRecentLiveRow = readRow(QStringLiteral("home/showRecentLive"));
    m_showNewRow = readRow(QStringLiteral("home/showNew"));
    m_showFilmRow = readRow(QStringLiteral("home/showFilm"));
    m_showSeriesRow = readRow(QStringLiteral("home/showSeries"));
}

bool AppSettings::isValidTab(const QString &tab)
{
    static const QStringList tabs = {
        QStringLiteral("home"), QStringLiteral("live"),
        QStringLiteral("vod"), QStringLiteral("series"),
        QStringLiteral("search"), QStringLiteral("favorites"),
        QStringLiteral("epg"), QStringLiteral("settings")};
    return tabs.contains(tab);
}

QString AppSettings::normalizeStartupSection(const QString &section)
{
    const QString clean = section.trimmed().toLower();
    if (clean == QStringLiteral("last") || isValidTab(clean))
        return clean;
    return QStringLiteral("home");
}

QString AppSettings::normalizeWindowMode(const QString &mode)
{
    const QString clean = mode.trimmed().toLower();
    if (clean == QStringLiteral("maximized")
        || clean == QStringLiteral("fullscreen"))
        return clean;
    return QStringLiteral("last");
}

QString AppSettings::resolveInitialTab(const QString &startupSection,
                                       const QString &lastTab)
{
    const QString section = normalizeStartupSection(startupSection);
    if (section == QStringLiteral("last"))
        return isValidTab(lastTab) ? lastTab : QStringLiteral("home");
    return section;
}

QString AppSettings::initialTab() const
{
    return resolveInitialTab(m_startupSection, m_lastTab);
}

void AppSettings::setStartupSection(const QString &section)
{
    const QString clean = normalizeStartupSection(section);
    if (m_startupSection == clean)
        return;
    m_startupSection = clean;
    QSettings().setValue(QStringLiteral("startup/section"), clean);
    emit changed();
}

void AppSettings::setWindowMode(const QString &mode)
{
    const QString clean = normalizeWindowMode(mode);
    if (m_windowMode == clean)
        return;
    m_windowMode = clean;
    QSettings().setValue(QStringLiteral("startup/windowMode"), clean);
    emit changed();
}

void AppSettings::setLastTab(const QString &tab)
{
    if (!isValidTab(tab) || m_lastTab == tab)
        return;
    m_lastTab = tab;
    QSettings().setValue(QStringLiteral("startup/lastTab"), tab);
}

QRect AppSettings::validateGeometry(const QRect &geometry,
                                    const QVector<QRect> &screens)
{
    if (screens.isEmpty())
        return {};
    QRect result = geometry;
    result.setWidth(std::max(result.width(), kMinimumWidth));
    result.setHeight(std::max(result.height(), kMinimumHeight));

    const QRect *bestScreen = nullptr;
    qint64 bestArea = 0;
    for (const QRect &screen : screens) {
        const QRect visible = result.intersected(screen);
        const qint64 area = qint64(visible.width()) * visible.height();
        if (area > bestArea) {
            bestArea = area;
            bestScreen = &screen;
        }
    }
    if (!bestScreen || bestArea < qint64(200) * 150)
        return {};

    const QRect &screen = *bestScreen;
    result.setWidth(std::min(result.width(), screen.width()));
    result.setHeight(std::min(result.height(), screen.height()));
    result.moveLeft(std::clamp(result.left(), screen.left(),
                               screen.right() - result.width() + 1));
    result.moveTop(std::clamp(result.top(), screen.top(),
                              screen.bottom() - result.height() + 1));
    return result;
}

QVariantMap AppSettings::restoredGeometry() const
{
    QSettings settings;
    const QRect saved(readInt(settings, QStringLiteral("startup/windowX")),
                      readInt(settings, QStringLiteral("startup/windowY")),
                      readInt(settings, QStringLiteral("startup/windowWidth")),
                      readInt(settings, QStringLiteral("startup/windowHeight")));
    QVector<QRect> screens;
    for (QScreen *screen : QGuiApplication::screens())
        screens.append(screen->availableGeometry());

    QRect geometry = saved.isValid() && saved.width() > 0 && saved.height() > 0
        ? validateGeometry(saved, screens)
        : QRect();
    if (geometry.isEmpty() && !screens.isEmpty()) {
        const QRect screen = screens.first();
        const int width = std::min(kDefaultWidth, screen.width());
        const int height = std::min(kDefaultHeight, screen.height());
        geometry = QRect(screen.left() + (screen.width() - width) / 2,
                         screen.top() + (screen.height() - height) / 2,
                         width, height);
    }
    if (geometry.isEmpty())
        geometry = QRect(0, 0, kDefaultWidth, kDefaultHeight);
    return {{QStringLiteral("x"), geometry.x()},
            {QStringLiteral("y"), geometry.y()},
            {QStringLiteral("width"), geometry.width()},
            {QStringLiteral("height"), geometry.height()}};
}

void AppSettings::saveGeometry(int x, int y, int width, int height)
{
    if (width < kMinimumWidth || height < kMinimumHeight)
        return;
    QSettings settings;
    settings.setValue(QStringLiteral("startup/windowX"), x);
    settings.setValue(QStringLiteral("startup/windowY"), y);
    settings.setValue(QStringLiteral("startup/windowWidth"), width);
    settings.setValue(QStringLiteral("startup/windowHeight"), height);
}

void AppSettings::setRowVisible(bool *member, bool show, const QString &key)
{
    if (!member || *member == show)
        return;
    *member = show;
    QSettings().setValue(key, show);
    emit changed();
}

void AppSettings::setShowContinueRow(bool show)
{
    setRowVisible(&m_showContinueRow, show,
                  QStringLiteral("home/showContinue"));
}

void AppSettings::setShowFavoriteLiveRow(bool show)
{
    setRowVisible(&m_showFavoriteLiveRow, show,
                  QStringLiteral("home/showFavoriteLive"));
}

void AppSettings::setShowRecentLiveRow(bool show)
{
    setRowVisible(&m_showRecentLiveRow, show,
                  QStringLiteral("home/showRecentLive"));
}

void AppSettings::setShowNewRow(bool show)
{
    setRowVisible(&m_showNewRow, show, QStringLiteral("home/showNew"));
}

void AppSettings::setShowFilmRow(bool show)
{
    setRowVisible(&m_showFilmRow, show, QStringLiteral("home/showFilm"));
}

void AppSettings::setShowSeriesRow(bool show)
{
    setRowVisible(&m_showSeriesRow, show, QStringLiteral("home/showSeries"));
}
