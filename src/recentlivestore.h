#pragma once

#include <QList>
#include <QString>

#include <functional>

// Su disco, per account: solo chiave stabile (per M3U hash SHA-256
// dell'URL), titolo e categoria. Mai URL stream o credenziali.
struct RecentLiveEntry {
    QString key;
    QString contentId;
    QString title;
    QString categoryId;
    qint64 watchedAt = 0;
};

class RecentLiveStore {
public:
    explicit RecentLiveStore(const QString &dataDir = QString());

    void setAccountId(const QString &accountId);
    void setOnChanged(std::function<void()> callback)
    {
        m_onChanged = std::move(callback);
    }

    QList<RecentLiveEntry> entries() const { return m_entries; }
    // False se la scrittura su disco fallisce (stato ripristinato).
    bool record(const RecentLiveEntry &entry);
    bool remove(const QString &key);

    static QList<RecentLiveEntry> normalized(QList<RecentLiveEntry> entries);

private:
    void load();
    bool persist() const;
    QString filePath() const;

    QString m_dataDir;
    QString m_accountId;
    QList<RecentLiveEntry> m_entries;
    std::function<void()> m_onChanged;
    mutable bool m_corruptBackupPending = false;
};
