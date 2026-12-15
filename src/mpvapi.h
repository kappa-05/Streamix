#pragma once

#include <QLibrary>
#include <QString>

// Dichiarazioni minime dell'API libmpv (Blocco 4a), caricate a runtime
// con QLibrary invece di linkare l'import library del pacchetto
// mpv-dev: quella è per MinGW e MSVC non la accetta, e così Giuseppe
// non deve incollare gli header mpv completi. A runtime serve solo
// libmpv-2.dll accanto all'eseguibile (CMake la copia da
// third_party\mpv se presente); se manca, il player mostra un errore
// onesto in italiano invece di crashare.
//
// Solo i tipi e le funzioni che usiamo davvero. Le firme seguono
// include/mpv/client.h e render.h / render_gl.h di libmpv.

struct mpv_handle;
struct mpv_render_context;

enum MpvFormat {
    MPV_FORMAT_NONE = 0,
    MPV_FORMAT_STRING = 1,
    MPV_FORMAT_OSD_STRING = 2,
    MPV_FORMAT_FLAG = 3,
    MPV_FORMAT_INT64 = 4,
    MPV_FORMAT_DOUBLE = 5,
    MPV_FORMAT_NODE = 6,
    MPV_FORMAT_NODE_ARRAY = 7,
    MPV_FORMAT_NODE_MAP = 8,
    MPV_FORMAT_BYTE_ARRAY = 9
};

enum MpvEventId {
    MPV_EVENT_NONE = 0,
    MPV_EVENT_SHUTDOWN = 1,
    MPV_EVENT_LOG_MESSAGE = 2,
    MPV_EVENT_GET_PROPERTY_REPLY = 3,
    MPV_EVENT_SET_PROPERTY_REPLY = 4,
    MPV_EVENT_COMMAND_REPLY = 5,
    MPV_EVENT_START_FILE = 6,
    MPV_EVENT_END_FILE = 7,
    MPV_EVENT_FILE_LOADED = 8,
    MPV_EVENT_CLIENT_MESSAGE = 16,
    MPV_EVENT_VIDEO_RECONFIG = 17,
    MPV_EVENT_AUDIO_RECONFIG = 18,
    MPV_EVENT_SEEK = 19,
    MPV_EVENT_PLAYBACK_RESTART = 20,
    MPV_EVENT_QUEUE_OVERFLOW = 21,
    MPV_EVENT_PROPERTY_CHANGE = 22
};

enum MpvEndFileReason {
    MPV_END_FILE_REASON_EOF = 0,
    MPV_END_FILE_REASON_STOP = 2,
    MPV_END_FILE_REASON_QUIT = 3,
    MPV_END_FILE_REASON_ERROR = 4,
    MPV_END_FILE_REASON_REDIRECT = 5
};

struct mpv_event {
    int event_id;
    int error;
    unsigned long long reply_userdata;
    void *data;
};

struct mpv_event_end_file {
    int reason;
    int error;
    unsigned long long playlist_entry_id;
};

struct mpv_event_property {
    const char *name;
    int format;
    void *data;
};

// Nodo libmpv (MPV_FORMAT_NODE), per leggere track-list. Layout da
// include/mpv/client.h: union + format; liste e mappe con puntatori
// paralleli. La memoria va liberata con mpv_free_node_contents.
struct mpv_node;

struct mpv_node_list {
    int num;
    mpv_node *values;
    char **keys; // solo per le mappe, altrimenti nullptr
};

struct mpv_byte_array {
    void *data;
    unsigned long long size;
};

struct mpv_node {
    union {
        char *string;
        int flag;
        long long int64;
        double double_;
        mpv_node_list *list;
        mpv_byte_array *ba;
    } u;
    int format;
};

enum MpvRenderParamType {
    MPV_RENDER_PARAM_INVALID = 0,
    MPV_RENDER_PARAM_API_TYPE = 1,
    MPV_RENDER_PARAM_OPENGL_INIT_PARAMS = 2,
    MPV_RENDER_PARAM_OPENGL_FBO = 3,
    MPV_RENDER_PARAM_FLIP_Y = 4
};

struct mpv_render_param {
    int type;
    void *data;
};

struct mpv_opengl_init_params {
    void *(*get_proc_address)(void *ctx, const char *name);
    void *get_proc_address_ctx;
};

struct mpv_opengl_fbo {
    int fbo;
    int w;
    int h;
    int internal_format;
};

inline constexpr unsigned long long MPV_RENDER_UPDATE_FRAME = 1;

// Tabella delle funzioni libmpv risolte a runtime. load() cerca la
// libreria accanto all'eseguibile e nelle posizioni di sviluppo
// (third_party\mpv), poi nel percorso di sistema.
struct MpvApi {
    using CreateFn = mpv_handle *(*)();
    using InitializeFn = int (*)(mpv_handle *);
    using TerminateDestroyFn = void (*)(mpv_handle *);
    using SetOptionStringFn = int (*)(mpv_handle *, const char *, const char *);
    using SetPropertyFn = int (*)(mpv_handle *, const char *, int, void *);
    using SetPropertyStringFn = int (*)(mpv_handle *, const char *, const char *);
    using GetPropertyFn = int (*)(mpv_handle *, const char *, int, void *);
    using FreeFn = void (*)(void *);
    using FreeNodeContentsFn = void (*)(mpv_node *);
    using ObservePropertyFn = int (*)(mpv_handle *, unsigned long long,
                                      const char *, int);
    using CommandFn = int (*)(mpv_handle *, const char **);
    using WaitEventFn = mpv_event *(*)(mpv_handle *, double);
    using SetWakeupCallbackFn = void (*)(mpv_handle *, void (*)(void *), void *);
    using ErrorStringFn = const char *(*)(int);
    using RenderContextCreateFn = int (*)(mpv_render_context **, mpv_handle *,
                                          mpv_render_param *);
    using RenderContextSetUpdateCallbackFn = void (*)(mpv_render_context *,
                                                      void (*)(void *), void *);
    using RenderContextUpdateFn = unsigned long long (*)(mpv_render_context *);
    using RenderContextRenderFn = int (*)(mpv_render_context *, mpv_render_param *);
    using RenderContextFreeFn = void (*)(mpv_render_context *);

    CreateFn create = nullptr;
    InitializeFn initialize = nullptr;
    TerminateDestroyFn terminateDestroy = nullptr;
    SetOptionStringFn setOptionString = nullptr;
    SetPropertyFn setProperty = nullptr;
    SetPropertyStringFn setPropertyString = nullptr;
    GetPropertyFn getProperty = nullptr;
    FreeFn free = nullptr;
    FreeNodeContentsFn freeNodeContents = nullptr;
    ObservePropertyFn observeProperty = nullptr;
    CommandFn command = nullptr;
    WaitEventFn waitEvent = nullptr;
    SetWakeupCallbackFn setWakeupCallback = nullptr;
    ErrorStringFn errorString = nullptr;
    RenderContextCreateFn renderContextCreate = nullptr;
    RenderContextSetUpdateCallbackFn renderContextSetUpdateCallback = nullptr;
    RenderContextUpdateFn renderContextUpdate = nullptr;
    RenderContextRenderFn renderContextRender = nullptr;
    RenderContextFreeFn renderContextFree = nullptr;

    bool loaded() const { return m_library.isLoaded() && create != nullptr; }

    // True se la libreria è stata caricata e tutti i simboli risolti.
    // In caso di errore, errorDetail descrive il problema senza
    // percorsi completi né dati dell'utente.
    bool load(QString *errorDetail = nullptr);

private:
    QLibrary m_library;
};
