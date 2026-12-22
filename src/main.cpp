#include "appsettings.h"
#include "appversion.h"
#include "catalogcontroller.h"
#include "detailcontroller.h"
#include "epgcontroller.h"
#include "favoritesstore.h"
#include "historystore.h"
#include "librarycontroller.h"
#include "mpvvideoitem.h"
#include "playercontroller.h"
#include "searchcontroller.h"
#include "sessioncontroller.h"
#include "tmdbcontroller.h"
#include "updatecontroller.h"
#include "xmltvcontroller.h"

#include <QGuiApplication>
#include <QIcon>
#include <QQmlApplicationEngine>
#include <QQmlContext>
#include <QQuickStyle>
#include <QQuickWindow>
#include <QTimer>
#include <QSGRendererInterface>

int main(int argc, char *argv[])
{
    // Il player rende con la render API OpenGL di libmpv nella scena
    // QML: serve OpenGL desktop (niente ANGLE) e il backend OpenGL di
    // Qt Quick, decisi prima che la finestra venga creata.
    QCoreApplication::setAttribute(Qt::AA_UseDesktopOpenGL);
    QQuickWindow::setGraphicsApi(QSGRendererInterface::OpenGL);

    QGuiApplication app(argc, argv);

    QGuiApplication::setOrganizationName(QStringLiteral("Streamix"));
    QGuiApplication::setApplicationName(QStringLiteral("Streamix"));
    QGuiApplication::setApplicationVersion(QStringLiteral(STREAMIX_VERSION));
    QGuiApplication::setWindowIcon(
        QIcon(QStringLiteral(":/Streamix/assets/logo.png")));

    QQuickStyle::setStyle(QStringLiteral("Basic"));

    qmlRegisterType<MpvVideoItem>("StreamixPlayer", 1, 0, "MpvVideoItem");

    SessionController session;

    CatalogController catalog;
    catalog.setAccount(session.currentAccount());
    QObject::connect(&session, &SessionController::accountChanged, &catalog, [&session, &catalog]() {
        catalog.setAccount(session.currentAccount(), session.parsedM3uForCurrent());
    });

    XmltvController xmltv;
    EpgController epg;
    epg.setXmltvController(&xmltv);
    epg.setSource(catalog.account(), catalog.liveItems(),
                  catalog.liveCategoryList(), catalog.liveRevision());
    QObject::connect(&catalog, &CatalogController::stateChanged, &epg,
                     [&catalog, &epg]() {
                         epg.setSource(catalog.account(), catalog.liveItems(),
                                       catalog.liveCategoryList(),
                                       catalog.liveRevision());
                     });
    QObject::connect(&epg, &EpgController::previewChanged, &catalog,
                     [&catalog](const QString &streamId, const QString &title,
                                const QString &startText, int progress) {
                         catalog.setLiveEpgPreview(streamId, title, startText,
                                                   progress);
                     });
    QObject::connect(&catalog, &CatalogController::epgRequested, &epg,
                     [&catalog, &epg](int displayedIndex) {
                         if (const auto item = catalog.itemAt(
                                 QStringLiteral("live"), displayedIndex))
                             epg.openModal(*item, false);
                     });

    HistoryStore history;

    FavoritesStore favorites;
    LibraryController library(&catalog, &history, &favorites);
    library.setEpgController(&epg);
    QObject::connect(&epg, &EpgController::previewChanged, &library,
                     [&library](const QString &, const QString &,
                                const QString &, int) { library.refresh(); });
    library.setAccount(session.currentAccount());
    QObject::connect(&catalog, &CatalogController::stateChanged, &library,
                     [&library]() { library.refresh(); });

    SearchController search(&catalog, &library);

    TmdbController tmdb;
    DetailController detail(&history, &tmdb);

    // Player, esposto come "Player". Il click su un contenuto arriva
    // dai cataloghi con tipo e riga: account ed elemento (con l'URL
    // stream) restano in C++, a QML non arrivano mai credenziali.
    // Dichiarato prima del motore QML: alla chiusura il motore (e il
    // renderer video) muore per primo, poi l'handle libmpv.
    PlayerController player(&history);
    QObject::connect(&player, &PlayerController::liveOpened, &library,
                     [&library](const CatalogItem &item) {
                         library.recordRecentLive(item);
                     });
    player.setLiveFormatAccount(session.currentAccount());
    const auto openItem = [&catalog, &detail, &epg, &library, &player](
                              const QString &type, const CatalogItem &item) {
        const auto account = catalog.account();
        if (!account)
            return;
        if (type == QStringLiteral("live")) {
            epg.setPlayingItem(item);
            player.openLive(*account, item, epg.currentSubtitleFor(item),
                            catalog.liveItems());
        } else if (type == QStringLiteral("series")
                   && account->accountType == QStringLiteral("m3u")) {
            player.openPlayback(DetailController::m3uSeriesContext(*account, item),
                                std::nullopt);
        } else {
            detail.openDetail(*account, item, type);
            detail.setFavorite(library.isFavorite(item, type));
        }
    };
    QObject::connect(&catalog, &CatalogController::playRequested, &player,
                     [&catalog, openItem](const QString &type, int displayedIndex) {
                         if (const auto item = catalog.itemAt(type, displayedIndex))
                             openItem(type, *item);
                     });
    const auto quickPlayItem = [&catalog, &detail, &epg, &player](
                                   const QString &type, const CatalogItem &item) {
        const auto account = catalog.account();
        if (!account)
            return;
        if (type == QStringLiteral("live")) {
            epg.setPlayingItem(item);
            player.openLive(*account, item, epg.currentSubtitleFor(item),
                            catalog.liveItems());
        } else {
            detail.quickPlay(*account, item, type);
        }
    };
    QObject::connect(&catalog, &CatalogController::quickPlayRequested, &player,
                     [&catalog, quickPlayItem](const QString &type, int displayedIndex) {
                         if (const auto item = catalog.itemAt(type, displayedIndex))
                             quickPlayItem(type, *item);
                     });
    QObject::connect(&library, &LibraryController::quickPlayItemRequested, &player,
                     quickPlayItem);
    QObject::connect(&search, &SearchController::quickPlayItemRequested, &player,
                     quickPlayItem);
    QObject::connect(&search, &SearchController::detailsItemRequested, &player,
                     [&epg, openItem](const QString &type, const CatalogItem &item) {
                         if (type == QStringLiteral("live"))
                             epg.openModal(item, false);
                         else
                             openItem(type, item);
                     });
    QObject::connect(&catalog, &CatalogController::favoriteToggleRequested, &library,
                     [&catalog, &library](const QString &type, int displayedIndex) {
                         if (const auto item = catalog.itemAt(type, displayedIndex))
                             library.toggleFavorite(*item, type);
                     });
    QObject::connect(&library, &LibraryController::openItemRequested, &player, openItem);
    QObject::connect(&search, &SearchController::openItemRequested, &player, openItem);
    QObject::connect(&search, &SearchController::favoriteToggleRequested, &library,
                     [&library](const QString &type, const CatalogItem &item) {
                         library.toggleFavorite(item, type);
                     });
    QObject::connect(&library, &LibraryController::playContextRequested, &player,
                     [&player](const PlaybackContext &context) {
                         player.openPlayback(context, std::nullopt);
                     });
    QObject::connect(&detail, &DetailController::favoriteToggleRequested, &library,
                     [&detail, &library]() {
                         if (detail.open())
                             detail.setFavorite(
                                 library.toggleFavorite(detail.item(), detail.type()));
                     });
    QObject::connect(&library, &LibraryController::stateChanged, &detail,
                     [&detail, &library]() {
                         if (detail.open())
                             detail.setFavorite(
                                 library.isFavorite(detail.item(), detail.type()));
                     });
    QObject::connect(&epg, &EpgController::playRequested, &player,
                     [&catalog, &epg, &player](const CatalogItem &item) {
                         const auto account = catalog.account();
                         if (!account)
                             return;
                         epg.setPlayingItem(item);
                         player.openLive(*account, item,
                                         epg.currentSubtitleFor(item),
                                         catalog.liveItems());
                     });
    QObject::connect(&player, &PlayerController::channelZapped, &epg,
                     [&epg, &player](const CatalogItem &item) {
                         epg.setPlayingItem(item);
                         player.setSubtitle(epg.currentSubtitleFor(item));
                     });
    QObject::connect(&catalog, &CatalogController::stateChanged, &player,
                     [&catalog, &player, lastRevision = quint64(0)]() mutable {
                         if (catalog.liveRevision() == lastRevision)
                             return;
                         lastRevision = catalog.liveRevision();
                         player.refreshZapList(catalog.liveItems());
                     });
    QObject::connect(&detail, &DetailController::playRequested, &player,
                     [&detail, &player](const PlaybackContext &context,
                                         const std::optional<double> &explicitSeek) {
                         if (context.type == QStringLiteral("series"))
                             detail.close();
                         player.openPlayback(context, explicitSeek);
                     });
    QObject::connect(&session, &SessionController::accountChanged, &player,
                     [&session, &detail, &epg, &library, &player]() {
                         player.close();
                         player.setLiveFormatAccount(session.currentAccount());
                         detail.cancelQuickPlay();
                         detail.close();
                         epg.setPlayingItem(std::nullopt);
                         library.setAccount(session.currentAccount());
                     });

    AppSettings appSettings;
    UpdateController updates;
    QTimer::singleShot(4000, &updates, [&updates]() { updates.checkForUpdates(false); });

    QQmlApplicationEngine engine;
    engine.rootContext()->setContextProperty(QStringLiteral("Session"), &session);
    engine.rootContext()->setContextProperty(QStringLiteral("Catalog"), &catalog);
    engine.rootContext()->setContextProperty(QStringLiteral("Player"), &player);
    engine.rootContext()->setContextProperty(QStringLiteral("Detail"), &detail);
    engine.rootContext()->setContextProperty(QStringLiteral("Epg"), &epg);
    engine.rootContext()->setContextProperty(QStringLiteral("Library"), &library);
    engine.rootContext()->setContextProperty(QStringLiteral("Search"), &search);
    engine.rootContext()->setContextProperty(QStringLiteral("Updates"), &updates);
    engine.rootContext()->setContextProperty(QStringLiteral("Tmdb"), &tmdb);
    engine.rootContext()->setContextProperty(QStringLiteral("Xmltv"), &xmltv);
    engine.rootContext()->setContextProperty(QStringLiteral("AppSettings"),
                                             &appSettings);

    QObject::connect(
        &engine,
        &QQmlApplicationEngine::objectCreationFailed,
        &app,
        []() { QCoreApplication::exit(-1); },
        Qt::QueuedConnection);

    engine.loadFromModule(QStringLiteral("Streamix"), QStringLiteral("Main"));

    if (engine.rootObjects().isEmpty())
        return -1;


    return app.exec();
}
