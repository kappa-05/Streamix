#pragma once

#include <QList>
#include <QString>

#include <functional>
#include <optional>

// Cronologia locale / Continua a guardare (Blocco 4b): solo ospite,
// tutto locale, per-account IPTV, come la web app (max 50 voci, più
// recente prima). Qui vivono salvataggio posizione e ripresa; la riga
// "Continua a guardare" in Home/tab arriva col blocco Home/preferiti.
//
// Su disco: JSON atomico in
// account-data/<sha256(accountId)>/history.json (stessa cartella che
// AccountStore::deleteAccount rimuove). Niente credenziali, niente URL
// stream/direct_source, niente poster (possono contenere token): solo
// chiavi da id contenuto + account, titoli e posizione.
struct HistoryEntry {
    QString key;       // "vod:{id}" | "series:{seriesId}:{episodeId}" | "series:{id}"
    QString type;      // "vod" | "series"
    QString title;
    QString subtitle;
    QString seriesName;
    QString seasonNum;
    QString episodeNum;
    QString contentId;
    QString seriesId; // serie Xtream (ripresa episodio da cronologia)
    QString containerExtension; // episodio/film Xtream, minuscola
    double position = 0; // secondi
    double duration = 0; // secondi
    int percent = 0;
    qint64 updatedAt = 0; // ms epoch
};

class HistoryStore {
public:
    // dataDir vuoto = cartella dati standard dell'app (come AccountStore).
    explicit HistoryStore(const QString &dataDir = QString());

    void setAccountId(const QString &accountId);
    void setOnChanged(std::function<void()> callback) { m_onChanged = std::move(callback); }
    QString accountId() const { return m_accountId; }

    QList<HistoryEntry> entries() const { return m_entries; }
    std::optional<HistoryEntry> find(const QString &key) const;

    // Registra la posizione con le soglie web: solo oltre 10 s; a
    // >=96% la voce viene rimossa (finito = fuori dalla cronologia).
    // Ritorna true se il file è stato scritto/aggiornato.
    bool record(const HistoryEntry &entry);
    bool remove(const QString &key);

    // Soglie web (logica pura, testabile).
    static bool shouldSave(double position, double duration);
    static bool isFinished(double position, double duration);
    static bool isResumeValid(double position, double duration);
    static int percentOf(double position, double duration);
    // Seek di ripresa clampato a durata-2 s (come la web app).
    static double resumeSeekTarget(double position, double duration);

    static QString vodKey(const QString &contentId);
    static QString episodeKey(const QString &seriesId, const QString &episodeId);
    static QString seriesItemKey(const QString &contentId); // serie M3U singola

private:
    void load();
    bool persist() const;
    QString filePath() const;

    QString m_dataDir;
    QString m_accountId;
    QList<HistoryEntry> m_entries;
    std::function<void()> m_onChanged;
    void notifyChanged() const { if (m_onChanged) m_onChanged(); }
};
