import QtQuick
import Streamix
import QtQuick.Controls
import QtQuick.Layouts

Item {
    id: root

    property string catalogType: "live"
    readonly property bool isLive: catalogType === "live"

    signal itemClicked(string type, int index)
    signal epgClicked(int index)
    signal favoriteClicked(string type, int index)
    signal quickPlayClicked(string type, int index)

    readonly property var itemModel: catalogType === "live" ? Catalog.liveModel
                                     : catalogType === "vod" ? Catalog.vodModel
                                                             : Catalog.seriesModel
    readonly property var categoryModel: catalogType === "live" ? Catalog.liveCategories
                                         : catalogType === "vod" ? Catalog.vodCategories
                                                                 : Catalog.seriesCategories
    readonly property string selectedCategory: catalogType === "live" ? Catalog.liveSelectedCategory
                                               : catalogType === "vod" ? Catalog.vodSelectedCategory
                                                                       : Catalog.seriesSelectedCategory
    readonly property int totalCount: catalogType === "live" ? Catalog.liveTotal
                                      : catalogType === "vod" ? Catalog.vodTotal
                                                              : Catalog.seriesTotal
    readonly property int displayedCount: catalogType === "live" ? Catalog.liveCount
                                          : catalogType === "vod" ? Catalog.vodCount
                                                                  : Catalog.seriesCount
    readonly property string errorText: catalogType === "live" ? Catalog.liveError
                                        : catalogType === "vod" ? Catalog.vodError
                                                                : Catalog.seriesError

    readonly property int columns: {
        var w = root.width + 250;
        var base = isLive ? (w >= 1600 ? 4 : (w >= 1200 ? 3 : 2))
                          : (w >= 1600 ? 6 : (w >= 1300 ? 5 : (w >= 1000 ? 4 : 3)));
        return Math.max(2, Math.round(base / Theme.gridScale));
    }

    property string categoryFilter: ""

    RowLayout {
        anchors.fill: parent
        spacing: 0

        Rectangle {
            Layout.preferredWidth: 250
            Layout.fillHeight: true
            color: Theme.backgroundSecondary
            visible: categoryList.count > 0

            Rectangle {
                anchors.right: parent.right
                anchors.top: parent.top
                anchors.bottom: parent.bottom
                width: 1
                color: Theme.border
            }

            ColumnLayout {
                anchors.fill: parent
                anchors.topMargin: 14
                anchors.bottomMargin: 14
                anchors.leftMargin: 10
                anchors.rightMargin: 10
                spacing: 0

                RowLayout {
                    Layout.fillWidth: true
                    Layout.leftMargin: 8
                    Layout.rightMargin: 8
                    Layout.bottomMargin: 10

                    Text {
                        text: qsTr("CATEGORIE")
                        color: Theme.textSecondary
                        font.pixelSize: 11
                        font.weight: Font.Bold
                        font.letterSpacing: 0.6
                    }

                    Item { Layout.fillWidth: true }

                    Rectangle {
                        Layout.preferredWidth: categoryCountText.implicitWidth + 12
                        Layout.preferredHeight: categoryCountText.implicitHeight + 4
                        radius: Theme.radiusMd
                        color: Theme.surface

                        Text {
                            id: categoryCountText
                            anchors.centerIn: parent
                            text: categoryList.count
                            color: Theme.textMuted
                            font.pixelSize: 11
                        }
                    }
                }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 32
                    Layout.bottomMargin: 10
                    radius: Theme.radiusMd
                    color: Theme.card
                    border.width: 1
                    border.color: categorySearchField.activeFocus ? Theme.borderHighlight
                                                                   : Theme.border

                    Icon {
                        anchors.left: parent.left
                        anchors.leftMargin: 10
                        anchors.verticalCenter: parent.verticalCenter
                        name: "search"
                        size: 13
                        color: Theme.textMuted
                    }

                    TextField {
                        id: categorySearchField
                        anchors.fill: parent
                        anchors.leftMargin: 29
                        anchors.rightMargin: 10
                        placeholderText: qsTr("Filtra categorie...")
                        placeholderTextColor: Theme.textMuted
                        color: Theme.textPrimary
                        font.pixelSize: 12
                        verticalAlignment: TextInput.AlignVCenter
                        background: null
                        onTextEdited: root.categoryFilter = text
                    }
                }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 34
                    Layout.bottomMargin: 2
                    radius: Theme.radiusMd
                    color: root.selectedCategory === "all" ? Theme.primaryMuted
                           : (allHover.containsMouse ? Theme.hoverOverlay : "transparent")

                    RowLayout {
                        anchors.fill: parent
                        anchors.leftMargin: 10
                        anchors.rightMargin: 10
                        spacing: 8

                        Icon {
                            name: "layers-outline"
                            size: 15
                            color: root.selectedCategory === "all" ? Theme.primary
                                                                    : Theme.textMuted
                        }

                        Text {
                            Layout.fillWidth: true
                            text: qsTr("Tutte le categorie")
                            color: root.selectedCategory === "all" ? Theme.primary
                                                                    : Theme.textSecondary
                            font.pixelSize: 13
                            font.weight: root.selectedCategory === "all" ? Font.Bold
                                                                          : Font.Medium
                            elide: Text.ElideRight
                        }

                        Rectangle {
                            Layout.preferredWidth: totalCountText.implicitWidth + 12
                            Layout.preferredHeight: totalCountText.implicitHeight + 2
                            radius: Theme.radiusMd
                            color: root.selectedCategory === "all" ? Theme.primaryMuted
                                                                    : Theme.surface

                            Text {
                                id: totalCountText
                                anchors.centerIn: parent
                                text: root.totalCount
                                color: root.selectedCategory === "all" ? Theme.primary
                                                                        : Theme.textMuted
                                font.pixelSize: 11
                                font.weight: Font.DemiBold
                            }
                        }
                    }

                    MouseArea {
                        id: allHover
                        anchors.fill: parent
                        hoverEnabled: true
                        cursorShape: Qt.PointingHandCursor
                        onClicked: Catalog.selectCategory(root.catalogType, "all")
                    }
                }

                ListView {
                    id: categoryList
                    Layout.fillWidth: true
                    Layout.fillHeight: true
                    clip: true
                    model: root.categoryModel
                    boundsBehavior: Flickable.StopAtBounds
                    ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }

                    delegate: Rectangle {
                        required property string categoryId
                        required property string name
                        readonly property bool selected: root.selectedCategory === categoryId
                        readonly property bool matchesFilter: root.categoryFilter === ""
                            || name.toLowerCase().indexOf(root.categoryFilter.toLowerCase()) >= 0

                        width: categoryList.width
                        height: matchesFilter ? 34 : 0
                        visible: matchesFilter
                        radius: Theme.radiusMd
                        color: selected ? Theme.primaryMuted
                               : (catHover.containsMouse ? Theme.hoverOverlay
                                                         : "transparent")

                        RowLayout {
                            anchors.fill: parent
                            anchors.leftMargin: 10
                            anchors.rightMargin: 10
                            spacing: 8

                            Icon {
                                name: "folder-outline"
                                size: 14
                                color: selected ? Theme.primary : Theme.textMuted
                            }

                            Text {
                                Layout.fillWidth: true
                                text: name
                                color: selected ? Theme.primary : Theme.textSecondary
                                font.pixelSize: 13
                                font.weight: selected ? Font.Bold : Font.Medium
                                elide: Text.ElideRight
                            }
                        }

                        MouseArea {
                            id: catHover
                            anchors.fill: parent
                            hoverEnabled: true
                            cursorShape: Qt.PointingHandCursor
                            onClicked: Catalog.selectCategory(root.catalogType, categoryId)
                        }
                    }
                }
            }
        }

        Item {
            Layout.fillWidth: true
            Layout.fillHeight: true

            ColumnLayout {
                anchors.fill: parent
                spacing: 0

                Rectangle {
                    Layout.fillWidth: true
                    Layout.margins: 12
                    Layout.bottomMargin: 0
                    implicitHeight: errorBannerRow.implicitHeight + 20
                    radius: Theme.radiusMd
                    color: Qt.rgba(250 / 255, 45 / 255, 72 / 255, 0.12)
                    border.width: 1
                    border.color: Qt.rgba(250 / 255, 45 / 255, 72 / 255, 0.3)
                    visible: root.errorText !== "" && root.displayedCount > 0

                    RowLayout {
                        id: errorBannerRow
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
                            text: root.errorText.split("\n")[0]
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

                ContinueWatchingRow {
                    Layout.fillWidth: true
                    Layout.topMargin: 12
                    filter: root.catalogType
                    visible: !root.isLive && count > 0
                }

                Item {
                    Layout.fillWidth: true
                    Layout.fillHeight: true

                    SkeletonGrid {
                        anchors.fill: parent
                        anchors.margins: 12
                        columns: root.columns
                        live: root.isLive
                        visible: Catalog.loading && root.displayedCount === 0
                    }

                    ColumnLayout {
                        anchors.centerIn: parent
                        spacing: 0
                        width: Math.min(parent.width - 64, 480)
                        visible: !Catalog.loading && root.displayedCount === 0

                        Icon {
                            Layout.alignment: Qt.AlignHCenter
                            name: "search-outline"
                            size: 36
                            color: Theme.textMuted
                        }

                        Text {
                            Layout.fillWidth: true
                            Layout.topMargin: 12
                            horizontalAlignment: Text.AlignHCenter
                            text: root.errorText !== "" ? root.errorText.split("\n")[0]
                                                        : qsTr("Nessun contenuto in questa categoria")
                            color: Theme.textPrimary
                            font.pixelSize: 17
                            font.weight: Font.Bold
                            wrapMode: Text.Wrap
                        }

                        Text {
                            Layout.fillWidth: true
                            Layout.topMargin: 6
                            horizontalAlignment: Text.AlignHCenter
                            text: root.errorText !== ""
                                  ? qsTr("Usa il pulsante di aggiornamento dopo aver verificato la connessione.")
                                  : qsTr("Seleziona un'altra categoria dal menu laterale o modifica la ricerca.")
                            color: Theme.textMuted
                            font.pixelSize: 13
                            wrapMode: Text.Wrap
                        }

                        Rectangle {
                            Layout.alignment: Qt.AlignHCenter
                            Layout.topMargin: 16
                            Layout.preferredWidth: retryText.implicitWidth + 32
                            Layout.preferredHeight: 44
                            radius: Theme.radiusMd
                            color: Theme.primary
                            visible: root.errorText !== ""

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

                    GridView {
                        id: grid
                        anchors.fill: parent
                        anchors.margins: 12
                        clip: true
                        model: root.itemModel
                        boundsBehavior: Flickable.StopAtBounds
                        cacheBuffer: 800
                        ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }

                        WheelHandler {
                            acceptedModifiers: Qt.ControlModifier
                            onWheel: function(event) {
                                if (event.angleDelta.y > 0)
                                    Theme.zoomIn();
                                else if (event.angleDelta.y < 0)
                                    Theme.zoomOut();
                                event.accepted = true;
                            }
                        }

                        cellWidth: Math.floor(width / root.columns)
                        cellHeight: root.isLive ? 100
                                                : Math.floor((cellWidth - 12) * 1.5) + 92

                        delegate: Item {
                            required property int index
                            required property string name
                            required property string iconUrl
                            required property string ratingText
                            required property string badgeText
                            required property string subtitle
                            required property string epgTitle
                            required property string epgStart
                            required property int epgProgress
                            required property bool isFavorite
                            required property string year
                            required property string genre
                            required property string plot

                            property bool previewShown: false
                            z: previewShown ? 5 : 0

                            width: grid.cellWidth
                            height: grid.cellHeight

                            Rectangle {
                                anchors.fill: parent
                                anchors.leftMargin: 6
                                anchors.rightMargin: 6
                                anchors.bottomMargin: 8
                                radius: Theme.radiusMd
                                color: liveHover.containsMouse ? Theme.cardHover : Theme.card
                                border.width: 1
                                border.color: liveHover.containsMouse ? Theme.borderActive
                                                                      : Theme.border
                                visible: root.isLive

                                RowLayout {
                                    anchors.fill: parent
                                    anchors.leftMargin: 11
                                    anchors.topMargin: 11
                                    anchors.bottomMargin: 11
                                    anchors.rightMargin: 48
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
                                            text: name
                                            color: Theme.textPrimary
                                            font.pixelSize: 15
                                            font.weight: Font.DemiBold
                                            wrapMode: Text.Wrap
                                            maximumLineCount: 2
                                            elide: Text.ElideRight
                                            verticalAlignment: Text.AlignVCenter
                                        }

                                        ColumnLayout {
                                            Layout.fillWidth: true
                                            spacing: 3
                                            visible: epgTitle !== ""

                                            RowLayout {
                                                Layout.fillWidth: true
                                                spacing: 6

                                                Text {
                                                    Layout.fillWidth: true
                                                    text: epgTitle
                                                    color: Theme.textSecondary
                                                    font.pixelSize: 13
                                                    font.weight: Font.Medium
                                                    elide: Text.ElideRight
                                                }

                                                Text {
                                                    text: epgStart
                                                    color: Theme.textMuted
                                                    font.pixelSize: 10
                                                    font.weight: Font.DemiBold
                                                }
                                            }

                                            Rectangle {
                                                Layout.fillWidth: true
                                                Layout.preferredHeight: 3
                                                radius: 2
                                                color: Theme.surfaceElevated
                                                visible: epgProgress >= 0

                                                Rectangle {
                                                    width: parent.width * epgProgress / 100
                                                    height: parent.height
                                                    radius: 2
                                                    color: Theme.primary
                                                }
                                            }
                                        }

                                        Rectangle {
                                            visible: epgTitle === ""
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
                                                    color: Theme.onVideo
                                                }

                                                Text {
                                                    text: qsTr("LIVE")
                                                    color: Theme.onVideo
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
                                        color: epgBtnHover.containsMouse
                                               ? Theme.glassButton : "transparent"

                                        Icon {
                                            anchors.centerIn: parent
                                            name: "calendar-outline"
                                            size: 17
                                            color: Theme.textSecondary
                                        }

                                        MouseArea {
                                            id: epgBtnHover
                                            anchors.fill: parent
                                            hoverEnabled: true
                                            cursorShape: Qt.PointingHandCursor
                                            onClicked: root.epgClicked(index)

                                            ToolTip.visible: containsMouse
                                            ToolTip.text: qsTr("Guida TV")
                                            ToolTip.delay: 600
                                        }
                                    }
                                }

                                Rectangle {
                                    anchors.right: parent.right
                                    anchors.rightMargin: 8
                                    anchors.verticalCenter: parent.verticalCenter
                                    width: 32
                                    height: 32
                                    radius: Theme.radiusMd
                                    color: favBtnHover.containsMouse
                                           ? Theme.glassButton : "transparent"
                                    z: 2

                                    Icon {
                                        anchors.centerIn: parent
                                        name: isFavorite ? "star" : "star-outline"
                                        size: 18
                                        color: isFavorite ? Theme.accentAmber
                                                          : Theme.textMuted
                                    }

                                    MouseArea {
                                        id: favBtnHover
                                        anchors.fill: parent
                                        hoverEnabled: true
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: root.favoriteClicked(
                                                       root.catalogType, index)

                                        ToolTip.visible: containsMouse
                                        ToolTip.text: isFavorite
                                            ? qsTr("Rimuovi dai preferiti")
                                            : qsTr("Aggiungi ai preferiti")
                                        ToolTip.delay: 600
                                    }
                                }

                                MouseArea {
                                    id: liveHover
                                    anchors.fill: parent
                                    anchors.rightMargin: 92
                                    hoverEnabled: true
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: root.itemClicked(root.catalogType, index)
                                }
                            }

                            Rectangle {
                                anchors.fill: parent
                                anchors.leftMargin: 6
                                anchors.rightMargin: 6
                                anchors.bottomMargin: 14
                                radius: Theme.radiusMd
                                color: posterHover.containsMouse ? Theme.cardHover : Theme.card
                                border.width: 1
                                border.color: posterHover.containsMouse ? Theme.borderActive
                                                                        : Theme.borderCard
                                clip: true
                                visible: !root.isLive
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
                                            name: root.catalogType === "series"
                                                  ? "albums-outline" : "film-outline"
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
                                            text: name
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
                                    onClicked: root.itemClicked(root.catalogType, index)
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
                                    favorite: isFavorite
                                    onPlayClicked: root.quickPlayClicked(root.catalogType, index)
                                    onFavoriteClicked: root.favoriteClicked(root.catalogType, index)
                                    onDetailsClicked: root.itemClicked(root.catalogType, index)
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
                                        onClicked: root.favoriteClicked(
                                                       root.catalogType, index)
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
