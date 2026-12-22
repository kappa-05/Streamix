#pragma once

#include <QList>
#include <QString>

#include <functional>

// Su disco: JSON atomico in
// account-data/<sha256(accountId)>/favorites.json (stessa cartella che
// AccountStore::deleteAccount rimuove). Niente URL stream/direct_source,
// niente credenziali, niente poster/icona (possono contenere token):
// solo chiave stabile, titolo e metadati di card. Per M3U la chiave è
// l'hash SHA-256 dell'URL stream, mai l'URL; l'elemento vero si
// ritrova nel catalogo corrente.
struct FavoriteEntry {
    QString key;
    QString type;
    QString contentId;
    QString title;
    QString categoryId;
    QString ratingText;
    QString badgeText;
    QString subtitle;
    QString containerExtension;
    qint64 addedAt = 0;
};

class FavoritesStore {
public:
    explicit FavoritesStore(const QString &dataDir = QString());

    void setAccountId(const QString &accountId);
    QString accountId() const { return m_accountId; }
    void setOnChanged(std::function<void()> callback) { m_onChanged = std::move(callback); }

    QList<FavoriteEntry> entries() const { return m_entries; }
    bool contains(const QString &key) const;
    // True se dopo la chiamata l'elemento è preferito. Se la scrittura
    // su disco fallisce, lo stato in memoria viene ripristinato e il
    // ritorno riflette lo stato reale (mai un successo dichiarato).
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
    mutable bool m_corruptBackupPending = false;
};
