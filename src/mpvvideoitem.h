#pragma once

#include "playercontroller.h"

#include <QQuickFramebufferObject>

// Superficie video libmpv nella scena QML (Blocco 4a): mpv renderizza
// con la render API OpenGL (vo=libmpv) in un framebuffer Qt Quick,
// così i controlli QML restano in sovrimpressione sopra il video,
// nella stessa finestra. Niente finestra nativa separata (wid).
//
// Registrato in main.cpp come StreamixPlayer.MpvVideoItem.
class MpvVideoItem : public QQuickFramebufferObject {
    Q_OBJECT
    Q_PROPERTY(PlayerController *controller READ controller WRITE setController
                   NOTIFY controllerChanged)

public:
    explicit MpvVideoItem(QQuickItem *parent = nullptr);

    PlayerController *controller() const { return m_controller; }
    void setController(PlayerController *controller);

    Renderer *createRenderer() const override;

signals:
    void controllerChanged();

private:
    PlayerController *m_controller = nullptr;
};
