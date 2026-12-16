#pragma once

#include <QObject>
#include <QRect>
#include <QString>
#include <QVariantMap>
#include <QVector>

class AppSettings : public QObject {
    Q_OBJECT

    Q_PROPERTY(QString startupSection READ startupSection WRITE setStartupSection
                   NOTIFY changed)
    Q_PROPERTY(QString windowMode READ windowMode WRITE setWindowMode NOTIFY changed)
    Q_PROPERTY(bool showContinueRow READ showContinueRow WRITE setShowContinueRow
                   NOTIFY changed)
    Q_PROPERTY(bool showFavoriteLiveRow READ showFavoriteLiveRow
                   WRITE setShowFavoriteLiveRow NOTIFY changed)
    Q_PROPERTY(bool showRecentLiveRow READ showRecentLiveRow
                   WRITE setShowRecentLiveRow NOTIFY changed)
    Q_PROPERTY(bool showNewRow READ showNewRow WRITE setShowNewRow NOTIFY changed)
    Q_PROPERTY(bool showFilmRow READ showFilmRow WRITE setShowFilmRow NOTIFY changed)
    Q_PROPERTY(bool showSeriesRow READ showSeriesRow WRITE setShowSeriesRow
                   NOTIFY changed)

public:
    explicit AppSettings(QObject *parent = nullptr);

    QString startupSection() const { return m_startupSection; }
    void setStartupSection(const QString &section);
    QString windowMode() const { return m_windowMode; }
    void setWindowMode(const QString &mode);

    bool showContinueRow() const { return m_showContinueRow; }
    void setShowContinueRow(bool show);
    bool showFavoriteLiveRow() const { return m_showFavoriteLiveRow; }
    void setShowFavoriteLiveRow(bool show);
    bool showRecentLiveRow() const { return m_showRecentLiveRow; }
    void setShowRecentLiveRow(bool show);
    bool showNewRow() const { return m_showNewRow; }
    void setShowNewRow(bool show);
    bool showFilmRow() const { return m_showFilmRow; }
    void setShowFilmRow(bool show);
    bool showSeriesRow() const { return m_showSeriesRow; }
    void setShowSeriesRow(bool show);

    Q_INVOKABLE QString initialTab() const;
    Q_INVOKABLE void setLastTab(const QString &tab);
    Q_INVOKABLE QVariantMap restoredGeometry() const;
    Q_INVOKABLE void saveGeometry(int x, int y, int width, int height);

    static bool isValidTab(const QString &tab);
    static QString normalizeStartupSection(const QString &section);
    static QString normalizeWindowMode(const QString &mode);
    static QString resolveInitialTab(const QString &startupSection,
                                     const QString &lastTab);
    static QRect validateGeometry(const QRect &geometry,
                                  const QVector<QRect> &screens);

signals:
    void changed();

private:
    void setRowVisible(bool *member, bool show, const QString &key);

    QString m_startupSection = QStringLiteral("home");
    QString m_windowMode = QStringLiteral("last");
    QString m_lastTab = QStringLiteral("home");
    bool m_showContinueRow = true;
    bool m_showFavoriteLiveRow = true;
    bool m_showRecentLiveRow = true;
    bool m_showNewRow = true;
    bool m_showFilmRow = true;
    bool m_showSeriesRow = true;
};
