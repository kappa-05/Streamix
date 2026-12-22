#pragma once

// Previene standby del sistema e spegnimento dello schermo solo
// mentre un contenuto sta davvero riproducendo. Su Windows usa
// SetThreadExecutionState, che vale per il thread chiamante: tutte
// le chiamate devono arrivare dallo stesso thread (quello GUI).
// Fuori da Windows è un no-op.
class KeepAwake {
public:
    KeepAwake() = default;
    ~KeepAwake();

    KeepAwake(const KeepAwake &) = delete;
    KeepAwake &operator=(const KeepAwake &) = delete;

    static bool shouldKeepAwake(bool open, bool started, bool paused,
                                bool hasError)
    {
        return open && started && !paused && !hasError;
    }

    void setActive(bool active);
    bool active() const { return m_active; }

private:
    bool m_active = false;
};
