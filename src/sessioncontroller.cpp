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

    // Avvio come la web app: account salvato = si entra diretti.
    // Se le credenziali non sono leggibili su questo utente Windows
    // (dati copiati da un altro PC) non si entra: la modale chiede di
    // reinserirle.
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
    // Come la card web: username, altrimenti nome playlist.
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
    // Dati reali del provider Xtream (scadenza, stato, connessioni,
    // prova): righe composte solo con ciò che il provider ha dato.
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
        parts.append(QStringLiteral("Connessioni %1/%2").arg(active, max));
    else if (!max.isEmpty())
        parts.append(QStringLiteral("Connessioni max %1").arg(max));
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
            // L'URL M3U può contenere credenziali: si mostra solo l'host.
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
    setBusy(true);
    // Riconnessione con riverifica, come "Apri" della web app: per
    // M3U si riscarica la playlist, per Xtream si rifà il login.
    if (account->accountType == QStringLiteral("m3u"))
        m_m3uClient.load(account->m3uUrl, account->name);
    else
        m_client.login(account->host, account->username, account->password);
}

void SessionController::deleteSaved(const QString &id)
{
    const bool wasCurrent = m_current && m_current->id == id;
    m_store.deleteAccount(id);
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
    if (m_current)
        m_store.deleteAccount(m_current->id);
    m_current.reset();
    m_parsedM3u.reset();
    m_parsedM3uAccountId.clear();
    setError(QString());
    emit accountChanged();
    emit stateChanged();
}

void SessionController::onM3uLoginSucceeded(const Account &account,
                                            const ParsedM3u &parsed)
{
    // La playlist è già scaricata: i cataloghi la ricevono da qui,
    // senza un secondo download.
    m_parsedM3u = parsed;
    m_parsedM3uAccountId = account.id;
    onLoginSucceeded(account);
}

void SessionController::onLoginSucceeded(const Account &account)
{
    if (account.accountType != QStringLiteral("m3u")) {
        m_parsedM3u.reset();
        m_parsedM3uAccountId.clear();
    }
    // Come la web app: salvataggio e account attivo, poi si entra.
    // Se la scrittura fallisce la sessione resta valida fino alla
    // chiusura, ma al riavvio andrà reinserita.
    m_store.saveAccount(account);
    m_current = account;
    setBusy(false);
    setError(QString());
    emit stateChanged();
    emit accountChanged();
    emit loginSucceeded();
}

void SessionController::onLoginFailed(const QString &message)
{
    setBusy(false);
    setError(message);
}
