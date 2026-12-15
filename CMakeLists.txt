cmake_minimum_required(VERSION 3.25)

project(Streamix
    VERSION 1.0.0
    DESCRIPTION "Streamix - app nativa Windows"
    LANGUAGES CXX
)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

find_package(Qt6 REQUIRED COMPONENTS Quick QuickControls2 Network OpenGL)

qt_standard_project_setup()

# I file QML stanno nella sottocartella qml/: senza questa policy Qt
# non genera il qmldir extra nelle risorse e l'app installata non
# trova il modulo Streamix (in Qt Creator si avvia lo stesso grazie
# al percorso di import della cartella di build).
qt_policy(SET QTP0004 NEW)

# Versione unica (Blocco 8c): project(... VERSION ...) qui sopra è la
# sola fonte. Da qui arrivano versione applicazione, User-Agent,
# metadati dell'eseguibile Windows e nome dell'installer.
configure_file(src/appversion.h.in
    "${CMAKE_CURRENT_BINARY_DIR}/appversion.h" @ONLY)

qt_add_executable(Streamix
    src/main.cpp
    src/account.h
    src/credentialvault.h
    src/credentialvault.cpp
    src/accountstore.h
    src/accountstore.cpp
    src/xtreamclient.h
    src/xtreamclient.cpp
    src/sessioncontroller.h
    src/sessioncontroller.cpp
    src/catalogcontroller.h
    src/catalogcontroller.cpp
    src/m3uclient.h
    src/m3uclient.cpp
    src/playbacktypes.h
    src/historystore.h
    src/historystore.cpp
    src/detailcontroller.h
    src/detailcontroller.cpp
    src/epgcontroller.h
    src/epgcontroller.cpp
    src/favoritesstore.h
    src/favoritesstore.cpp
    src/librarycontroller.h
    src/librarycontroller.cpp
    src/searchcontroller.h
    src/searchcontroller.cpp
    src/mpvapi.h
    src/mpvapi.cpp
    src/playercontroller.h
    src/playercontroller.cpp
    src/mpvvideoitem.h
    src/mpvvideoitem.cpp
)

set_source_files_properties(qml/Theme.qml PROPERTIES
    QT_QML_SINGLETON_TYPE TRUE
)

qt_add_qml_module(Streamix
    URI Streamix
    VERSION 1.0
    QML_FILES
        qml/Main.qml
        qml/Theme.qml
        qml/Icon.qml
        qml/Header.qml
        qml/LoginModal.qml
        qml/CatalogView.qml
        qml/PlayerView.qml
        qml/DetailView.qml
        qml/EpgGuideView.qml
        qml/EpgModal.qml
        qml/EpgProgramList.qml
        qml/HomeView.qml
        qml/FavoritesView.qml
        qml/ContinueWatchingRow.qml
        qml/SearchView.qml
        qml/SettingsView.qml
        qml/ShortcutsModal.qml
        qml/DiagnosticsModal.qml
    RESOURCES
        assets/logo.png
        assets/fonts/Ionicons.ttf
)

target_link_libraries(Streamix
    PRIVATE
        Qt6::Quick
        Qt6::QuickControls2
        Qt6::Network
        Qt6::OpenGL
)

# appversion.h generato nella cartella di build.
target_include_directories(Streamix PRIVATE "${CMAKE_CURRENT_BINARY_DIR}")

if(WIN32)
    # Cassaforte credenziali Windows (DPAPI: CryptProtectData).
    target_link_libraries(Streamix PRIVATE crypt32)

    # Icona e metadati dell'eseguibile (Blocco 8c), solo Windows:
    # il file .rc viene generato con versione e percorso icona.
    configure_file(windows/Streamix.rc.in
        "${CMAKE_CURRENT_BINARY_DIR}/Streamix.rc" @ONLY)
    target_sources(Streamix PRIVATE
        "${CMAKE_CURRENT_BINARY_DIR}/Streamix.rc")
endif()

set_target_properties(Streamix PROPERTIES
    WIN32_EXECUTABLE TRUE
    MACOSX_BUNDLE TRUE
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/bin"
)

include(GNUInstallDirs)

# libmpv (Blocco 4a): caricata a runtime, niente import library.
# Se il pacchetto mpv-dev è estratto in third_party\mpv, la DLL viene
# copiata accanto all'eseguibile a ogni build; se manca, l'app si
# avvia comunque e il player mostra un errore onesto.
if(WIN32 AND EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/third_party/mpv/libmpv-2.dll")
    add_custom_command(TARGET Streamix POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
            "${CMAKE_CURRENT_SOURCE_DIR}/third_party/mpv/libmpv-2.dll"
            "$<TARGET_FILE_DIR:Streamix>/libmpv-2.dll"
    )
    install(FILES "${CMAKE_CURRENT_SOURCE_DIR}/third_party/mpv/libmpv-2.dll"
        DESTINATION ${CMAKE_INSTALL_BINDIR})
endif()

install(TARGETS Streamix
    BUNDLE DESTINATION .
    RUNTIME DESTINATION ${CMAKE_INSTALL_BINDIR}
)

# Documenti e licenze accanto all'eseguibile installato (Blocco 8c).
# L'installer vero è Inno Setup (installer/Streamix.iss) alimentato
# dallo staging di scripts/package-windows.ps1; queste regole tengono
# coerente anche un eventuale "cmake --install".
install(FILES README.md DESTINATION ${CMAKE_INSTALL_BINDIR})
install(DIRECTORY licenses DESTINATION ${CMAKE_INSTALL_BINDIR})
