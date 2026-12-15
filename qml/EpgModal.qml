import QtQuick
import Streamix
import QtQuick.Controls
import QtQuick.Layouts

Item {
    id: root
    opacity: Epg.modalOpen ? 1 : 0
    visible: opacity > 0
    focus: Epg.modalOpen
    Behavior on opacity { NumberAnimation { duration: 160 } }

    Keys.onPressed: function(event) {
        if (event.key === Qt.Key_Escape) {
            Epg.closeModal();
            event.accepted = true;
        }
    }

    onVisibleChanged: if (visible)
        forceActiveFocus()

    Rectangle {
        anchors.fill: parent
        color: Theme.modalOverlay

        MouseArea {
            anchors.fill: parent
            onClicked: Epg.closeModal()
        }
    }

    Rectangle {
        anchors.centerIn: parent
        width: Math.min(680, root.width - 32)
        height: Math.min(root.height * 0.9,
                         82 + Math.max(180, Math.min(560, Epg.scheduleProgramCount * 88 + 32)))
        radius: Theme.radiusLg
        color: Theme.modalCard
        border.width: 1
        border.color: Theme.borderHighlight
        clip: true

        MouseArea {
            anchors.fill: parent
        }

        ColumnLayout {
            anchors.fill: parent
            spacing: 0

            Rectangle {
                Layout.fillWidth: true
                Layout.preferredHeight: 82
                color: Theme.card

                Rectangle {
                    anchors.bottom: parent.bottom
                    anchors.left: parent.left
                    anchors.right: parent.right
                    height: 1
                    color: Theme.border
                }

                RowLayout {
                    anchors.fill: parent
                    anchors.leftMargin: 18
                    anchors.rightMargin: 56
                    anchors.topMargin: 18
                    anchors.bottomMargin: 18
                    spacing: 12

                    Rectangle {
                        Layout.preferredWidth: 46
                        Layout.preferredHeight: 46
                        radius: Theme.radiusSm
                        color: Theme.surface
                        clip: true

                        Image {
                            anchors.centerIn: parent
                            width: 40
                            height: 40
                            source: Epg.scheduleChannelIcon
                            fillMode: Image.PreserveAspectFit
                            asynchronous: true
                            cache: true
                            sourceSize.width: 92
                            sourceSize.height: 92
                            visible: status === Image.Ready
                        }

                        Icon {
                            anchors.centerIn: parent
                            name: "tv-outline"
                            size: 24
                            color: Theme.textSecondary
                            visible: Epg.scheduleChannelIcon === ""
                        }
                    }

                    ColumnLayout {
                        Layout.fillWidth: true
                        spacing: 3

                        Text {
                            Layout.fillWidth: true
                            text: Epg.scheduleChannelName
                            color: Theme.textPrimary
                            font.pixelSize: 16
                            font.weight: Font.Bold
                            elide: Text.ElideRight
                        }

                        RowLayout {
                            spacing: 8

                            Rectangle {
                                Layout.preferredWidth: guidaRow.implicitWidth + 12
                                Layout.preferredHeight: 16
                                radius: 3
                                color: Theme.liveRed

                                RowLayout {
                                    id: guidaRow
                                    anchors.centerIn: parent
                                    spacing: 4

                                    Rectangle {
                                        Layout.preferredWidth: 5
                                        Layout.preferredHeight: 5
                                        radius: 3
                                        color: Theme.textPrimary
                                    }

                                    Text {
                                        text: qsTr("GUIDA TV")
                                        color: Theme.textPrimary
                                        font.pixelSize: 10
                                        font.weight: Font.Bold
                                        font.letterSpacing: 0.5
                                    }
                                }
                            }

                            Text {
                                text: qsTr("%1 programmi").arg(Epg.scheduleProgramCount)
                                color: Theme.textMuted
                                font.pixelSize: 11
                            }
                        }
                    }

                    Rectangle {
                        Layout.preferredWidth: watchRow.implicitWidth + 24
                        Layout.preferredHeight: 32
                        radius: Theme.radiusMd
                        color: watchHover.containsMouse ? Theme.primaryHover
                                                        : Theme.primary

                        RowLayout {
                            id: watchRow
                            anchors.centerIn: parent
                            spacing: 6

                            Icon {
                                name: "play"
                                size: 15
                                color: Theme.textOnPrimary
                            }

                            Text {
                                text: qsTr("Guarda Ora")
                                color: Theme.textOnPrimary
                                font.pixelSize: 12
                                font.weight: Font.Bold
                            }
                        }

                        MouseArea {
                            id: watchHover
                            anchors.fill: parent
                            hoverEnabled: true
                            cursorShape: Qt.PointingHandCursor
                            onClicked: Epg.playModal()
                        }
                    }
                }
            }

            EpgProgramList {
                Layout.fillWidth: true
                Layout.fillHeight: true
                modalStyle: true
            }
        }

        Rectangle {
            anchors.top: parent.top
            anchors.right: parent.right
            anchors.topMargin: 14
            anchors.rightMargin: 14
            width: 34
            height: 34
            radius: Theme.radiusMd
            color: closeHover.containsMouse ? Theme.glassButtonHover
                                            : Theme.glassButton
            border.width: 1
            border.color: Theme.border
            z: 10

            Icon {
                anchors.centerIn: parent
                name: "close"
                size: 18
                color: Theme.textPrimary
            }

            MouseArea {
                id: closeHover
                anchors.fill: parent
                hoverEnabled: true
                cursorShape: Qt.PointingHandCursor
                onClicked: Epg.closeModal()
            }
        }
    }
}
