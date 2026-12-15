import QtQuick
import Streamix
import QtQuick.Controls
import QtQuick.Layouts

Item {
    id: root

    readonly property int columns: {
        var w = root.width;
        var base = w >= 1600 ? 6 : (w >= 1300 ? 5 : (w >= 1000 ? 4 : 3));
        return Math.max(2, Math.round(base / Theme.gridScale));
    }

    ColumnLayout {
        anchors.fill: parent
        spacing: 0

        Rectangle {
            Layout.fillWidth: true
            Layout.margins: 12
            Layout.bottomMargin: 0
            Layout.preferredHeight: 36
            radius: Theme.radiusMd
            color: Theme.card
            border.width: 1
            border.color: searchField.activeFocus ? Theme.borderHighlight
                                                   : Theme.border

            Icon {
                anchors.left: parent.left
                anchors.leftMargin: 12
                anchors.verticalCenter: parent.verticalCenter
                name: "search"
                size: 14
                color: Theme.textMuted
            }

            TextField {
                id: searchField
                anchors.fill: parent
                anchors.leftMargin: 34
                anchors.rightMargin: 12
                placeholderText: qsTr("Cerca nei preferiti...")
                placeholderTextColor: Theme.textMuted
                color: Theme.textPrimary
                font.pixelSize: 13
                verticalAlignment: TextInput.AlignVCenter
                background: null
                text: Library.favoriteSearch
                onTextEdited: Library.setFavoriteSearch(text)
            }
        }

        Item {
            Layout.fillWidth: true
            Layout.fillHeight: true

            ColumnLayout {
                anchors.centerIn: parent
                spacing: 0
                width: Math.min(parent.width - 64, 480)
                visible: Library.favoritesShownCount === 0

                Icon {
                    Layout.alignment: Qt.AlignHCenter
                    name: "star-outline"
                    size: 36
                    color: Theme.textMuted
                }

                Text {
                    Layout.fillWidth: true
                    Layout.topMargin: 12
                    horizontalAlignment: Text.AlignHCenter
                    text: Library.favoritesCount === 0 ? qsTr("Nessun preferito")
                                                       : qsTr("Nessun risultato trovato")
                    color: Theme.textPrimary
                    font.pixelSize: 17
                    font.weight: Font.Bold
                    wrapMode: Text.Wrap
                }

                Text {
                    Layout.fillWidth: true
                    Layout.topMargin: 6
                    horizontalAlignment: Text.AlignHCenter
                    text: Library.favoritesCount === 0
                          ? qsTr("Aggiungi canali o film ai tuoi preferiti tramite l'icona a forma di stella.")
                          : qsTr("Seleziona un'altra categoria dal menu laterale o modifica la ricerca.")
                    color: Theme.textMuted
                    font.pixelSize: 13
                    wrapMode: Text.Wrap
                }
            }

            Flickable {
                id: scroller
                anchors.fill: parent
                anchors.margins: 12
                contentWidth: width
                contentHeight: flow.height
                clip: true
                boundsBehavior: Flickable.StopAtBounds
                ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }
                visible: Library.favoritesShownCount > 0

                WheelHandler {
                    acceptedModifiers: Qt.ControlModifier
                    onWheel: function(event) {
                        if (event.angleDelta.y > 0) Theme.zoomIn();
                        else if (event.angleDelta.y < 0) Theme.zoomOut();
                        event.accepted = true;
                    }
                }

                Flow {
                    id: flow
                    width: scroller.width
                    spacing: 0

                    Repeater {
                        model: Library.favoritesModel

                        delegate: Item {
                            required property int index
                            required property string type
                            required property string title
                            required property string subtitle
                            required property string iconUrl
                            required property string ratingText
                            required property string badgeText
                            required property string year
                            required property string genre
                            required property string plot
                            property bool previewShown: false
                            z: previewShown ? 5 : 0

                            readonly property bool isLive: type === "live"
                            readonly property real cellWidth:
                                Math.floor(scroller.width / root.columns)

                            width: cellWidth
                            height: isLive ? 100
                                           : Math.floor((cellWidth - 12) * 1.5) + 108

                            Rectangle {
                                anchors.fill: parent
                                anchors.leftMargin: 6
                                anchors.rightMargin: 6
                                anchors.bottomMargin: 8
                                radius: Theme.radiusMd
                                color: liveHover.containsMouse ? Theme.cardHover
                                                               : Theme.card
                                border.width: 1
                                border.color: liveHover.containsMouse
                                              ? Theme.borderActive : Theme.border
                                visible: isLive

                                RowLayout {
                                    anchors.fill: parent
                                    anchors.margins: 11
                                    spacing: 12

                                    Rectangle {
                                        Layout.preferredWidth: 48
                                        Layout.preferredHeight: 48
                                        radius: Theme.radiusMd
                                        color: Theme.surface
                                        clip: true

                                        Image {
                                            anchors.centerIn: parent
                                            width: 40
                                            height: 40
                                            source: iconUrl
                                            fillMode: Image.PreserveAspectFit
                                            asynchronous: true
                                            cache: true
                                            sourceSize.width: 96
                                            sourceSize.height: 96
                                            visible: status === Image.Ready
                                        }

                                        Icon {
                                            anchors.centerIn: parent
                                            name: "tv-outline"
                                            size: 22
                                            color: Theme.textSecondary
                                            visible: iconUrl === ""
                                        }
                                    }

                                    ColumnLayout {
                                        Layout.fillWidth: true
                                        spacing: 3

                                        Text {
                                            Layout.fillWidth: true
                                            Layout.preferredHeight: 44
                                            text: title
                                            color: Theme.textPrimary
                                            font.pixelSize: 15
                                            font.weight: Font.DemiBold
                                            wrapMode: Text.Wrap
                                            maximumLineCount: 2
                                            elide: Text.ElideRight
                                            verticalAlignment: Text.AlignVCenter
                                        }

                                        Rectangle {
                                            Layout.preferredWidth: liveBadgeRow.implicitWidth + 12
                                            Layout.preferredHeight: 16
                                            radius: Theme.radiusSm
                                            color: Theme.liveRed

                                            RowLayout {
                                                id: liveBadgeRow
                                                anchors.centerIn: parent
                                                spacing: 4

                                                Rectangle {
                                                    Layout.preferredWidth: 5
                                                    Layout.preferredHeight: 5
                                                    radius: 3
                                                    color: Theme.textPrimary
                                                }

                                                Text {
                                                    text: qsTr("LIVE")
                                                    color: Theme.textPrimary
                                                    font.pixelSize: 10
                                                    font.weight: Font.ExtraBold
                                                    font.letterSpacing: 0.5
                                                }
                                            }
                                        }
                                    }

                                    Rectangle {
                                        Layout.preferredWidth: 32
                                        Layout.preferredHeight: 32
                                        radius: Theme.radiusMd
                                        color: starHover.containsMouse
                                               ? Theme.glassButton : "transparent"

                                        Icon {
                                            anchors.centerIn: parent
                                            name: "star"
                                            size: 18
                                            color: Theme.accentAmber
                                        }

                                        MouseArea {
                                            id: starHover
                                            anchors.fill: parent
                                            hoverEnabled: true
                                            cursorShape: Qt.PointingHandCursor
                                            onClicked: Library.toggleCardFavorite(
                                                           "favorites", index)
                                        }
                                    }
                                }

                                MouseArea {
                                    id: liveHover
                                    anchors.fill: parent
                                    anchors.rightMargin: 52
                                    hoverEnabled: true
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: Library.openCard("favorites", index)
                                }
                            }

                            Rectangle {
                                anchors.fill: parent
                                anchors.leftMargin: 6
                                anchors.rightMargin: 6
                                anchors.bottomMargin: 14
                                radius: Theme.radiusMd
                                color: posterHover.containsMouse ? Theme.cardHover
                                                                 : Theme.card
                                border.width: 1
                                border.color: posterHover.containsMouse
                                              ? Theme.borderActive : Theme.borderCard
                                clip: true
                                visible: !isLive
                                scale: previewShown ? 1.03 : 1
                                transformOrigin: Item.Center
                                Behavior on scale { NumberAnimation { duration: 160 } }

                                ColumnLayout {
                                    anchors.fill: parent
                                    spacing: 0

                                    Rectangle {
                                        Layout.fillWidth: true
                                        Layout.leftMargin: 1
                                        Layout.rightMargin: 1
                                        Layout.topMargin: 1
                                        Layout.preferredHeight: width * 1.5
                                        Layout.maximumHeight: width * 1.5
                                        color: Theme.surface
                                        clip: true

                                        Image {
                                            id: posterImage
                                            anchors.fill: parent
                                            source: iconUrl
                                            fillMode: Image.PreserveAspectCrop
                                            asynchronous: true
                                            cache: true
                                            sourceSize.width: 360
                                            visible: status === Image.Ready
                                        }

                                        Icon {
                                            anchors.centerIn: parent
                                            name: type === "series" ? "albums-outline"
                                                                    : "film-outline"
                                            size: 36
                                            color: Theme.textMuted
                                            visible: posterImage.status !== Image.Ready
                                        }

                                        RowLayout {
                                            anchors.top: parent.top
                                            anchors.left: parent.left
                                            anchors.margins: 6
                                            spacing: 4

                                            Rectangle {
                                                Layout.preferredWidth: badgeLabel.implicitWidth + 12
                                                Layout.preferredHeight: 16
                                                radius: Theme.radiusSm
                                                color: Theme.glass
                                                border.width: 1
                                                border.color: Theme.border
                                                visible: badgeText !== ""

                                                Text {
                                                    id: badgeLabel
                                                    anchors.centerIn: parent
                                                    text: badgeText
                                                    color: Theme.textPrimary
                                                    font.pixelSize: 9
                                                    font.weight: Font.Bold
                                                }
                                            }

                                            Rectangle {
                                                Layout.preferredWidth: ratingRow.implicitWidth + 12
                                                Layout.preferredHeight: 16
                                                radius: Theme.radiusSm
                                                color: Theme.glass
                                                border.width: 1
                                                border.color: Theme.border
                                                visible: ratingText !== ""

                                                RowLayout {
                                                    id: ratingRow
                                                    anchors.centerIn: parent
                                                    spacing: 3

                                                    Icon {
                                                        name: "star"
                                                        size: 10
                                                        color: Theme.accentAmber
                                                    }

                                                    Text {
                                                        text: ratingText
                                                        color: Theme.textPrimary
                                                        font.pixelSize: 9
                                                        font.weight: Font.Bold
                                                    }
                                                }
                                            }
                                        }
                                    }

                                    ColumnLayout {
                                        Layout.fillWidth: true
                                        Layout.margins: 10
                                        spacing: 2

                                        Text {
                                            Layout.fillWidth: true
                                            Layout.preferredHeight: 44
                                            text: title
                                            color: Theme.textPrimary
                                            font.pixelSize: 15
                                            font.weight: Font.DemiBold
                                            wrapMode: Text.Wrap
                                            maximumLineCount: 2
                                            elide: Text.ElideRight
                                        }

                                        Text {
                                            Layout.fillWidth: true
                                            text: subtitle
                                            color: Theme.textMuted
                                            font.pixelSize: 13
                                            elide: Text.ElideRight
                                            visible: subtitle !== ""
                                        }
                                    }

                                    Item { Layout.fillHeight: true }
                                }

                                MouseArea {
                                    id: posterHover
                                    anchors.fill: parent
                                    hoverEnabled: true
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: Library.openCard("favorites", index)
                                }

                                Timer {
                                    interval: 400
                                    running: posterHover.containsMouse && !previewShown
                                    onTriggered: previewShown = true
                                }
                                Timer {
                                    interval: 150
                                    running: previewShown && !posterHover.containsMouse
                                             && !hoverPreview.hovered
                                    onTriggered: previewShown = false
                                }
                                HoverPreview {
                                    id: hoverPreview
                                    anchors.fill: parent
                                    shown: previewShown
                                    meta: [year, genre, ratingText !== "" ? "★ " + ratingText : ""]
                                          .filter(function(v) { return v !== ""; }).join("  ·  ")
                                    plotText: plot
                                    favorite: true
                                    onPlayClicked: Library.playCard("favorites", index)
                                    onFavoriteClicked: Library.toggleCardFavorite("favorites", index)
                                    onDetailsClicked: Library.openCard("favorites", index)
                                }

                                Rectangle {
                                    anchors.top: parent.top
                                    anchors.right: parent.right
                                    anchors.margins: 6
                                    width: 28
                                    height: 28
                                    radius: Theme.radiusMd
                                    color: Qt.rgba(0, 0, 0, 0.72)
                                    z: 2

                                    Icon {
                                        anchors.centerIn: parent
                                        name: "star"
                                        size: 16
                                        color: Theme.accentAmber
                                    }

                                    MouseArea {
                                        anchors.fill: parent
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: Library.toggleCardFavorite(
                                                       "favorites", index)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    ZoomControls {
        anchors.right: parent.right
        anchors.bottom: parent.bottom
        anchors.margins: 18
        z: 6
    }
}
