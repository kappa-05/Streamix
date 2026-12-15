#pragma once

#include "playercontroller.h"

#include <QQuickFramebufferObject>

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
