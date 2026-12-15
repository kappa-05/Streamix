#pragma once

#include "account.h"
#include "catalogcontroller.h"

#include <QAbstractListModel>
#include <QDateTime>
#include <QHash>
#include <QJsonArray>
#include <QNetworkAccessManager>
#include <QObject>
#include <QString>
#include <QTimeZone>
#include <QTimer>
#include <QVariantList>
#include <QVector>

#include <optional>

// Guida TV / EPG (Blocco 5), esposta a QML come "Epg".
//
// Come la web app (src/services/epgService.ts): solo dati reali del
// provider Xtream, azione get_short_epg per canale (timeout 8 s, un
// retry su errori di rete/timeout, mai su risposte HTTP), titoli e
// descrizioni base64 decodificati quando codificati, cache in memoria
// 10 minuti per account+canale con progresso ricalcolato. Per gli
// account M3U la web non ha EPG (il tvg-id è conservato ma non esiste
// fetch XMLTV): guida vuota onesta, mai palinsesti inventati.
//
// Credenziali solo in C++: a QML arrivano nomi canale, loghi e
// programmi. Gli errori di fetch, come sulla web, si traducono in
// guida non disponibile; il dettaglio sanificato resta disponibile
// in errorMessage (mai mostrato con credenziali).

struct EpgProgram {
    QString id;
    QString title;
    QString description;
    qint64 startTimestamp = 0; // secondi epoch
    qint64 stopTimestamp = 0;
    QString startText; // HH:MM locale
    QString endText;   // HH:MM locale
    bool nowPlaying = false;
    int progressPercent = -1; // solo programma corrente
};

struct EpgSchedule {
    QString streamId;
    QString channelName;
    QString channelLogo;
    QVector<EpgProgram> listings;
    int currentIndex = -1;
    int nextIndex = -1;
};

// Modello canali della Guida TV (filtrati per categoria e ricerca).
class EpgChannelModel : public QAbstractListModel {
    Q_OBJECT
public:
    enum Roles {
        NameRole = Qt::UserRole + 1,
        IconUrlRole,
        CurrentTitleRole,
        SelectedRole
    };
    explicit EpgChannelModel(QObject *parent = nullptr);
    int rowCount(const QModelIndex &parent = {}) const override;
    QVariant data(const QModelIndex &index, int role) const override;
    QHash<int, QByteArray> roleNames() const override;
    void reset();
    void refreshRow(int row);
    void refreshAll();

    // Dati impostati dal controller (indici nel catalogo live completo).
    const QVector<CatalogItem> *items = nullptr;
    QVector<int> filtered;
    int selectedItemIndex = -1;
    QHash<QString, QString> currentTitles; // streamId -> titolo corrente noto
};

// Modello programmi del canale attivo (guida selezionata o modale).
class EpgProgramModel : public QAbstractListModel {
    Q_OBJECT
public:
    enum Roles {
        TitleRole = Qt::UserRole + 1,
        DescriptionRole,
        StartTextRole,
        EndTextRole,
        NowPlayingRole,
        ProgressPercentRole
    };
    explicit EpgProgramModel(QObject *parent = nullptr);
    int rowCount(const QModelIndex &parent = {}) const override;
    QVariant data(const QModelIndex &index, int role) const override;
    QHash<int, QByteArray> roleNames() const override;
    void setPrograms(QVector<EpgProgram> programs);
    void updatePrograms(const QVector<EpgProgram> &programs);
    void clear();

private:
    QVector<EpgProgram> m_programs;
};

class EpgController : public QObject {
    Q_OBJECT

    Q_PROPERTY(bool loading READ loading NOTIFY stateChanged)
    Q_PROPERTY(bool modalOpen READ modalOpen NOTIFY stateChanged)
    Q_PROPERTY(bool modalFromPlayer READ modalFromPlayer NOTIFY stateChanged)
    Q_PROPERTY(QString errorMessage READ errorMessage NOTIFY stateChanged)
    Q_PROPERTY(QVariantList categories READ categories NOTIFY stateChanged)
    Q_PROPERTY(int totalChannels READ totalChannels NOTIFY stateChanged)
    Q_PROPERTY(int filteredChannels READ filteredChannels NOTIFY stateChanged)
    Q_PROPERTY(QString selectedCategory READ selectedCategory NOTIFY stateChanged)
    // Canale della programmazione mostrata (guida o modale).
    Q_PROPERTY(bool hasScheduleChannel READ hasScheduleChannel NOTIFY stateChanged)
    Q_PROPERTY(QString scheduleChannelName READ scheduleChannelName NOTIFY stateChanged)
    Q_PROPERTY(QString scheduleChannelIcon READ scheduleChannelIcon NOTIFY stateChanged)
    Q_PROPERTY(int scheduleProgramCount READ scheduleProgramCount NOTIFY stateChanged)
    Q_PROPERTY(QObject *channelsModel READ channelsModel CONSTANT)
    Q_PROPERTY(QObject *programsModel READ programsModel CONSTANT)

public:
    explicit EpgController(QObject *parent = nullptr);

    // Sorgente dati: account attivo + catalogo live completo e sue
    // categorie (dal CatalogController, via main.cpp). revision cambia
    // a ogni aggiornamento del catalogo live: chiamate ripetute con la
    // stessa revisione sono ignorate. Cambio account: cache e
    // selezione azzerate, risposte in volo ignorate.
    void setSource(const std::optional<Account> &account,
                   const QVector<CatalogItem> &liveItems,
                   const QVector<CatalogCategory> &liveCategories,
                   quint64 revision);

    // Canale in riproduzione (per il pulsante Guida TV del player).
    void setPlayingItem(const std::optional<CatalogItem> &item);

    // Sottotitolo player live come la web: programma corrente già noto
    // "Titolo (HH:MM - HH:MM)", vuoto se EPG non caricata/assente.
    QString currentSubtitleFor(const CatalogItem &item) const;

    bool loading() const { return m_loading; }
    bool modalOpen() const { return m_modalOpen; }
    bool modalFromPlayer() const { return m_modalFromPlayer; }
    QString errorMessage() const { return m_errorMessage; }
    QVariantList categories() const;
    int totalChannels() const { return m_items.size(); }
    int filteredChannels() const { return m_channelModel.filtered.size(); }
    QString selectedCategory() const { return m_selectedCategory; }
    bool hasScheduleChannel() const { return m_scheduleItem.has_value(); }
    QString scheduleChannelName() const
    {
        return m_scheduleItem ? m_scheduleItem->name : QString();
    }
    QString scheduleChannelIcon() const
    {
        return m_scheduleItem ? m_scheduleItem->iconUrl : QString();
    }
    int scheduleProgramCount() const { return m_schedule.listings.size(); }
    QObject *channelsModel() { return &m_channelModel; }
    QObject *programsModel() { return &m_programModel; }

    // Tab Guida TV attiva/non attiva: l'auto-selezione del primo
    // canale (e il suo fetch EPG) avviene solo entrando nella guida,
    // come la web app.
    Q_INVOKABLE void setGuideActive(bool active);
    Q_INVOKABLE void setCategory(const QString &categoryId);
    Q_INVOKABLE void setSearch(const QString &text);
    Q_INVOKABLE void selectChannel(int filteredIndex);
    // "Guarda Ora" dalla guida / dalla modale (dalla modale aperta dal
    // player chiude solo la modale: il canale è già in riproduzione).
    Q_INVOKABLE void playSelected();
    Q_INVOKABLE void playModal();
    Q_INVOKABLE void closeModal();
    // Pulsante Guida TV nel player live.
    Q_INVOKABLE void openModalForPlaying();

    // Apre la modale per un canale (card live, via main.cpp).
    void openModal(const CatalogItem &item, bool fromPlayer);

    // Parsing (statico, testabile): listings get_short_epg Xtream.
    // Timestamp secondi/ms/stringa o campi start/end; base64 decodificato
    // quando codificato; orari HH:MM nel fuso dato (default sistema).
    static EpgSchedule parseListings(const QString &streamId,
                                     const QString &channelName,
                                     const QString &channelLogo,
                                     const QJsonArray &listings,
                                     qint64 nowSec,
                                     const QTimeZone &timeZone = QTimeZone::systemTimeZone());
    static QString decodeMaybeBase64(const QString &text);
    static qint64 parseTimestamp(const QJsonValue &value, const QString &fallbackText,
                                 const QTimeZone &timeZone);
    static QString formatTime(qint64 timestampSec, const QTimeZone &timeZone);
    // Ricalcola corrente/successivo/progresso su una schedule.
    static void refreshProgress(EpgSchedule &schedule, qint64 nowSec);

    // Solo per i test: timeout/retry accorciabili e orologio fissabile.
    void setTimeoutMsForTest(int ms) { m_timeoutMs = ms; }
    void setRetryDelayMsForTest(int ms) { m_retryDelayMs = ms; }
    void setNowSecForTest(qint64 nowSec) { m_nowSecOverride = nowSec; }
    int cacheSizeForTest() const { return m_cache.size(); }

signals:
    void stateChanged();
    // "Guarda Ora": elemento completo solo in C++ verso il player.
    void playRequested(const CatalogItem &item);
    // Anteprima card live aggiornata (programma corrente noto).
    void previewChanged(const QString &streamId, const QString &title,
                        const QString &startText, int progressPercent);

private:
    struct CacheEntry {
        EpgSchedule schedule;
        qint64 timestampMs = 0;
    };

    qint64 nowSec() const;
    QString cacheKey(const CatalogItem &item) const;
    void rebuildFilter(bool autoSelect);
    void selectItemIndex(int itemIndex, bool loadSchedule);
    void showScheduleFor(const CatalogItem &item);
    void loadSchedule(const CatalogItem &item);
    void fetchSchedule(const CatalogItem &item, bool isRetry, quint64 generation);
    void applySchedule(const CatalogItem &item, const EpgSchedule &schedule);
    void publishPreview(const EpgSchedule &schedule);
    QString cleanError(const QString &detail) const;
    void clearAll();

    QNetworkAccessManager m_network;
    QTimer m_progressTimer;
    std::optional<Account> m_account;
    QVector<CatalogItem> m_items;
    QVector<CatalogCategory> m_categories;
    quint64 m_revision = 0;
    bool m_hasSource = false;
    quint64 m_generation = 0;

    bool m_guideActive = false;
    QString m_selectedCategory = QStringLiteral("all");
    QString m_search;
    int m_selectedItemIndex = -1;

    // Programmazione mostrata: canale guida selezionato o modale.
    std::optional<CatalogItem> m_scheduleItem;
    EpgSchedule m_schedule;
    bool m_loading = false;
    QString m_loadingKey;
    QString m_errorMessage;

    bool m_modalOpen = false;
    bool m_modalFromPlayer = false;
    std::optional<CatalogItem> m_modalItem;
    std::optional<CatalogItem> m_playingItem;

    QHash<QString, CacheEntry> m_cache;
    EpgChannelModel m_channelModel;
    EpgProgramModel m_programModel;

    int m_timeoutMs = 8000;    // come la web app
    int m_retryDelayMs = 1000; // come fetchJSON web
    qint64 m_nowSecOverride = -1;
};
