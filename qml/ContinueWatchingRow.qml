import QtQuick
import Streamix
import QtQuick.Controls
import QtQuick.Layouts

// Riga "Continua a guardare" (Blocco 6), come ContinueWatchingRow web:
// card 220 con poster, badge tipo/stagione, X rimozione, play centrale,
// barra progresso (min 5%), titolo, "Mancano {durata}"/serie e %.
// filter: "all" (Home, max 12) | "vod" | "series" (in cima ai tab).
ColumnLayout {
    id: root

    property string filter: "all"
    readonly property var rowModel: filter === "vod" ? Library.vodHistoryModel
                                    : filter === "series" ? Library.seriesHistoryModel
                                                          : Library.historyModel
    readonly property int count: rowModel.count

    spacing: 0
    visible: count > 0

    RowLayout {
        Layout.fillWidth: true
        Layout.leftMargin: 16
        Layout.rightMargin: 16
        Layout.bottomMargin: 12
        spacing: 8

        Rectangle {
            Layout.preferredWidth: 28
            Layout.preferredHeight: 28
            radius: 8
            color: Theme.primaryMuted

            Icon {
                anchors.centerIn: parent
                name: "time"
                size: 18
                color: Theme.primary
            }
        }

        Text {
            text: qsTr("Continua a guardare")
            color: Theme.textPrimary
            font.pixelSize: 20
            font.weight: Font.Bold
        }

        Rectangle {
            Layout.preferredWidth: countText.implicitWidth + 16
            Layout.preferredHeight: countText.implicitHeight + 4
            radius: 12
            color: Theme.primaryMuted

            Text {
                id: countText
                anchors.centerIn: parent
                text: root.count
                color: Theme.textSecondary
                font.pixelSize: 12
                font.weight: Font.DemiBold
            }
        }

        Item { Layout.fillWidth: true }
    }

    ListView {
        id: list
        Layout.fillWidth: true
        Layout.preferredHeight: 124 + 52
        orientation: ListView.Horizontal
        spacing: 12
        clip: true
        model: root.rowModel
        boundsBehavior: Flickable.StopAtBounds
        leftMargin: 12
        rightMargin: 12
        ScrollBar.horizontal: ScrollBar { policy: ScrollBar.AsNeeded }

        delegate: Rectangle {
            required property int index
            required property string title
            required property string subtitle
            required property string iconUrl
            required property string badgeText
            required property int percent
            required property int progressPercent

            width: 220
            height: 124 + 52
            radius: Theme.radiusMd
            color: Theme.card
            border.width: 1
            border.color: cardHover.containsMouse ? Theme.borderActive : Theme.border
            clip: true

            ColumnLayout {
                anchors.fill: parent
                spacing: 0

                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 124
                    color: Theme.surface
                    clip: true

                    Image {
                        anchors.fill: parent
                        source: iconUrl
                        fillMode: Image.PreserveAspectCrop
                        asynchronous: true
                        cache: true
                        sourceSize.width: 440
                        visible: status === Image.Ready
                    }

                    Icon {
                        anchors.centerIn: parent
                        name: "film-outline"
                        size: 32
                        color: Theme.textMuted
                        visible: iconUrl === ""
                    }

                    Rectangle {
                        anchors.fill: parent
                        color: Qt.rgba(0, 0, 0, 0.35)
                    }

                    Rectangle {
                        anchors.top: parent.top
                        anchors.left: parent.left
                        anchors.margins: 8
                        width: badgeLabel.implicitWidth + 12
                        height: 18
                        radius: 6
                        color: Qt.rgba(0, 0, 0, 0.75)
                        border.width: 1
                        border.color: Theme.border

                        Text {
                            id: badgeLabel
                            anchors.centerIn: parent
                            text: badgeText
                            color: Theme.textPrimary
                            font.pixelSize: 10
                            font.weight: Font.Bold
                            font.letterSpacing: 0.5
                        }
                    }

                    Rectangle {
                        anchors.centerIn: parent
                        width: 36
                        height: 36
                        radius: 18
                        color: Theme.primary

                        Icon {
                            anchors.centerIn: parent
                            anchors.horizontalCenterOffset: 2
                            name: "play"
                            size: 20
                            color: Theme.textOnPrimary
                        }
                    }

                    Rectangle {
                        anchors.left: parent.left
                        anchors.right: parent.right
                        anchors.bottom: parent.bottom
                        height: 4
                        color: Qt.rgba(1, 1, 1, 0.2)

                        Rectangle {
                            width: parent.width * progressPercent / 100
                            height: parent.height
                            color: Theme.primary
                        }
                    }
                }

                ColumnLayout {
                    Layout.fillWidth: true
                    Layout.margins: 10
                    spacing: 2

                    Text {
                        Layout.fillWidth: true
                        text: title
                        color: Theme.textPrimary
                        font.pixelSize: 13
                        font.weight: Font.DemiBold
                        elide: Text.ElideRight
                    }

                    RowLayout {
                        Layout.fillWidth: true
                        spacing: 6

                        Text {
                            Layout.fillWidth: true
                            text: subtitle
                            color: Theme.textMuted
                            font.pixelSize: 12
                            elide: Text.ElideRight
                        }

                        Text {
                            text: percent + "%"
                            color: Theme.primary
                            font.pixelSize: 11
                            font.weight: Font.Bold
                        }
                    }
                }
            }

            MouseArea {
                id: cardHover
                anchors.fill: parent
                hoverEnabled: true
                cursorShape: Qt.PointingHandCursor
                onClicked: Library.openHistory(root.filter, index)
            }

            // X rimozione sopra la card (come web).
            Rectangle {
                anchors.top: parent.top
                anchors.right: parent.right
                anchors.margins: 8
                width: 24
                height: 24
                radius: 12
                color: Qt.rgba(0, 0, 0, 0.75)
                border.width: 1
                border.color: Theme.borderHighlight
                z: 2

                Icon {
                    anchors.centerIn: parent
                    name: "close"
                    size: 14
                    color: Theme.textPrimary
                }

                MouseArea {
                    anchors.fill: parent
                    cursorShape: Qt.PointingHandCursor
                    onClicked: Library.removeHistory(root.filter, index)
                }
            }
        }
    }
}
