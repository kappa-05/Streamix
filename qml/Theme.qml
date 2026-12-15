pragma Singleton

import QtQuick

QtObject {
    readonly property color background: "#000000"
    readonly property color backgroundSecondary: "#0a0a0c"
    readonly property color card: "#1c1c1e"
    readonly property color cardHover: "#2c2c2e"
    readonly property color surface: "#1c1c1e"
    readonly property color surfaceElevated: "#2c2c2e"
    readonly property color overlay: Qt.rgba(0, 0, 0, 0.78)
    readonly property color modalOverlay: Qt.rgba(0, 0, 0, 0.90)

    readonly property color glass: Qt.rgba(22 / 255, 22 / 255, 24 / 255, 0.72)
    readonly property color glassButton: Qt.rgba(1, 1, 1, 0.18)
    readonly property color glassButtonHover: Qt.rgba(1, 1, 1, 0.28)

    readonly property color border: Qt.rgba(1, 1, 1, 0.12)
    readonly property color borderCard: Qt.rgba(1, 1, 1, 0.18)
    readonly property color borderHighlight: Qt.rgba(1, 1, 1, 0.25)
    readonly property color borderActive: "#ffffff"

    readonly property color primary: "#ffffff"
    readonly property color textOnPrimary: "#000000"
    readonly property color primaryHover: "#e5e5e7"
    readonly property color primaryMuted: Qt.rgba(1, 1, 1, 0.14)

    readonly property color secondary: "#a1a1a6"

    readonly property color accentGreen: "#42c98a"
    readonly property color accentAmber: "#e9b85b"
    readonly property color accentRed: "#fa2d48"
    readonly property color liveRed: "#fa2d48"

    readonly property color textPrimary: "#f5f5f7"
    readonly property color textSecondary: "#a1a1a6"
    readonly property color textMuted: "#77777d"
    readonly property color textFaint: "#6e6e73"
    readonly property color textDisabled: "#505055"

    readonly property int radiusSm: 4
    readonly property int radiusMd: 6
    readonly property int radiusLg: 8
}
