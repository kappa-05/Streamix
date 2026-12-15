#pragma once

#include <QList>
#include <QString>

#include <functional>

// Preferiti locali per-account IPTV (Blocco 6): tipi live/vod/series,
// più recente prima, come la web app. Solo ospite, tutto locale.
//
// Su disco: JSON atomico in
// account-data/<sha256(accountId)>/favorites.json (stessa cartella che
// AccountStore::deleteAccount rimuove). Niente URL stream/direct_source,
// niente credenziali, niente poster/icona (possono contenere token):
// solo chiave stabile, titolo e metadati di card. Per M3U la chiave è
// l'hash SHA-256 dell'URL stream, mai l'URL; l'elemento vero si
// ritrova nel catalogo corrente.
struct FavoriteEntry {
    QString key; // "live:{id}" | "vod:{id}" | "series:{id}" | "{tipo}:m3u:{hash}"
    QString type; // "live" | "vod" | "series"
    QString contentId; // id provider; per M3U l'hash dell'URL
    QString title;
    QString categoryId;
    QString ratingText;
    QString badgeText;
    QString subtitle;
    QString containerExtension;
    qint64 addedAt = 0; // ms epoch
};

class FavoritesStore {
public:
    explicit FavoritesStore(const QString &dataDir = QString());

    void setAccountId(const QString &accountId);
    QString accountId() const { return m_accountId; }
    void setOnChanged(std::function<void()> callback) { m_onChanged = std::move(callback); }

    QList<FavoriteEntry> entries() const { return m_entries; }
    bool contains(const QString &key) const;
    // Aggiunge in testa o rimuove se già presente. Ritorna true se ora
    // è preferito. Scrive su disco in modo atomico.
    bool toggle(const FavoriteEntry &entry);
    bool remove(const QString &key);

    static QString keyFor(const QString &type, const QString &contentId);
    static QString m3uKeyFor(const QString &type, const QString &streamUrl);
    static QString m3uContentId(const QString &streamUrl);

private:
    void load();
    bool persist() const;
    QString filePath() const;
    void notifyChanged() const
    {
        if (m_onChanged)
            m_onChanged();
    }

    QString m_dataDir;
    QString m_accountId;
    QList<FavoriteEntry> m_entries;
    std::function<void()> m_onChanged;
};
