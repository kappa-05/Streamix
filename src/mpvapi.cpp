#include "mpvapi.h"

#include <QCoreApplication>
#include <QDir>
#include <QFileInfo>

namespace {

QStringList candidatePaths()
{
    // AVVISO: libmpv si carica solo dalla cartella dell'app (accanto
    // all'eseguibile o in third_party/mpv sotto di essa): niente
    // cartelle genitore e niente override da variabile d'ambiente,
    // o una DLL piantata altrove verrebbe eseguita al posto di
    // quella vera. In sviluppo CMake copia la DLL accanto all'exe.
    const QString appDir = QCoreApplication::applicationDirPath();
#if defined(Q_OS_WIN)
    const QString fileName = QStringLiteral("libmpv-2.dll");
#else
    const QString fileName = QStringLiteral("libmpv.so.2");
#endif
    QStringList paths = {
        QDir::cleanPath(appDir + QLatin1Char('/') + fileName),
        QDir::cleanPath(appDir + QStringLiteral("/third_party/mpv/")
                        + fileName),
    };
#if !defined(Q_OS_WIN)
    paths.append(QStringLiteral("libmpv.so.2"));
#endif
    return paths;
}

template <typename Fn>
bool resolve(QLibrary &library, const char *name, Fn &fn)
{
    fn = reinterpret_cast<Fn>(library.resolve(name));
    return fn != nullptr;
}

}

bool MpvApi::load(QString *errorDetail)
{
    if (loaded())
        return true;

    QString lastError;
    for (const QString &path : candidatePaths()) {
        if (path.contains(QLatin1Char('/')) && !QFileInfo::exists(path))
            continue;
        m_library.setFileName(path);
        if (!m_library.load()) {
            lastError = m_library.errorString();
            continue;
        }
        const bool ok =
            resolve(m_library, "mpv_create", create)
            && resolve(m_library, "mpv_initialize", initialize)
            && resolve(m_library, "mpv_terminate_destroy", terminateDestroy)
            && resolve(m_library, "mpv_set_option_string", setOptionString)
            && resolve(m_library, "mpv_set_property", setProperty)
            && resolve(m_library, "mpv_set_property_string", setPropertyString)
            && resolve(m_library, "mpv_get_property", getProperty)
            && resolve(m_library, "mpv_free", free)
            && resolve(m_library, "mpv_free_node_contents", freeNodeContents)
            && resolve(m_library, "mpv_observe_property", observeProperty)
            && resolve(m_library, "mpv_command", command)
            && resolve(m_library, "mpv_wait_event", waitEvent)
            && resolve(m_library, "mpv_set_wakeup_callback", setWakeupCallback)
            && resolve(m_library, "mpv_error_string", errorString)
            && resolve(m_library, "mpv_render_context_create",
                       renderContextCreate)
            && resolve(m_library, "mpv_render_context_set_update_callback",
                       renderContextSetUpdateCallback)
            && resolve(m_library, "mpv_render_context_update",
                       renderContextUpdate)
            && resolve(m_library, "mpv_render_context_render",
                       renderContextRender)
            && resolve(m_library, "mpv_render_context_free", renderContextFree);
        if (ok)
            return true;
        lastError = QStringLiteral("simboli libmpv mancanti");
        create = nullptr;
        initialize = nullptr;
        terminateDestroy = nullptr;
        setOptionString = nullptr;
        setProperty = nullptr;
        setPropertyString = nullptr;
        getProperty = nullptr;
        free = nullptr;
        freeNodeContents = nullptr;
        observeProperty = nullptr;
        command = nullptr;
        waitEvent = nullptr;
        setWakeupCallback = nullptr;
        errorString = nullptr;
        renderContextCreate = nullptr;
        renderContextSetUpdateCallback = nullptr;
        renderContextUpdate = nullptr;
        renderContextRender = nullptr;
        renderContextFree = nullptr;
        m_library.unload();
    }
    if (errorDetail)
        *errorDetail = lastError;
    return false;
}
