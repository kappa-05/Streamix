import QtQuick
import Streamix
import QtQuick.Controls
import QtQuick.Layouts

Item {
    id: root

    property bool shown: false
    property string meta: ""
    property string plotText: ""
    property bool favorite: false
    readonly property bool hovered: overlayMouse.containsMouse
                                    || playMouse.containsMouse
                                    || favoriteMouse.containsMouse
                                    || detailsMouse.containsMouse

    signal playClicked()
    signal favoriteClicked()
    signal detailsClicked()

    opacity: shown ? 1 : 0
    visible: opacity > 0
    Behavior on opacity { NumberAnimation { duration: 160 } }

    Rectangle {
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.bottom: parent.bottom
        height: parent.height * 0.62
        gradient: Gradient {
            GradientStop { position: 0; color: "transparent" }
            GradientStop { position: 0.35; color: Qt.rgba(0, 0, 0, 0.78) }
            GradientStop { position: 1; color: Qt.rgba(0, 0, 0, 0.97) }
        }
    }

    MouseArea {
        id: overlayMouse
        anchors.fill: parent
        hoverEnabled: true
        cursorShape: Qt.PointingHandCursor
        onClicked: root.detailsClicked()
    }

    ColumnLayout {
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.bottom: parent.bottom
        anchors.margins: 10
        spacing: 5

        Text {
            Layout.fillWidth: true
            text: root.meta
            color: Theme.onVideoSecondary
            font.pixelSize: 11
            font.weight: Font.DemiBold
            elide: Text.ElideRight
            visible: root.meta !== ""
        }

        Text {
            Layout.fillWidth: true
            text: root.plotText
            color: Theme.onVideo
            font.pixelSize: 11
            wrapMode: Text.Wrap
            maximumLineCount: 3
            elide: Text.ElideRight
            visible: root.plotText !== ""
        }

        RowLayout {
            Layout.topMargin: 2
            spacing: 6

            Rectangle {
                Layout.preferredWidth: 34
                Layout.preferredHeight: 30
                radius: Theme.radiusMd
                color: playMouse.containsMouse ? Theme.primaryHover : Theme.primary
                Accessible.role: Accessible.Button
                Accessible.name: qsTr("Riproduci")

                Icon {
                    anchors.centerIn: parent
                    name: "play"
                    size: 14
                    color: Theme.textOnPrimary
                }

                MouseArea {
                    id: playMouse
                    anchors.fill: parent
                    hoverEnabled: true
                    cursorShape: Qt.PointingHandCursor
                    ToolTip.visible: containsMouse
                    ToolTip.text: qsTr("Riproduci")
                    ToolTip.delay: 500
                    onClicked: root.playClicked()
                }
            }

            Rectangle {
                Layout.preferredWidth: 30
                Layout.preferredHeight: 30
                radius: Theme.radiusMd
                color: favoriteMouse.containsMouse
                       ? Qt.rgba(1, 1, 1, 0.28) : Qt.rgba(1, 1, 1, 0.18)
                border.width: 1
                border.color: Qt.rgba(1, 1, 1, 0.25)
                Accessible.role: Accessible.Button
                Accessible.name: root.favorite
                                 ? qsTr("Rimuovi dai preferiti")
                                 : qsTr("Aggiungi ai preferiti")

                Icon {
                    anchors.centerIn: parent
                    name: root.favorite ? "star" : "star-outline"
                    size: 15
                    color: root.favorite ? Theme.accentAmber : Theme.onVideo
                }

                MouseArea {
                    id: favoriteMouse
                    anchors.fill: parent
                    hoverEnabled: true
                    cursorShape: Qt.PointingHandCursor
                    ToolTip.visible: containsMouse
                    ToolTip.text: qsTr("Preferiti")
                    ToolTip.delay: 500
                    onClicked: root.favoriteClicked()
                }
            }

            Rectangle {
                Layout.preferredWidth: 30
                Layout.preferredHeight: 30
                radius: Theme.radiusMd
                color: detailsMouse.containsMouse
                       ? Qt.rgba(1, 1, 1, 0.28) : Qt.rgba(1, 1, 1, 0.18)
                border.width: 1
                border.color: Qt.rgba(1, 1, 1, 0.25)
                Accessible.role: Accessible.Button
                Accessible.name: qsTr("Dettagli")

                Icon {
                    anchors.centerIn: parent
                    name: "ellipsis-vertical"
                    size: 16
                    color: Theme.onVideo
                }

                MouseArea {
                    id: detailsMouse
                    anchors.fill: parent
                    hoverEnabled: true
                    cursorShape: Qt.PointingHandCursor
                    ToolTip.visible: containsMouse
                    ToolTip.text: qsTr("Dettagli")
                    ToolTip.delay: 500
                    onClicked: root.detailsClicked()
                }
            }
        }
    }
}
