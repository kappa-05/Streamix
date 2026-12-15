#pragma once

#include "account.h"

#include <QAbstractListModel>
#include <QJsonArray>
#include <QNetworkAccessManager>
#include <QObject>
#include <QString>
#include <QHash>
#include <QSet>
#include <QVector>

#include <memory>
#include <optional>

class M3uClient;

// Cataloghi Xtream (Blocco 3b) e M3U (Blocco 3c): categorie e
// contenuti di Canali Live, Film VOD e Serie TV, scaricati direttamente
// dal provider con le credenziali della sessione attiva. Le credenziali
// restano in C++: all'interfaccia QML arrivano solo nomi, locandine e
// conteggi.
//
// Come la web app (src/services/api.ts): azioni get_*_categories e
// get_live_streams / get_vod_streams / get_series, retry una volta su
// errori di rete/timeout delle letture catalogo, mai su risposte HTTP.
// Timeout più lungo del web (60 s invece di 15 s): i cataloghi veri
// possono pesare decine di MB e su Windows non c'è il proxy a fare da
// cuscinetto.

struct CatalogCategory {
    QString id;
    QString name;
};

struct CatalogItem {
    QString id;          // stream_id (live/vod) o series_id (serie)
    QString name;
    QString iconUrl;     // stream_icon (live/vod) o cover (serie)
    QString categoryId;
    QString ratingText;  // già formattato come la card web, vuoto se assente
    QString badgeText;   // "SERIE" o estensione contenitore (MKV, MP4...)
    QString subtitle;    // genere per le serie, come la card web
    QString year;        // anno (releaseDate/year), per Home
    QString genre;       // genere, per hero Home
    QString plot;        // trama se il catalogo la porta, per hero Home
    QString added;       // data "added" provider (Novità Home), se presente
    // Estensione contenitore VOD (minuscola, senza punto) per costruire
    // l'URL /movie/... nel player: campo dedicato, non il badge.
    QString containerExtension;
    // Solo C++, mai esposti a QML (l'URL può contenere credenziali):
    // stream diretto M3U (direct_source web) e tvg-id per la futura
    // Guida TV. Per Xtream restano vuoti: l'URL si costruisce nel
    // blocco player.
    QString streamUrl;
    QString epgChannelId;
};

// Playlist M3U già interpretata, divisa per tipo (0 live, 1 vod,
// 2 series) come ParsedM3U della web app. La produce M3uClient.
struct ParsedM3u {
    QVector<CatalogCategory> categories[3];
    QVector<CatalogItem> items[3];

    int totalItems() const
    {
        return items[0].size() + items[1].size() + items[2].size();
    }
};

// Modello categorie per la sidebar: id + nome.
class CategoryModel : public QAbstractListModel {
    Q_OBJECT

public:
    enum Roles { CategoryIdRole = Qt::UserRole + 1, NameRole };

    explicit CategoryModel(QObject *parent = nullptr);

    int rowCount(const QModelIndex &parent = {}) const override;
    QVariant data(const QModelIndex &index, int role) const override;
    QHash<int, QByteArray> roleNames() const override;

    void setCategories(QVector<CatalogCategory> categories);
    void clear();
    const QVector<CatalogCategory> &categories() const { return m_categories; }

private:
    QVector<CatalogCategory> m_categories;
};

// Modello contenuti con filtro categoria: tiene tutto il catalogo del
// tipo e mostra solo gli elementi della categoria selezionata
// ("all" = tutte). Efficiente anche con decine di migliaia di voci:
// il filtro è una lista di indici, nessun dato duplicato.
class CatalogModel : public QAbstractListModel {
    Q_OBJECT

public:
    enum Roles {
        ItemIdRole = Qt::UserRole + 1,
        NameRole,
        IconUrlRole,
        RatingTextRole,
        BadgeTextRole,
        SubtitleRole,
        CategoryIdRole,
        // Anteprima EPG card live (Blocco 5): programma corrente già
        // noto, vuoto se la guida non è stata caricata o è assente.
        EpgTitleRole,
        EpgStartRole,
        EpgProgressRole,
        IsFavoriteRole
    };

    explicit CatalogModel(QObject *parent = nullptr);
    void setType(const QString &type) { m_type = type; }

    int rowCount(const QModelIndex &parent = {}) const override;
    QVariant data(const QModelIndex &index, int role) const override;
    QHash<int, QByteArray> roleNames() const override;

    void setItems(QVector<CatalogItem> items);
    void setCategoryFilter(const QString &categoryId);
    void clear();

    int totalCount() const { return m_items.size(); }
    int displayedCount() const { return m_filtered.size(); }
    QString categoryFilter() const { return m_categoryFilter; }

    // Elemento alla riga visualizzata (filtrata), solo C++: contiene
    // streamUrl, che non deve mai arrivare a QML.
    std::optional<CatalogItem> itemAt(int displayedIndex) const;
    const QVector<CatalogItem> &items() const { return m_items; }
    void setEpgPreview(const QString &itemId, const QString &title,
                       const QString &startText, int progressPercent);
    // Chiavi preferito di questo tipo (Blocco 6): calcolate dal
    // LibraryController, qui solo il confronto per la stella sulle card.
    void setFavoriteKeys(const QSet<QString> &keys, bool m3uAccount);
    QString favoriteKeyFor(const CatalogItem &item) const;

private:
    struct EpgPreview { QString title; QString startText; int progress = -1; };
    QHash<QString, EpgPreview> m_epgPreviews;
    QSet<QString> m_favoriteKeys;
    bool m_m3uAccount = false;
    QString m_type;
    void rebuildFilter();

    QVector<CatalogItem> m_items;
    QVector<int> m_filtered;
    QString m_categoryFilter = QStringLiteral("all");
};

// Controller esposto a QML come "Catalog".
class CatalogController : public QObject {
    Q_OBJECT

    Q_PROPERTY(bool loading READ loading NOTIFY stateChanged)
    Q_PROPERTY(QString liveError READ liveError NOTIFY stateChanged)
    Q_PROPERTY(QString vodError READ vodError NOTIFY stateChanged)
    Q_PROPERTY(QString seriesError READ seriesError NOTIFY stateChanged)
    // Conteggi mostrati nelle tab: elementi visualizzati (filtrati per
    // categoria), come displayedItems.length della web app.
    Q_PROPERTY(int liveCount READ liveCount NOTIFY stateChanged)
    Q_PROPERTY(int vodCount READ vodCount NOTIFY stateChanged)
    Q_PROPERTY(int seriesCount READ seriesCount NOTIFY stateChanged)
    Q_PROPERTY(int liveTotal READ liveTotal NOTIFY stateChanged)
    Q_PROPERTY(int vodTotal READ vodTotal NOTIFY stateChanged)
    Q_PROPERTY(int seriesTotal READ seriesTotal NOTIFY stateChanged)
    Q_PROPERTY(QString liveSelectedCategory READ liveSelectedCategory NOTIFY stateChanged)
    Q_PROPERTY(QString vodSelectedCategory READ vodSelectedCategory NOTIFY stateChanged)
    Q_PROPERTY(QString seriesSelectedCategory READ seriesSelectedCategory NOTIFY stateChanged)

    Q_PROPERTY(QObject *liveModel READ liveModel CONSTANT)
    Q_PROPERTY(QObject *vodModel READ vodModel CONSTANT)
    Q_PROPERTY(QObject *seriesModel READ seriesModel CONSTANT)
    Q_PROPERTY(QObject *liveCategories READ liveCategories CONSTANT)
    Q_PROPERTY(QObject *vodCategories READ vodCategories CONSTANT)
    Q_PROPERTY(QObject *seriesCategories READ seriesCategories CONSTANT)

public:
    explicit CatalogController(QObject *parent = nullptr);
    ~CatalogController() override;

    // Imposta l'account attivo: ricarica i cataloghi se è cambiato,
    // azzera tutto se non c'è più un account (logout/cambio playlist).
    // Nessun dato del vecchio account resta visibile. Per un login M3U
    // appena riuscito la sessione passa la playlist già scaricata e
    // interpretata (preloaded), così non si scarica due volte.
    void setAccount(const std::optional<Account> &account,
                    const std::optional<ParsedM3u> &preloaded = std::nullopt);

    bool loading() const { return m_pending > 0; }
    QString liveError() const { return m_errors[0]; }
    QString vodError() const { return m_errors[1]; }
    QString seriesError() const { return m_errors[2]; }
    int liveCount() const { return m_models[0].displayedCount(); }
    int vodCount() const { return m_models[1].displayedCount(); }
    int seriesCount() const { return m_models[2].displayedCount(); }
    int liveTotal() const { return m_models[0].totalCount(); }
    int vodTotal() const { return m_models[1].totalCount(); }
    int seriesTotal() const { return m_models[2].totalCount(); }
    QString liveSelectedCategory() const { return m_models[0].categoryFilter(); }
    QString vodSelectedCategory() const { return m_models[1].categoryFilter(); }
    QString seriesSelectedCategory() const { return m_models[2].categoryFilter(); }

    QObject *liveModel() { return &m_models[0]; }
    QObject *vodModel() { return &m_models[1]; }
    QObject *seriesModel() { return &m_models[2]; }
    QObject *liveCategories() { return &m_categoryModels[0]; }
    QObject *vodCategories() { return &m_categoryModels[1]; }
    QObject *seriesCategories() { return &m_categoryModels[2]; }

    // Pulsante aggiorna dell'header e "Riprova" negli stati di errore.
    Q_INVOKABLE void refresh();
    // type: "live" | "vod" | "series"; categoryId "all" o id provider.
    Q_INVOKABLE void selectCategory(const QString &type, const QString &categoryId);
    // Click su un contenuto: QML passa solo tipo e riga visualizzata;
    // account ed elemento (con streamUrl) restano in C++ e viaggiano
    // col segnale playRequested verso il player (main.cpp).
    Q_INVOKABLE void requestPlay(const QString &type, int displayedIndex);
    // Pulsante Guida TV sulla card live: stessa logica, solo riga.
    Q_INVOKABLE void requestEpg(int displayedIndex);
    // Stella preferito sulla card (Blocco 6): tipo e riga, come il click.
    Q_INVOKABLE void requestToggleFavorite(const QString &type, int displayedIndex);

    // Account ed elemento per il player, solo C++.
    std::optional<Account> account() const { return m_account; }
    std::optional<CatalogItem> itemAt(const QString &type, int displayedIndex) const;
    // Catalogo live completo per la Guida TV (Blocco 5), solo C++.
    const QVector<CatalogItem> &liveItems() const { return m_models[0].items(); }
    // Catalogo completo per tipo (Home/preferiti/cronologia), solo C++.
    const QVector<CatalogItem> &items(const QString &type) const;
    // Categorie per tipo (nome categoria nell'indice di ricerca, 8a).
    const QVector<CatalogCategory> &categories(const QString &type) const
    {
        static const QVector<CatalogCategory> empty;
        const int index = typeIndex(type);
        return index < 0 ? empty : m_categoryModels[index].categories();
    }
    quint64 revision() const { return m_revision; }
    void setFavoriteKeys(const QSet<QString> &keys);
    const QVector<CatalogCategory> &liveCategoryList() const
    {
        return m_categoryModels[0].categories();
    }
    quint64 liveRevision() const { return m_liveRevision; }
    void setLiveEpgPreview(const QString &streamId, const QString &title,
                           const QString &startText, int progressPercent)
    {
        m_models[0].setEpgPreview(streamId, title, startText, progressPercent);
    }

    // Parsing (statico, testabile): campi stringa/numero come li manda
    // il provider, voci senza nome scartate.
    static QVector<CatalogCategory> parseCategories(const QJsonArray &data);
    static QVector<CatalogItem> parseItems(const QString &type, const QJsonArray &data);

signals:
    void stateChanged();
    void playRequested(const QString &type, int displayedIndex);
    void epgRequested(int displayedIndex);
    void favoriteToggleRequested(const QString &type, int displayedIndex);

private:
    // Indici tipo: 0 live, 1 vod, 2 series.
    static int typeIndex(const QString &type);
    void startLoad();
    void startM3uLoad(quint64 generation);
    void applyParsedM3u(const ParsedM3u &parsed);
    void clearAll();
    void fetch(int type, bool categories, bool isRetry, quint64 generation);
    void onFetchDone(int type, bool categories, bool isRetry, quint64 generation,
                     const std::optional<QJsonArray> &data, const QString &error,
                     bool transientError);
    void applyDefaultCategory(int type);

    QNetworkAccessManager m_network;
    // Download playlist per gli account M3U (refresh e avvio diretto).
    std::unique_ptr<M3uClient> m_m3uClient;
    std::optional<Account> m_account;
    CatalogModel m_models[3];
    CategoryModel m_categoryModels[3];
    QString m_errors[3];
    bool m_userSelected[3] = {false, false, false};
    int m_pending = 0;
    quint64 m_generation = 0;
    quint64 m_liveRevision = 0;
    quint64 m_revision = 0;
};
