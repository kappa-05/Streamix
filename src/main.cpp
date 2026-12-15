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

#include <QGuiApplication>
#include <QQmlApplicationEngine>
#include <QQmlContext>
#include <QQuickStyle>
#include <QQuickWindow>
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

    // Stile neutro: l'interfaccia Streamix è interamente personalizzata,
    // senza dipendere dai controlli di sistema.
    QQuickStyle::setStyle(QStringLiteral("Basic"));

    // Superficie video libmpv per PlayerView.qml.
    qmlRegisterType<MpvVideoItem>("StreamixPlayer", 1, 0, "MpvVideoItem");

    // Sessione IPTV (account salvati, login, disconnessione), esposta
    // all'interfaccia QML come "Session".
    SessionController session;

    // Cataloghi Xtream/M3U della sessione attiva, esposti come
    // "Catalog". Al cambio account si ricaricano (per un login M3U la
    // playlist già scaricata passa dalla sessione), al logout si
    // azzerano.
    CatalogController catalog;
    catalog.setAccount(session.currentAccount());
    QObject::connect(&session, &SessionController::accountChanged, &catalog, [&session, &catalog]() {
        catalog.setAccount(session.currentAccount(), session.parsedM3uForCurrent());
    });

    // Guida TV / EPG (Blocco 5), esposta come "Epg": segue account e
    // catalogo live completo; anteprime sulle card live via Catalog.
    EpgController epg;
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

    // Cronologia/ripresa locale per account IPTV (Blocco 4b): file
    // JSON atomico nella cartella dati per-account, niente URL o
    // credenziali salvati.
    HistoryStore history;

    // Preferiti locali per-account e libreria Home/Continua (Blocco 6).
    FavoritesStore favorites;
    LibraryController library(&catalog, &history, &favorites);
    library.setAccount(session.currentAccount());
    QObject::connect(&catalog, &CatalogController::stateChanged, &library,
                     [&library]() { library.refresh(); });

    // Ricerca globale nei cataloghi scaricati (Blocco 8a), esposta
    // come "Search": click e stella con lo stesso instradamento dei
    // cataloghi/Home/Preferiti, elemento vero solo in C++.
    SearchController search(&catalog, &library);

    // Dettaglio film/serie, esposto come "Detail" (Blocco 4b).
    DetailController detail(&history);

    // Player, esposto come "Player". Il click su un contenuto arriva
    // dai cataloghi con tipo e riga: account ed elemento (con l'URL
    // stream) restano in C++, a QML non arrivano mai credenziali.
    // Dichiarato prima del motore QML: alla chiusura il motore (e il
    // renderer video) muore per primo, poi l'handle libmpv.
    PlayerController player(&history);
    // Instradamento unico click contenuto (cataloghi, Home, Preferiti,
    // cronologia film): live player, serie M3U diretta, resto dettaglio.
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
            // Serie M3U: ogni voce è un episodio a sé, riproduzione
            // diretta senza auto-next.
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
    // Zapping live (Blocco 8b): Guida TV e sottotitolo programma del
    // nuovo canale restano coerenti; la lista segue i refresh del
    // catalogo live senza ricaricare lo stream in riproduzione.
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
                         // Episodio: il dettaglio serie si chiude prima
                         // di partire (come la web app), chiudendo il
                         // player si torna ai cataloghi. Film: il
                         // dettaglio resta sotto, ci si torna chiudendo.
                         if (context.type == QStringLiteral("series"))
                             detail.close();
                         player.openPlayback(context, explicitSeek);
                     });
    // Cambio account/logout: player e dettaglio si chiudono (il
    // player salva la posizione sul vecchio account) prima di
    // spostare la cronologia sul nuovo account.
    QObject::connect(&session, &SessionController::accountChanged, &player,
                     [&session, &detail, &epg, &library, &player]() {
                         player.close();
                         detail.close();
                         epg.setPlayingItem(std::nullopt);
                         // Preferiti/cronologia del vecchio account
                         // spariscono, si caricano quelli del nuovo.
                         library.setAccount(session.currentAccount());
                     });

    QQmlApplicationEngine engine;
    engine.rootContext()->setContextProperty(QStringLiteral("Session"), &session);
    engine.rootContext()->setContextProperty(QStringLiteral("Catalog"), &catalog);
    engine.rootContext()->setContextProperty(QStringLiteral("Player"), &player);
    engine.rootContext()->setContextProperty(QStringLiteral("Detail"), &detail);
    engine.rootContext()->setContextProperty(QStringLiteral("Epg"), &epg);
    engine.rootContext()->setContextProperty(QStringLiteral("Library"), &library);
    engine.rootContext()->setContextProperty(QStringLiteral("Search"), &search);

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
