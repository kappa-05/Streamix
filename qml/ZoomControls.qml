import QtQuick
import Streamix
import QtQuick.Controls
import QtQuick.Layouts

Rectangle {
    id: root

    width: row.implicitWidth + 8
    height: 32
    radius: Theme.radiusMd
    color: Theme.glass
    border.width: 1
    border.color: Theme.border

    RowLayout {
        id: row
        anchors.centerIn: parent
        spacing: 2

        Rectangle {
            Layout.preferredWidth: 28
            Layout.preferredHeight: 24
            radius: Theme.radiusSm
            color: minusHover.containsMouse ? Theme.glassButtonHover : "transparent"
            opacity: Theme.gridScale > 0.8 ? 1 : 0.35

            Text {
                anchors.centerIn: parent
                text: "−"
                color: Theme.textPrimary
                font.pixelSize: 16
                font.weight: Font.Bold
            }
            MouseArea {
                id: minusHover
                anchors.fill: parent
                hoverEnabled: true
                cursorShape: Qt.PointingHandCursor
                onClicked: Theme.zoomOut()
                ToolTip.visible: containsMouse
                ToolTip.text: qsTr("Card più piccole (Ctrl+rotella)")
                ToolTip.delay: 600
            }
        }

        Text {
            Layout.preferredWidth: 38
            horizontalAlignment: Text.AlignHCenter
            text: Math.round(Theme.gridScale * 100) + "%"
            color: Theme.textSecondary
            font.pixelSize: 11
            font.weight: Font.DemiBold
        }

        Rectangle {
            Layout.preferredWidth: 28
            Layout.preferredHeight: 24
            radius: Theme.radiusSm
            color: plusHover.containsMouse ? Theme.glassButtonHover : "transparent"
            opacity: Theme.gridScale < 1.4 ? 1 : 0.35

            Text {
                anchors.centerIn: parent
                text: "+"
                color: Theme.textPrimary
                font.pixelSize: 15
                font.weight: Font.Bold
            }
            MouseArea {
                id: plusHover
                anchors.fill: parent
                hoverEnabled: true
                cursorShape: Qt.PointingHandCursor
                onClicked: Theme.zoomIn()
                ToolTip.visible: containsMouse
                ToolTip.text: qsTr("Card più grandi (Ctrl+rotella)")
                ToolTip.delay: 600
            }
        }
    }
}
