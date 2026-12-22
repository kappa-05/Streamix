#include "sessioncontroller.h"

#include <QDateTime>
#include <QLocale>
#include <QUrl>
#include <QVariantMap>

SessionController::SessionController(QObject *parent)
    : QObject(parent)
{
    connect(&m_client, &XtreamClient::succeeded,
            this, &SessionController::onLoginSucceeded);
    connect(&m_client, &XtreamClient::failed,
            this, &SessionController::onLoginFailed);
    connect(&m_m3uClient, &M3uClient::succeeded,
            this, &SessionController::onM3uLoginSucceeded);
    connect(&m_m3uClient, &M3uClient::failed,
            this, &SessionController::onLoginFailed);

    if (auto saved = m_store.activeOrFirst()) {
        if (saved->credentialsReadable)
            m_current = saved;
    }
}

QString SessionController::username() const
{
    if (!m_current)
        return {};
    return m_current->username.isEmpty() ? m_current->name : m_current->username;
}

QString SessionController::accountType() const
{
    return m_current ? m_current->accountType : QString();
}

QString SessionController::accountName() const
{
    if (!m_current)
        return {};
    return m_current->username.isEmpty() ? m_current->name : m_current->username;
}

QString SessionController::accountHost() const
{
    if (!m_current)
        return {};
    if (m_current->accountType == QStringLiteral("m3u")) {
        // Mai l'URL M3U completo a QML: solo il nome host.
        const QString host = QUrl(m_current->m3uUrl).host();
        return host.isEmpty() ? QStringLiteral("Playlist M3U") : host;
    }
    return m_current->host;
}

QString SessionController::accountMeta() const
{
    if (!m_current || m_current->accountType == QStringLiteral("m3u"))
        return {};
    QStringList parts;
    bool ok = false;
    const qint64 expSecs = m_current->expDate.toLongLong(&ok);
    if (ok && expSecs > 0) {
        const QDate date = QDateTime::fromSecsSinceEpoch(expSecs).date();
        parts.append(QStringLiteral("Scadenza %1")
                         .arg(QLocale(QLocale::Italian).toString(
                             date, QStringLiteral("d MMM yyyy"))));
    }
    const QString active = m_current->activeCons.toString().trimmed();
    const QString max = m_current->maxCons.toString().trimmed();
    if (!active.isEmpty() && !max.isEmpty())
        parts.append(QStringLiteral("Connessioni attive: %1 di %2").arg(active, max));
    else if (!max.isEmpty())
        parts.append(QStringLiteral("Connessioni massime: %1").arg(max));
    const QVariant trial = m_current->isTrial;
    if (trial.toBool() || trial.toString() == QStringLiteral("1"))
        parts.append(QStringLiteral("Account di prova"));
    if (!m_current->status.isEmpty()
        && m_current->status.compare(QStringLiteral("active"),
                                     Qt::CaseInsensitive) != 0)
        parts.append(QStringLiteral("Stato %1").arg(m_current->status));
    return parts.join(QStringLiteral(" · "));
}

QVariantList SessionController::savedAccounts() const
{
    QVariantList list;
    for (const Account &account : m_store.accounts()) {
        QVariantMap entry;
        entry.insert(QStringLiteral("id"), account.id);
        entry.insert(QStringLiteral("name"), account.name);
        entry.insert(QStringLiteral("username"), account.username);
        entry.insert(QStringLiteral("accountType"), account.accountType);
        if (account.accountType == QStringLiteral("m3u")) {
            const QString host = QUrl(account.m3uUrl).host();
            entry.insert(QStringLiteral("host"),
                         host.isEmpty() ? QStringLiteral("Playlist M3U") : host);
        } else {
            entry.insert(QStringLiteral("host"), account.host);
        }
        list.append(entry);
    }
    return list;
}

void SessionController::setBusy(bool busy)
{
    if (m_busy == busy)
        return;
    m_busy = busy;
    emit stateChanged();
}

void SessionController::setError(const QString &message)
{
    m_errorMessage = message;
    emit stateChanged();
}

void SessionController::clearError()
{
    if (!m_errorMessage.isEmpty())
        setError(QString());
}

void SessionController::loginXtream(const QString &host, const QString &username,
                                    const QString &password)
{
    if (m_busy)
        return;
    if (host.trimmed().isEmpty() || username.trimmed().isEmpty()) {
        setError(QStringLiteral("Inserisci sia l'indirizzo del server che lo username."));
        return;
    }
    setError(QString());
    m_deletedDuringLogin.clear();
    m_cancelPendingLogin = false;
    setBusy(true);
    m_client.login(host, username, password);
}

void SessionController::loginM3u(const QString &name, const QString &url)
{
    if (m_busy)
        return;
    if (url.trimmed().isEmpty()) {
        setError(QStringLiteral("Inserisci l'indirizzo URL della playlist M3U."));
        return;
    }
    setError(QString());
    m_deletedDuringLogin.clear();
    m_cancelPendingLogin = false;
    setBusy(true);
    m_m3uClient.load(url, name);
}

void SessionController::connectSaved(const QString &id)
{
    if (m_busy)
        return;
    const auto account = m_store.accountById(id);
    if (!account)
        return;

    if (!account->credentialsReadable) {
        setError(QStringLiteral(
            "Le credenziali salvate non sono leggibili su questo utente Windows. "
            "Elimina la playlist e inseriscila di nuovo."));
        return;
    }

    setError(QString());
    m_deletedDuringLogin.clear();
    m_cancelPendingLogin = false;
    setBusy(true);
    if (account->accountType == QStringLiteral("m3u"))
        m_m3uClient.load(account->m3uUrl, account->name);
    else
        m_client.login(account->host, account->username, account->password);
}

void SessionController::deleteSaved(const QString &id)
{
    const auto saved = m_store.accountById(id);
    if (!saved)
        return;
    const bool wasCurrent = m_current && m_current->id == id;
    if (!m_store.deleteAccount(id)) {
        setError(QStringLiteral(
            "Non è stato possibile eliminare la playlist salvata su questo PC. "
            "Riprova."));
        emit stateChanged();
        return;
    }
    if (m_busy) {
        // AVVISO: se il login in corso è di questa playlist, al suo
        // successo non deve ricrearla (vedi onLoginSucceeded).
        m_deletedDuringLogin.append({saved->id, saved->accountType,
                                     saved->username, saved->host,
                                     saved->m3uUrl});
    }
    if (wasCurrent) {
        m_current.reset();
        m_parsedM3u.reset();
        m_parsedM3uAccountId.clear();
        emit accountChanged();
    }
    emit stateChanged();
}

void SessionController::logout()
{
    if (m_busy)
        m_cancelPendingLogin = true;
    QString error;
    if (m_current && !m_store.deleteAccount(m_current->id)) {
        // La playlist resta salvata, ma almeno non deve ricollegarsi
        // da sola al prossimo avvio.
        m_store.clearActiveAccount();
        error = QStringLiteral(
            "Disconnessione riuscita, ma non è stato possibile rimuovere "
            "la playlist salvata da questo PC.");
    }
    m_current.reset();
    m_parsedM3u.reset();
    m_parsedM3uAccountId.clear();
    setError(error);
    emit accountChanged();
    emit stateChanged();
}

void SessionController::onM3uLoginSucceeded(const Account &account,
                                            const ParsedM3u &parsed)
{
    m_parsedM3u = parsed;
    m_parsedM3uAccountId = account.id;
    onLoginSucceeded(account);
}

void SessionController::onLoginSucceeded(const Account &account)
{
    bool deletedDuringLogin = m_cancelPendingLogin;
    const auto hostWithoutScheme = [](const QString &host) {
        const qsizetype schemeEnd = host.indexOf(QStringLiteral("://"));
        return schemeEnd >= 0 ? host.mid(schemeEnd + 3) : host;
    };
    for (const DeletedDuringLogin &deleted : m_deletedDuringLogin) {
        if (deleted.id == account.id
            || (deleted.accountType == account.accountType
                && !deleted.m3uUrl.isEmpty()
                && deleted.m3uUrl == account.m3uUrl)
            || (deleted.accountType == account.accountType
                && deleted.accountType != QStringLiteral("m3u")
                && deleted.username == account.username
                && hostWithoutScheme(deleted.host)
                       == hostWithoutScheme(account.host)))
            deletedDuringLogin = true;
    }
    m_deletedDuringLogin.clear();
    m_cancelPendingLogin = false;
    if (deletedDuringLogin) {
        m_parsedM3u.reset();
        m_parsedM3uAccountId.clear();
        setBusy(false);
        setError(QStringLiteral(
            "Playlist eliminata durante l'accesso: accesso annullato."));
        emit stateChanged();
        return;
    }
    if (account.accountType != QStringLiteral("m3u")) {
        m_parsedM3u.reset();
        m_parsedM3uAccountId.clear();
    }
    const bool saved = m_store.saveAccount(account);
    m_current = account;
    setBusy(false);
    setError(saved ? QString()
                   : QStringLiteral(
                         "Accesso riuscito, ma non è stato possibile salvare "
                         "la playlist su questo PC. Al prossimo avvio potrebbe "
                         "essere necessario inserirla di nuovo."));
    emit stateChanged();
    emit accountChanged();
    emit loginSucceeded();
}

void SessionController::onLoginFailed(const QString &message)
{
    m_deletedDuringLogin.clear();
    m_cancelPendingLogin = false;
    setBusy(false);
    setError(message);
}
