#include "mpvvideoitem.h"

#include <QOpenGLContext>
#include <QOpenGLFramebufferObject>
#include <QOpenGLFunctions>
#include <QQuickWindow>

namespace {

void *getProcAddress(void *ctx, const char *name)
{
    Q_UNUSED(ctx);
    QOpenGLContext *gl = QOpenGLContext::currentContext();
    if (!gl)
        return nullptr;
    return reinterpret_cast<void *>(gl->getProcAddress(QByteArray(name)));
}

class MpvRenderer : public QQuickFramebufferObject::Renderer {
public:
    ~MpvRenderer() override
    {
        if (m_renderContext && m_api) {
            m_api->renderContextSetUpdateCallback(m_renderContext, nullptr,
                                                  nullptr);
            m_api->renderContextFree(m_renderContext);
            m_renderContext = nullptr;
        }
    }

    void synchronize(QQuickFramebufferObject *item) override
    {
        auto *videoItem = static_cast<MpvVideoItem *>(item);
        PlayerController *controller = videoItem->controller();
        m_item = videoItem;
        m_window = videoItem->window();
        if (!controller)
            return;
        const MpvApi *previousApi = m_api;
        m_api = controller->mpvApi();
        mpv_handle *handle = controller->mpvHandle();
        if (m_renderContext && handle != m_handle) {
            const MpvApi *freeApi = previousApi ? previousApi : m_api;
            if (freeApi) {
                freeApi->renderContextSetUpdateCallback(m_renderContext,
                                                        nullptr, nullptr);
                freeApi->renderContextFree(m_renderContext);
            }
            m_renderContext = nullptr;
            m_failureNotified = false;
        }
        if (m_renderContext || !m_api || !handle)
            return;
        m_handle = handle;

        mpv_opengl_init_params glParams{&getProcAddress, nullptr};
        const char *apiType = "opengl";
        mpv_render_param params[] = {
            {MPV_RENDER_PARAM_API_TYPE, const_cast<char *>(apiType)},
            {MPV_RENDER_PARAM_OPENGL_INIT_PARAMS, &glParams},
            {MPV_RENDER_PARAM_INVALID, nullptr},
        };
        if (m_api->renderContextCreate(&m_renderContext, handle, params) < 0) {
            m_renderContext = nullptr;
            m_handle = nullptr;
            if (!m_failureNotified) {
                m_failureNotified = true;
                QMetaObject::invokeMethod(controller,
                                          &PlayerController::setRenderContextFailed,
                                          Qt::QueuedConnection);
            }
            return;
        }
        m_failureNotified = false;
        QMetaObject::invokeMethod(controller,
                                  &PlayerController::setRenderContextReady,
                                  Qt::QueuedConnection);
        m_api->renderContextSetUpdateCallback(
            m_renderContext,
            [](void *ctx) {
                auto *target = static_cast<MpvVideoItem *>(ctx);
                QMetaObject::invokeMethod(target, "update", Qt::QueuedConnection);
            },
            m_item);
    }

    QOpenGLFramebufferObject *createFramebufferObject(const QSize &size) override
    {
        return new QOpenGLFramebufferObject(size);
    }

    void render() override
    {
        if (!m_renderContext || !m_api) {
            if (QOpenGLContext *gl = QOpenGLContext::currentContext()) {
                QOpenGLFunctions *f = gl->functions();
                f->glClearColor(0.0f, 0.0f, 0.0f, 1.0f);
                f->glClear(GL_COLOR_BUFFER_BIT);
            }
            return;
        }
        if (!(m_api->renderContextUpdate(m_renderContext)
              & MPV_RENDER_UPDATE_FRAME)) {
            return;
        }
        QOpenGLFramebufferObject *fbo = framebufferObject();
        mpv_opengl_fbo mpFbo{static_cast<int>(fbo->handle()), fbo->width(),
                             fbo->height(), 0};
        // Qt 6 (RHI) ribalta già i FBO OpenGL in presentazione:
        // servono entrambi i ribaltamenti (flipY qui e
        // mirrorVertically sull'item) perché si annullino e il
        // video risulti dritto. Verificato con frame di prova.
        int flipY = 1;
        mpv_render_param params[] = {
            {MPV_RENDER_PARAM_OPENGL_FBO, &mpFbo},
            {MPV_RENDER_PARAM_FLIP_Y, &flipY},
            {MPV_RENDER_PARAM_INVALID, nullptr},
        };
        // Niente begin/endExternalCommands qui: Qt avvolge già la
        // render() del QQuickFramebufferObject in quella coppia, e
        // annidarla fa scattare un assert RHI a ogni frame (visto su
        // Windows in Debug, 2026-12-14).
        m_api->renderContextRender(m_renderContext, params);
    }

private:
    MpvVideoItem *m_item = nullptr;
    QQuickWindow *m_window = nullptr;
    const MpvApi *m_api = nullptr;
    mpv_handle *m_handle = nullptr;
    mpv_render_context *m_renderContext = nullptr;
    bool m_failureNotified = false;
};

}

MpvVideoItem::MpvVideoItem(QQuickItem *parent)
    : QQuickFramebufferObject(parent)
{
    // Vedi il commento su flipY nel renderer: entrambi i
    // ribaltamenti, o il video è capovolto.
    setMirrorVertically(true);
}

void MpvVideoItem::setController(PlayerController *controller)
{
    if (m_controller == controller)
        return;
    if (m_controller)
        disconnect(m_controller, nullptr, this, nullptr);
    m_controller = controller;
    if (m_controller) {
        connect(m_controller, &PlayerController::stateChanged, this,
                [this]() { update(); });
    }
    emit controllerChanged();
    update();
}

QQuickFramebufferObject::Renderer *MpvVideoItem::createRenderer() const
{
    return new MpvRenderer;
}
