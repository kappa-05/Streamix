import QtQuick
import Streamix
import QtQuick.Controls
import QtQuick.Layouts

Item {
    id: root

    property string query: ""
    signal queryEdited(string query)

    readonly property int columns: {
        var base = width >= 1400 ? 6 : width >= 1000 ? 5 : width >= 650 ? 4 : 2;
        return Math.max(2, Math.round(base / Theme.gridScale));
    }

    ColumnLayout {
        anchors.fill: parent
        anchors.leftMargin: 20
        anchors.rightMargin: 20
        anchors.topMargin: 24
        spacing: 0

        Text {
            text: qsTr("ESPLORA IL CATALOGO")
            color: Theme.primary
            font.pixelSize: 10
            font.weight: Font.ExtraBold
            font.letterSpacing: 2
        }

        Text {
            Layout.topMargin: 4
            text: qsTr("Ricerca")
            color: Theme.textPrimary
            font.pixelSize: 28
            font.weight: Font.ExtraBold
        }

        Text {
            Layout.topMargin: 5
            Layout.bottomMargin: 22
            text: qsTr("Trova canali, film e serie TV in un unico posto.")
            color: Theme.textMuted
            font.pixelSize: 13
        }

        Rectangle {
            Layout.fillWidth: true
            Layout.preferredHeight: 52
            radius: Theme.radiusMd
            color: Theme.surface
            border.width: 1
            border.color: searchField.activeFocus ? Theme.borderHighlight
                                                   : Theme.border

            Icon {
                anchors.left: parent.left
                anchors.leftMargin: 15
                anchors.verticalCenter: parent.verticalCenter
                name: "search"
                size: 20
                color: Theme.textMuted
            }

            TextField {
                id: searchField
                anchors.fill: parent
                anchors.leftMargin: 47
                anchors.rightMargin: root.query.length > 0 ? 44 : 15
                placeholderText: qsTr("Cerca un contenuto...")
                placeholderTextColor: Theme.textMuted
                color: Theme.textPrimary
                font.pixelSize: 15
                verticalAlignment: TextInput.AlignVCenter
                background: null
                text: root.query
                onTextEdited: root.queryEdited(text)
            }

            MouseArea {
                anchors.right: parent.right
                anchors.rightMargin: 12
                anchors.verticalCenter: parent.verticalCenter
                width: 24
                height: 24
                visible: root.query.length > 0
                cursorShape: Qt.PointingHandCursor
                onClicked: root.queryEdited("")

                Icon {
                    anchors.centerIn: parent
                    name: "close-circle"
                    size: 20
                    color: Theme.textMuted
                }
            }
        }

        RowLayout {
            Layout.topMargin: 10
            Layout.bottomMargin: 10
            spacing: 8

            Repeater {
                model: [
                    { id: "all", label: qsTr("Tutti") },
                    { id: "live", label: qsTr("TV") },
                    { id: "vod", label: qsTr("Film") },
                    { id: "series", label: qsTr("Serie TV") }
                ]

                Rectangle {
                    required property var modelData
                    readonly property bool active: Search.filter === modelData.id

                    Layout.preferredHeight: 34
                    Layout.preferredWidth: filterLabel.implicitWidth + 34
                    radius: Theme.radiusMd
                    color: active ? Theme.primary : Theme.surface
                    border.width: 1
                    border.color: active ? Theme.primary : Theme.border

                    Text {
                        id: filterLabel
                        anchors.centerIn: parent
                        text: modelData.label
                        color: active ? Theme.textOnPrimary : Theme.textSecondary
                        font.pixelSize: 12
                        font.weight: Font.DemiBold
                    }

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: Search.setFilter(modelData.id)
                    }
                }
            }

            Item { Layout.fillWidth: true }
        }

        Rectangle {
            Layout.fillWidth: true
            Layout.bottomMargin: 10
            implicitHeight: errorRow.implicitHeight + 20
            radius: Theme.radiusMd
            color: Qt.rgba(250 / 255, 45 / 255, 72 / 255, 0.12)
            border.width: 1
            border.color: Qt.rgba(250 / 255, 45 / 255, 72 / 255, 0.3)
            visible: Search.errorText !== "" && Search.resultCount > 0

            RowLayout {
                id: errorRow
                anchors.fill: parent
                anchors.margins: 10
                spacing: 8

                Icon {
                    name: "alert-circle-outline"
                    size: 16
                    color: Theme.accentRed
                }

                Text {
                    Layout.fillWidth: true
                    text: Search.errorText
                    color: Theme.accentRed
                    font.pixelSize: 12
                    wrapMode: Text.Wrap
                }

                Rectangle {
                    Layout.preferredWidth: retryBannerText.implicitWidth + 24
                    Layout.preferredHeight: 30
                    radius: Theme.radiusMd
                    color: Theme.primary

                    Text {
                        id: retryBannerText
                        anchors.centerIn: parent
                        text: qsTr("Riprova")
                        color: Theme.textOnPrimary
                        font.pixelSize: 12
                        font.weight: Font.Bold
                    }

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: Catalog.refresh()
                    }
                }
            }
        }

        Item {
            Layout.fillWidth: true
            Layout.fillHeight: true

            ColumnLayout {
                anchors.centerIn: parent
                spacing: 0
                width: Math.min(parent.width - 50, 480)
                visible: !Search.hasQuery

                Icon {
                    Layout.alignment: Qt.AlignHCenter
                    name: "search-outline"
                    size: 42
                    color: Theme.textMuted
                }

                Text {
                    Layout.fillWidth: true
                    Layout.topMargin: 15
                    horizontalAlignment: Text.AlignHCenter
                    text: qsTr("Cosa vuoi guardare?")
                    color: Theme.textPrimary
                    font.pixelSize: 17
                    font.weight: Font.Bold
                }

                Text {
                    Layout.fillWidth: true
                    Layout.topMargin: 7
                    horizontalAlignment: Text.AlignHCenter
                    text: qsTr("Inserisci il titolo di un canale, film o serie TV.")
                    color: Theme.textMuted
                    font.pixelSize: 12
                    wrapMode: Text.Wrap
                }
            }

            SkeletonGrid {
                anchors.fill: parent
                anchors.topMargin: 90
                columns: root.columns
                visible: Search.hasQuery && Search.resultCount === 0
                         && Search.loading
            }

            ColumnLayout {
                anchors.centerIn: parent
                spacing: 0
                width: Math.min(parent.width - 50, 480)
                visible: Search.hasQuery && Search.resultCount === 0
                         && !Search.loading

                Icon {
                    Layout.alignment: Qt.AlignHCenter
                    name: "film-outline"
                    size: 42
                    color: Theme.textMuted
                }

                Text {
                    Layout.fillWidth: true
                    Layout.topMargin: 15
                    horizontalAlignment: Text.AlignHCenter
                    text: Search.errorText !== "" ? Search.errorText
                                                  : qsTr("Nessun risultato")
                    color: Theme.textPrimary
                    font.pixelSize: 17
                    font.weight: Font.Bold
                    wrapMode: Text.Wrap
                }

                Text {
                    Layout.fillWidth: true
                    Layout.topMargin: 7
                    horizontalAlignment: Text.AlignHCenter
                    text: Search.errorText !== ""
                          ? qsTr("Usa il pulsante di aggiornamento dopo aver verificato la connessione.")
                          : qsTr("Non abbiamo trovato contenuti corrispondenti alla tua ricerca.")
                    color: Theme.textMuted
                    font.pixelSize: 12
                    wrapMode: Text.Wrap
                }

                Rectangle {
                    Layout.alignment: Qt.AlignHCenter
                    Layout.topMargin: 16
                    Layout.preferredWidth: retryText.implicitWidth + 32
                    Layout.preferredHeight: 44
                    radius: Theme.radiusMd
                    color: Theme.primary
                    visible: Search.errorText !== ""

                    Text {
                        id: retryText
                        anchors.centerIn: parent
                        text: qsTr("Riprova")
                        color: Theme.textOnPrimary
                        font.pixelSize: 13
                        font.weight: Font.Bold
                    }

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: Catalog.refresh()
                    }
                }
            }

            ColumnLayout {
                anchors.fill: parent
                spacing: 0
                visible: Search.resultCount > 0

                Text {
                    Layout.bottomMargin: 15
                    Layout.topMargin: 4
                    text: Search.resultCount === 1
                          ? qsTr("1 risultato")
                          : qsTr("%1 risultati").arg(Search.resultCount)
                    color: Theme.textMuted
                    font.pixelSize: 12
                }

                GridView {
                    id: grid
                    Layout.fillWidth: true
                    Layout.fillHeight: true
                    clip: true
                    model: Search.resultsModel
                    boundsBehavior: Flickable.StopAtBounds
                    cacheBuffer: 800
                    ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }

                    WheelHandler {
                        acceptedModifiers: Qt.ControlModifier
                        onWheel: function(event) {
                            if (event.angleDelta.y > 0) Theme.zoomIn();
                            else if (event.angleDelta.y < 0) Theme.zoomOut();
                            event.accepted = true;
                        }
                    }

                    cellWidth: Math.floor(width / root.columns)
                    cellHeight: Math.floor((cellWidth - 10) * 1.25) + 90

                    delegate: Item {
                        required property int index
                        required property string type
                        required property string title
                        required property string iconUrl
                        required property string ratingText
                        required property string year
                        required property string typeBadge
                        required property bool isFavorite
                        required property string genre
                        required property string plot
                        property bool previewShown: false
                        z: previewShown ? 5 : 0
                        scale: previewShown ? 1.03 : 1
                        transformOrigin: Item.Center
                        Behavior on scale { NumberAnimation { duration: 160 } }

                        width: grid.cellWidth
                        height: grid.cellHeight

                        Item {
                            anchors.fill: parent
                            anchors.leftMargin: 5
                            anchors.rightMargin: 5
                            anchors.bottomMargin: 20

                            HoverHandler {
                                id: cardHoverHandler
                            }
                        }

                        Rectangle {
                            anchors.fill: parent
                            anchors.leftMargin: 5
                            anchors.rightMargin: 5
                            anchors.bottomMargin: 20
                            radius: Theme.radiusMd
                            color: cardHoverHandler.hovered ? Theme.cardHover : Theme.card
                            border.width: 1
                            border.color: cardHoverHandler.hovered
                                          ? Theme.borderActive : Theme.borderCard
                        }

                        ColumnLayout {
                            anchors.fill: parent
                            anchors.leftMargin: 5
                            anchors.rightMargin: 5
                            anchors.bottomMargin: 20
                            spacing: 0

                            Rectangle {
                                Layout.fillWidth: true
                                Layout.leftMargin: 1
                                Layout.rightMargin: 1
                                Layout.topMargin: 1
                                Layout.preferredHeight: width * 1.25
                                Layout.maximumHeight: width * 1.25
                                radius: Theme.radiusSm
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
                                    name: type === "live" ? "tv-outline"
                                                          : "film-outline"
                                    size: 30
                                    color: Theme.textMuted
                                    visible: posterImage.status !== Image.Ready
                                }

                                Rectangle {
                                    anchors.top: parent.top
                                    anchors.left: parent.left
                                    anchors.margins: 7
                                    width: typeBadgeLabel.implicitWidth + 14
                                    height: 18
                                    radius: Theme.radiusSm
                                    color: Qt.rgba(0, 0, 0, 0.8)

                                    Text {
                                        id: typeBadgeLabel
                                        anchors.centerIn: parent
                                        text: typeBadge
                                        color: Theme.onVideo
                                        font.pixelSize: 9
                                        font.weight: Font.ExtraBold
                                    }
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
                                        name: isFavorite ? "star" : "star-outline"
                                        size: 16
                                        color: isFavorite ? Theme.accentAmber
                                                          : Qt.rgba(1, 1, 1, 0.85)
                                    }

                                    MouseArea {
                                        anchors.fill: parent
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: Search.toggleFavorite(index)

                                        ToolTip.visible: containsMouse
                                        ToolTip.text: isFavorite
                                            ? qsTr("Rimuovi dai preferiti")
                                            : qsTr("Aggiungi ai preferiti")
                                        ToolTip.delay: 600
                                    }
                                }

                                Rectangle {
                                    anchors.top: parent.top
                                    anchors.right: parent.right
                                    anchors.topMargin: 40
                                    anchors.rightMargin: 6
                                    width: ratingRow.implicitWidth + 12
                                    height: 16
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

                            Text {
                                Layout.fillWidth: true
                                Layout.leftMargin: 10
                                Layout.rightMargin: 10
                                Layout.preferredHeight: 44
                                Layout.topMargin: 7
                                text: title
                                color: Theme.textPrimary
                                font.pixelSize: 15
                                font.weight: Font.DemiBold
                                elide: Text.ElideRight
                                maximumLineCount: 2
                                wrapMode: Text.Wrap
                            }

                            Text {
                                Layout.leftMargin: 10
                                Layout.rightMargin: 10
                                Layout.topMargin: 3
                                text: year
                                color: Theme.textMuted
                                font.pixelSize: 13
                                visible: year !== ""
                            }

                            Item { Layout.fillHeight: true }
                        }

                        MouseArea {
                            anchors.fill: parent
                            anchors.bottomMargin: 20
                            cursorShape: Qt.PointingHandCursor
                            z: -1
                            onClicked: Search.openResult(index)
                        }

                        Timer {
                            interval: 400
                            running: cardHoverHandler.hovered && !previewShown
                            onTriggered: previewShown = true
                        }
                        Timer {
                            interval: 300
                            running: previewShown && !cardHoverHandler.hovered
                            onTriggered: previewShown = false
                        }
                        HoverPreview {
                            id: hoverPreview
                            anchors.fill: parent
                            anchors.leftMargin: 5
                            anchors.rightMargin: 5
                            anchors.bottomMargin: 20
                            shown: previewShown
                            meta: [year, genre, ratingText !== "" ? "★ " + ratingText : ""]
                                  .filter(function(v) { return v !== ""; }).join("  ·  ")
                            plotText: plot
                            favorite: isFavorite
                            onPlayClicked: Search.playResult(index)
                            onFavoriteClicked: Search.toggleFavorite(index)
                            onDetailsClicked: Search.detailsResult(index)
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
