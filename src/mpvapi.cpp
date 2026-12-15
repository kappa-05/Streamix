#include "mpvapi.h"

#include <QCoreApplication>
#include <QDir>
#include <QFileInfo>

namespace {

// Posizioni cercate, in ordine: accanto all'eseguibile (installazione
// e copia post-build di CMake), poi third_party\mpv risalendo dalla
// cartella di build di Qt Creator
// (build\<kit>\bin\Streamix.exe -> ..\..\..\third_party\mpv).
QStringList candidatePaths()
{
    QStringList paths;
    const QString overridePath =
        qEnvironmentVariable("STREAMIX_LIBMPV_PATH"); // solo sviluppo/test
    if (!overridePath.isEmpty())
        paths.append(overridePath);

    const QString appDir = QCoreApplication::applicationDirPath();
#if defined(Q_OS_WIN)
    const QString fileName = QStringLiteral("libmpv-2.dll");
#else
    const QString fileName = QStringLiteral("libmpv.so.2");
#endif
    const QStringList relativeDirs = {
        QString(),
        QStringLiteral("third_party/mpv"),
        QStringLiteral("../third_party/mpv"),
        QStringLiteral("../../third_party/mpv"),
        QStringLiteral("../../../third_party/mpv"),
    };
    for (const QString &dir : relativeDirs) {
        paths.append(QDir::cleanPath(appDir + QLatin1Char('/') + dir
                                     + QLatin1Char('/') + fileName));
    }
#if !defined(Q_OS_WIN)
    paths.append(QStringLiteral("libmpv.so.2"));
    paths.append(QStringLiteral("libmpv.so"));
#endif
    return paths;
}

template <typename Fn>
bool resolve(QLibrary &library, const char *name, Fn &fn)
{
    fn = reinterpret_cast<Fn>(library.resolve(name));
    return fn != nullptr;
}

} // namespace

bool MpvApi::load(QString *errorDetail)
{
    if (loaded())
        return true;

    QString lastError;
    for (const QString &path : candidatePaths()) {
        // I percorsi espliciti devono esistere; il nome nudo lo cerca
        // il loader di sistema.
        if (path.contains(QLatin1Char('/')) && !QFileInfo::exists(path))
            continue;
        m_library.setFileName(path);
        if (m_library.load())
            break;
        lastError = m_library.errorString();
    }
    if (!m_library.isLoaded()) {
        if (errorDetail)
            *errorDetail = lastError;
        return false;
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
        && resolve(m_library, "mpv_render_context_create", renderContextCreate)
        && resolve(m_library, "mpv_render_context_set_update_callback",
                   renderContextSetUpdateCallback)
        && resolve(m_library, "mpv_render_context_update", renderContextUpdate)
        && resolve(m_library, "mpv_render_context_render", renderContextRender)
        && resolve(m_library, "mpv_render_context_free", renderContextFree);
    if (!ok) {
        if (errorDetail)
            *errorDetail = QStringLiteral("simboli libmpv mancanti");
        m_library.unload();
        create = nullptr;
        return false;
    }
    return true;
}
