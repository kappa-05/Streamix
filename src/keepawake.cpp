#include "keepawake.h"

#include <QtGlobal>

#ifdef Q_OS_WIN
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#endif

KeepAwake::~KeepAwake()
{
    setActive(false);
}

void KeepAwake::setActive(bool active)
{
    if (m_active == active)
        return;
#ifdef Q_OS_WIN
    if (active) {
        if (SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED
                                    | ES_DISPLAY_REQUIRED)
            == 0)
            return;
    } else if (SetThreadExecutionState(ES_CONTINUOUS) == 0
               && SetThreadExecutionState(ES_CONTINUOUS) == 0) {
        return;
    }
#endif
    m_active = active;
}
