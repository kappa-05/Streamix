pragma Singleton

import QtQuick
import QtCore

Item {
    id: theme
    visible: false

    Settings {
        id: appearance
        category: "appearance"
        property string themeMode: "dark"
        property string accent: "white"
        property real gridScale: 1.0
    }

    property alias themeMode: appearance.themeMode
    property alias accent: appearance.accent
    property alias gridScale: appearance.gridScale

    readonly property bool systemDark:
        Qt.styleHints.colorScheme !== Qt.ColorScheme.Light
    readonly property bool dark: themeMode === "light" ? false
                                 : themeMode === "system" ? systemDark : true

    readonly property var accentColors: ({
        "white": dark ? "#ffffff" : "#111114",
        "blue": "#2f7cf6",
        "green": "#1faa6b",
        "violet": "#8b5cf6",
        "orange": "#f07d1a",
        "red": "#e5484d"
    })

    function setGridScale(value) {
        if (!Number.isFinite(value))
            value = 1.0;
        gridScale = Math.max(0.8, Math.min(1.4, Math.round(value * 10) / 10));
    }
    function zoomIn() { setGridScale(gridScale + 0.1); }
    function zoomOut() { setGridScale(gridScale - 0.1); }

    property real wheelAccumulator: 0
    Timer {
        id: wheelResetTimer
        interval: 400
        onTriggered: theme.wheelAccumulator = 0
    }
    function zoomByWheel(angleDeltaY, pixelDeltaY) {
        var delta = angleDeltaY !== 0 ? angleDeltaY : pixelDeltaY * 3;
        if (delta === 0)
            return;
        if ((delta > 0) !== (wheelAccumulator > 0))
            wheelAccumulator = 0;
        wheelAccumulator += delta;
        while (wheelAccumulator >= 120) {
            zoomIn();
            wheelAccumulator -= 120;
        }
        while (wheelAccumulator <= -120) {
            zoomOut();
            wheelAccumulator += 120;
        }
        wheelResetTimer.restart();
    }

    Component.onCompleted: setGridScale(gridScale)

    readonly property color background: dark ? "#000000" : "#f4f4f6"
    readonly property color backgroundSecondary: dark ? "#0a0a0c" : "#ececf0"
    readonly property color card: dark ? "#1c1c1e" : "#ffffff"
    readonly property color cardHover: dark ? "#2c2c2e" : "#f0f0f3"
    readonly property color surface: dark ? "#1c1c1e" : "#ffffff"
    readonly property color surfaceElevated: dark ? "#2c2c2e" : "#e4e4ea"
    readonly property color modalCard: dark ? "#161618" : "#ffffff"
    readonly property color overlay: Qt.rgba(0, 0, 0, dark ? 0.78 : 0.45)
    readonly property color modalOverlay: Qt.rgba(0, 0, 0, dark ? 0.90 : 0.55)

    readonly property color glass: dark ? Qt.rgba(22 / 255, 22 / 255, 24 / 255, 0.72)
                                        : Qt.rgba(1, 1, 1, 0.82)
    readonly property color glassButton: dark ? Qt.rgba(1, 1, 1, 0.18)
                                              : Qt.rgba(0, 0, 0, 0.08)
    readonly property color glassButtonHover: dark ? Qt.rgba(1, 1, 1, 0.28)
                                                   : Qt.rgba(0, 0, 0, 0.14)
    readonly property color hoverOverlay: dark ? Qt.rgba(1, 1, 1, 0.06)
                                               : Qt.rgba(0, 0, 0, 0.05)
    readonly property color rowAlt: dark ? Qt.rgba(1, 1, 1, 0.03)
                                         : Qt.rgba(0, 0, 0, 0.03)

    readonly property color border: dark ? Qt.rgba(1, 1, 1, 0.12)
                                         : Qt.rgba(0, 0, 0, 0.12)
    readonly property color borderCard: dark ? Qt.rgba(1, 1, 1, 0.18)
                                             : Qt.rgba(0, 0, 0, 0.16)
    readonly property color borderHighlight: dark ? Qt.rgba(1, 1, 1, 0.25)
                                                  : Qt.rgba(0, 0, 0, 0.28)
    readonly property color borderActive: primary

    readonly property color primary: accentColors[accent] !== undefined
                                     ? accentColors[accent] : accentColors.white
    readonly property color textOnPrimary:
        accent === "white" ? (dark ? "#000000" : "#ffffff")
        : accent === "violet" ? "#000000" : "#111114"
    readonly property color primaryHover: Qt.lighter(primary, dark ? 1.18 : 1.12)
    readonly property color primaryMuted: Qt.rgba(primary.r, primary.g, primary.b, 0.16)

    readonly property color secondary: dark ? "#a1a1a6" : "#5c5c66"

    readonly property color accentGreen: "#42c98a"
    readonly property color accentAmber: "#e9b85b"
    readonly property color accentRed: "#fa2d48"
    readonly property color liveRed: "#fa2d48"

    readonly property color textPrimary: dark ? "#f5f5f7" : "#17171b"
    readonly property color textSecondary: dark ? "#a1a1a6" : "#55555f"
    readonly property color textMuted: dark ? "#77777d" : "#767680"
    readonly property color textFaint: dark ? "#6e6e73" : "#8a8a94"
    readonly property color textDisabled: dark ? "#505055" : "#a8a8b2"

    readonly property color onVideo: "#f5f5f7"
    readonly property color onVideoSecondary: "#c9c9cf"
    readonly property color onVideoMuted: "#a1a1a6"

    readonly property int radiusSm: 4
    readonly property int radiusMd: 6
    readonly property int radiusLg: 8
}
