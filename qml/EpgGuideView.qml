import QtQuick
import Streamix
import QtQuick.Controls
import QtQuick.Layouts

// Sezione Guida TV (Blocco 5), come EpgGuideView della web desktop:
// barra categorie live a pillole ("Tutti (n)"), lista canali con
// ricerca a sinistra (320 px), programmazione del canale selezionato
// a destra con "Guarda Ora". Solo EPG reale del provider.
Item {
    id: root

    ColumnLayout {
        anchors.fill: parent
        spacing: 0

        // --- Barra categorie ---
        Rectangle {
            Layout.fillWidth: true
            Layout.preferredHeight: 44
            color: Theme.backgroundSecondary

            Rectangle {
                anchors.bottom: parent.bottom
                anchors.left: parent.left
                anchors.right: parent.right
                height: 1
                color: Theme.border
            }

            Flickable {
                anchors.fill: parent
                anchors.leftMargin: 12
                anchors.rightMargin: 12
                contentWidth: categoryRow.implicitWidth
                contentHeight: height
                flickableDirection: Flickable.HorizontalFlick
                boundsBehavior: Flickable.StopAtBounds
                clip: true

                RowLayout {
                    id: categoryRow
                    anchors.verticalCenter: parent.verticalCenter
                    spacing: 8

                    Rectangle {
                        Layout.preferredWidth: allCatText.implicitWidth + 20
                        Layout.preferredHeight: 26
                        radius: Theme.radiusPill
                        color: Epg.selectedCategory === "all" ? Theme.primaryMuted
                                                              : Theme.surface
                        border.width: 1
                        border.color: Epg.selectedCategory === "all"
                                      ? Theme.borderHighlight : Theme.border

                        Text {
                            id: allCatText
                            anchors.centerIn: parent
                            text: qsTr("Tutti (%1)").arg(Epg.totalChannels)
                            color: Epg.selectedCategory === "all" ? Theme.primary
                                                                  : Theme.textSecondary
                            font.pixelSize: 11
                            font.weight: Epg.selectedCategory === "all" ? Font.Bold
                                                                        : Font.DemiBold
                        }

                        MouseArea {
                            anchors.fill: parent
                            cursorShape: Qt.PointingHandCursor
                            onClicked: Epg.setCategory("all")
                        }
                    }

                    Repeater {
                        model: Epg.categories

                        delegate: Rectangle {
                            required property var modelData
                            readonly property bool selected:
                                Epg.selectedCategory === modelData.categoryId

                            Layout.preferredWidth: catText.implicitWidth + 20
                            Layout.preferredHeight: 26
                            radius: Theme.radiusPill
                            color: selected ? Theme.primaryMuted : Theme.surface
                            border.width: 1
                            border.color: selected ? Theme.borderHighlight
                                                   : Theme.border

                            Text {
                                id: catText
                                anchors.centerIn: parent
                                text: modelData.name
                                color: selected ? Theme.primary
                                                : Theme.textSecondary
                                font.pixelSize: 11
                                font.weight: selected ? Font.Bold : Font.DemiBold
                            }

                            MouseArea {
                                anchors.fill: parent
                                cursorShape: Qt.PointingHandCursor
                                onClicked: Epg.setCategory(modelData.categoryId)
                            }
                        }
                    }
                }
            }
        }

        RowLayout {
            Layout.fillWidth: true
            Layout.fillHeight: true
            spacing: 0

            // --- Colonna canali ---
            Rectangle {
                Layout.preferredWidth: 320
                Layout.fillHeight: true
                color: Theme.backgroundSecondary

                Rectangle {
                    anchors.right: parent.right
                    anchors.top: parent.top
                    anchors.bottom: parent.bottom
                    width: 1
                    color: Theme.border
                }

                ColumnLayout {
                    anchors.fill: parent
                    spacing: 0

                    Rectangle {
                        Layout.fillWidth: true
                        Layout.margins: 12
                        Layout.preferredHeight: 34
                        radius: Theme.radiusSm
                        color: Theme.surface
                        border.width: 1
                        border.color: channelSearchField.activeFocus
                                      ? Theme.borderHighlight : Theme.border

                        Icon {
                            anchors.left: parent.left
                            anchors.leftMargin: 10
                            anchors.verticalCenter: parent.verticalCenter
                            name: "search"
                            size: 14
                            color: Theme.textMuted
                        }

                        TextField {
                            id: channelSearchField
                            anchors.fill: parent
                            anchors.leftMargin: 32
                            anchors.rightMargin: 30
                            placeholderText: qsTr("Cerca canale...")
                            placeholderTextColor: Theme.textMuted
                            color: Theme.textPrimary
                            font.pixelSize: 12
                            verticalAlignment: TextInput.AlignVCenter
                            background: null
                            onTextEdited: Epg.setSearch(text)
                        }

                        Icon {
                            anchors.right: parent.right
                            anchors.rightMargin: 10
                            anchors.verticalCenter: parent.verticalCenter
                            name: "close-circle"
                            size: 14
                            color: Theme.textMuted
                            visible: channelSearchField.text.length > 0

                            MouseArea {
                                anchors.fill: parent
                                anchors.margins: -6
                                cursorShape: Qt.PointingHandCursor
                                onClicked: {
                                    channelSearchField.text = "";
                                    Epg.setSearch("");
                                }
                            }
                        }
                    }

                    Item {
                        Layout.fillWidth: true
                        Layout.fillHeight: true

                        Text {
                            anchors.centerIn: parent
                            visible: channelList.count === 0
                            text: qsTr("Nessun canale trovato")
                            color: Theme.textMuted
                            font.pixelSize: 12
                        }

                        ListView {
                            id: channelList
                            anchors.fill: parent
                            anchors.leftMargin: 12
                            anchors.rightMargin: 12
                            clip: true
                            model: Epg.channelsModel
                            boundsBehavior: Flickable.StopAtBounds
                            cacheBuffer: 800
                            spacing: 6
                            ScrollBar.vertical: ScrollBar {
                                policy: ScrollBar.AsNeeded
                            }

                            delegate: Rectangle {
                                required property int index
                                required property string name
                                required property string iconUrl
                                required property string currentTitle
                                required property bool selected

                                width: channelList.width
                                height: 52
                                radius: Theme.radiusSm
                                color: selected ? Theme.primaryMuted : Theme.card
                                border.width: 1
                                border.color: selected ? Theme.borderHighlight
                                                       : "transparent"

                                RowLayout {
                                    anchors.fill: parent
                                    anchors.margins: 8
                                    spacing: 10

                                    Rectangle {
                                        Layout.preferredWidth: 36
                                        Layout.preferredHeight: 36
                                        radius: Theme.radiusSm
                                        color: Theme.surface
                                        clip: true

                                        Image {
                                            anchors.centerIn: parent
                                            width: 30
                                            height: 30
                                            source: iconUrl
                                            fillMode: Image.PreserveAspectFit
                                            asynchronous: true
                                            cache: true
                                            sourceSize.width: 72
                                            sourceSize.height: 72
                                            visible: status === Image.Ready
                                        }

                                        Icon {
                                            anchors.centerIn: parent
                                            name: "tv-outline"
                                            size: 18
                                            color: Theme.textSecondary
                                            visible: iconUrl === ""
                                        }
                                    }

                                    ColumnLayout {
                                        Layout.fillWidth: true
                                        spacing: 2

                                        Text {
                                            Layout.fillWidth: true
                                            text: name
                                            color: selected ? Theme.primary
                                                            : Theme.textPrimary
                                            font.pixelSize: 12
                                            font.weight: selected ? Font.Bold
                                                                  : Font.DemiBold
                                            elide: Text.ElideRight
                                        }

                                        Text {
                                            Layout.fillWidth: true
                                            visible: currentTitle !== ""
                                            text: currentTitle
                                            color: Theme.textMuted
                                            font.pixelSize: 11
                                            elide: Text.ElideRight
                                        }
                                    }

                                    Icon {
                                        visible: selected
                                        name: "chevron-forward"
                                        size: 16
                                        color: Theme.primary
                                    }
                                }

                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: Epg.selectChannel(index)
                                }
                            }
                        }
                    }
                }
            }

            // --- Programmazione canale selezionato ---
            Item {
                Layout.fillWidth: true
                Layout.fillHeight: true

                ColumnLayout {
                    anchors.fill: parent
                    spacing: 0
                    visible: Epg.hasScheduleChannel

                    Rectangle {
                        Layout.fillWidth: true
                        Layout.preferredHeight: 68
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
                            anchors.margins: 12
                            spacing: 12

                            Rectangle {
                                Layout.preferredWidth: 44
                                Layout.preferredHeight: 44
                                radius: Theme.radiusSm
                                color: Theme.surface
                                clip: true

                                Image {
                                    anchors.centerIn: parent
                                    width: 38
                                    height: 38
                                    source: Epg.scheduleChannelIcon
                                    fillMode: Image.PreserveAspectFit
                                    asynchronous: true
                                    cache: true
                                    sourceSize.width: 88
                                    sourceSize.height: 88
                                    visible: status === Image.Ready
                                }

                                Icon {
                                    anchors.centerIn: parent
                                    name: "tv-outline"
                                    size: 26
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
                                    font.pixelSize: 15
                                    font.weight: Font.Bold
                                    elide: Text.ElideRight
                                }

                                RowLayout {
                                    spacing: 8

                                    Rectangle {
                                        Layout.preferredWidth: direttaRow.implicitWidth + 12
                                        Layout.preferredHeight: 16
                                        radius: 3
                                        color: Theme.liveRed

                                        RowLayout {
                                            id: direttaRow
                                            anchors.centerIn: parent
                                            spacing: 4

                                            Rectangle {
                                                Layout.preferredWidth: 5
                                                Layout.preferredHeight: 5
                                                radius: 3
                                                color: Theme.textPrimary
                                            }

                                            Text {
                                                text: qsTr("DIRETTA TV")
                                                color: Theme.textPrimary
                                                font.pixelSize: 10
                                                font.weight: Font.ExtraBold
                                                font.letterSpacing: 0.5
                                            }
                                        }
                                    }

                                    Text {
                                        visible: !Epg.loading
                                        text: qsTr("%1 eventi in palinsesto")
                                            .arg(Epg.scheduleProgramCount)
                                        color: Theme.textMuted
                                        font.pixelSize: 11
                                    }
                                }
                            }

                            Rectangle {
                                Layout.preferredWidth: playNowRow.implicitWidth + 28
                                Layout.preferredHeight: 34
                                radius: Theme.radiusPill
                                color: playNowHover.containsMouse ? Theme.primaryHover
                                                                  : Theme.primary

                                RowLayout {
                                    id: playNowRow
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
                                    id: playNowHover
                                    anchors.fill: parent
                                    hoverEnabled: true
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: Epg.playSelected()
                                }
                            }
                        }
                    }

                    EpgProgramList {
                        Layout.fillWidth: true
                        Layout.fillHeight: true
                        modalStyle: false
                    }
                }

                ColumnLayout {
                    anchors.centerIn: parent
                    spacing: 12
                    visible: !Epg.hasScheduleChannel

                    Icon {
                        Layout.alignment: Qt.AlignHCenter
                        name: "tv-outline"
                        size: 40
                        color: Theme.textMuted
                    }

                    Text {
                        Layout.alignment: Qt.AlignHCenter
                        text: qsTr("Seleziona un canale per visualizzare la guida TV")
                        color: Theme.textMuted
                        font.pixelSize: 13
                    }
                }
            }
        }
    }
}
