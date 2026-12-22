#pragma once

#include <QList>
#include <QString>

#include <functional>
#include <optional>

struct HistoryEntry {
    QString key;
    QString type;
    QString title;
    QString subtitle;
    QString seriesName;
    QString seasonNum;
    QString episodeNum;
    QString contentId;
    QString seriesId;
    QString containerExtension;
    double position = 0;
    double duration = 0;
    int percent = 0;
    qint64 updatedAt = 0;
};

class HistoryStore {
public:
    explicit HistoryStore(const QString &dataDir = QString());

    void setAccountId(const QString &accountId);
    void setOnChanged(std::function<void()> callback) { m_onChanged = std::move(callback); }
    QString accountId() const { return m_accountId; }

    QList<HistoryEntry> entries() const { return m_entries; }
    std::optional<HistoryEntry> find(const QString &key) const;

    bool record(const HistoryEntry &entry);
    bool remove(const QString &key);

    static bool shouldSave(double position, double duration);
    static bool isFinished(double position, double duration);
    static bool isResumeValid(double position, double duration);
    static int percentOf(double position, double duration);
    static double resumeSeekTarget(double position, double duration);

    static QString vodKey(const QString &contentId);
    static QString episodeKey(const QString &seriesId, const QString &episodeId);
    static QString seriesItemKey(const QString &contentId);

private:
    void load();
    bool persist() const;
    QString filePath() const;

    QString m_dataDir;
    QString m_accountId;
    QList<HistoryEntry> m_entries;
    std::function<void()> m_onChanged;
    mutable bool m_corruptBackupPending = false;
    void notifyChanged() const { if (m_onChanged) m_onChanged(); }
};
