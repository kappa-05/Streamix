import QtQuick
import Streamix
import QtQuick.Controls
import QtQuick.Layouts

Item {
    id: root

    signal navigate(string tab)

    Flickable {
        id: scroller
        objectName: "homeScroller"
        anchors.fill: parent
        contentWidth: width
        contentHeight: content.height
        clip: true
        boundsBehavior: Flickable.StopAtBounds
        ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }

        WheelHandler {
            acceptedModifiers: Qt.ControlModifier
            onWheel: function(event) {
                Theme.zoomByWheel(event.angleDelta.y, event.pixelDelta.y);
                event.accepted = true;
            }
        }

        Column {
            id: content
            width: scroller.width
            bottomPadding: 36
            spacing: 0

            Item {
                width: parent.width
                height: 520
                visible: Library.heroVisible

                Image {
                    anchors.fill: parent
                    source: Library.heroPoster
                    fillMode: Image.PreserveAspectCrop
                    asynchronous: true
                    cache: true
                }

                Rectangle {
                    anchors.fill: parent
                    gradient: Gradient {
                        GradientStop { position: 0; color: Qt.rgba(0, 0, 0, 0.45) }
                        GradientStop { position: 0.3; color: "transparent" }
                        GradientStop { position: 0.55; color: Qt.rgba(0, 0, 0, 0.55) }
                        GradientStop { position: 0.85; color: Qt.rgba(0, 0, 0, 0.78) }
                        GradientStop { position: 1; color: Theme.background }
                    }
                }

                Column {
                    anchors.left: parent.left
                    anchors.right: parent.right
                    anchors.bottom: parent.bottom
                    anchors.leftMargin: 32
                    anchors.rightMargin: 32
                    anchors.bottomMargin: 28
                    spacing: 8

                    Text {
                        text: Library.heroKicker
                        color: Theme.onVideo
                        font.pixelSize: 13
                        font.weight: Font.Bold
                        font.letterSpacing: 2
                    }

                    Text {
                        width: parent.width
                        text: Library.heroTitle
                        color: Theme.onVideo
                        font.pixelSize: 44
                        font.weight: Font.ExtraBold
                        wrapMode: Text.Wrap
                        maximumLineCount: 2
                        elide: Text.ElideRight
                        lineHeight: 1.08
                    }

                    Text {
                        visible: Library.heroMeta !== ""
                        text: Library.heroMeta
                        color: Theme.onVideoSecondary
                        font.pixelSize: 13
                    }

                    Text {
                        width: Math.min(parent.width, 520)
                        visible: Library.heroPlot !== ""
                        text: Library.heroPlot
                        color: Theme.onVideoSecondary
                        font.pixelSize: 15
                        lineHeight: 1.4
                        wrapMode: Text.Wrap
                        maximumLineCount: 3
                        elide: Text.ElideRight
                    }

                    Row {
                        spacing: 10
                        topPadding: 8

                        Rectangle {
                            width: heroPrimaryRow.implicitWidth + 40
                            height: 44
                            radius: Theme.radiusMd
                            color: heroPrimaryHover.containsMouse ? Theme.primaryHover
                                                                   : Theme.primary

                            Row {
                                id: heroPrimaryRow
                                anchors.centerIn: parent
                                spacing: 8

                                Icon {
                                    name: Library.heroPrimaryLabel === "Vedi dettagli"
                                          ? "information-circle-outline" : "play"
                                    size: 18
                                    color: Theme.textOnPrimary
                                }

                                Text {
                                    text: Library.heroPrimaryLabel
                                    color: Theme.textOnPrimary
                                    font.pixelSize: 15
                                    font.weight: Font.Bold
                                }
                            }

                            MouseArea {
                                id: heroPrimaryHover
                                anchors.fill: parent
                                hoverEnabled: true
                                cursorShape: Qt.PointingHandCursor
                                onClicked: Library.heroPrimary()
                            }
                        }

                        Rectangle {
                            visible: Library.heroShowMoreInfo
                            width: heroInfoRow.implicitWidth + 40
                            height: 44
                            radius: Theme.radiusMd
                            color: heroInfoHover.containsMouse ? Qt.rgba(1, 1, 1, 0.28)
                                                                : Qt.rgba(1, 1, 1, 0.18)
                            border.width: 1
                            border.color: Qt.rgba(1, 1, 1, 0.25)

                            Row {
                                id: heroInfoRow
                                anchors.centerIn: parent
                                spacing: 8

                                Icon {
                                    name: "information-circle-outline"
                                    size: 18
                                    color: Theme.onVideo
                                }

                                Text {
                                    text: qsTr("Più info")
                                    color: Theme.onVideo
                                    font.pixelSize: 15
                                    font.weight: Font.DemiBold
                                }
                            }

                            MouseArea {
                                id: heroInfoHover
                                anchors.fill: parent
                                hoverEnabled: true
                                cursorShape: Qt.PointingHandCursor
                                onClicked: Library.heroMoreInfo()
                            }
                        }
                    }
                }
            }

            Column {
                width: parent.width
                leftPadding: 20
                topPadding: 22
                bottomPadding: 18
                spacing: 3
                visible: !Library.heroVisible

                Text {
                    text: qsTr("LA TUA LIBRERIA")
                    color: Theme.primary
                    font.pixelSize: 10
                    font.weight: Font.ExtraBold
                    font.letterSpacing: 2
                }

                Text {
                    text: qsTr("Home")
                    color: Theme.textPrimary
                    font.pixelSize: 28
                    font.weight: Font.ExtraBold
                }
            }

            Rectangle {
                width: parent.width - 32
                x: 16
                height: bannerRow.implicitHeight + 28
                radius: Theme.radiusMd
                color: Theme.surface
                border.width: 1
                border.color: Theme.border
                visible: Library.homeError !== "" && !Library.homeLoading
                         && Library.homeHasContent

                RowLayout {
                    id: bannerRow
                    anchors.fill: parent
                    anchors.margins: 14
                    spacing: 12

                    Icon {
                        name: "cloud-offline-outline"
                        size: 22
                        color: Theme.textPrimary
                    }

                    ColumnLayout {
                        Layout.fillWidth: true
                        spacing: 2

                        Text {
                            text: qsTr("Catalogo non aggiornato")
                            color: Theme.textPrimary
                            font.pixelSize: 14
                            font.weight: Font.Bold
                        }

                        Text {
                            Layout.fillWidth: true
                            text: Library.homeError.split("\n")[0]
                            color: Theme.textSecondary
                            font.pixelSize: 13
                            wrapMode: Text.Wrap
                        }
                    }

                    Rectangle {
                        Layout.preferredWidth: bannerRetryText.implicitWidth + 32
                        Layout.preferredHeight: 38
                        radius: Theme.radiusMd
                        color: Theme.primary

                        Text {
                            id: bannerRetryText
                            anchors.centerIn: parent
                            text: qsTr("Riprova")
                            color: Theme.textOnPrimary
                            font.pixelSize: 13
                            font.weight: Font.ExtraBold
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
                width: parent.width
                height: Library.homeError !== "" && Library.homeHasContent ? 20 : 0
            }

            ContinueWatchingRow {
                width: parent.width
                filter: "all"
                visible: AppSettings.showContinueRow && count > 0
            }

            Item {
                width: parent.width
                height: AppSettings.showContinueRow
                        && Library.historyCount > 0 ? 20 : 0
            }

            component PosterSection: Column {
                id: section

                property string title: ""
                property string icon: ""
                property string sectionKey: ""
                property var rowModel: null
                property string destination: ""
                property string subtitle: ""
                property bool rowVisible: true

                width: content.width
                spacing: 12
                bottomPadding: 28
                visible: rowVisible && rowModel !== null && rowModel.count > 0

                RowLayout {
                    width: parent.width - 36
                    x: 18
                    spacing: 9

                    Icon {
                        name: section.icon
                        size: 19
                        color: Theme.primary
                    }

                    Text {
                        text: section.title
                        color: Theme.textPrimary
                        font.pixelSize: 24
                        font.weight: Font.Bold
                    }

                    Item { Layout.fillWidth: true }

                    Text {
                        visible: section.subtitle !== ""
                        text: section.subtitle
                        color: Theme.textMuted
                        font.pixelSize: 11
                        font.weight: Font.DemiBold
                    }

                    Item {
                        visible: section.destination !== ""
                        implicitWidth: seeAllRow.implicitWidth
                        implicitHeight: seeAllRow.implicitHeight

                        Row {
                            id: seeAllRow
                            spacing: 3

                            Text {
                                text: qsTr("Vedi tutti")
                                color: Theme.primary
                                font.pixelSize: 12
                                font.weight: Font.Bold
                            }

                            Icon {
                                name: "chevron-forward"
                                size: 15
                                color: Theme.primary
                            }
                        }

                        MouseArea {
                            anchors.fill: parent
                            cursorShape: Qt.PointingHandCursor
                            onClicked: root.navigate(section.destination)
                        }
                    }
                }

                ListView {
                    width: parent.width
                    height: 142 * Theme.gridScale * 1.5 + 58
                    orientation: ListView.Horizontal
                    spacing: 12
                    clip: true
                    model: section.rowModel
                    boundsBehavior: Flickable.StopAtBounds
                    leftMargin: 16
                    rightMargin: 16
                    ScrollBar.horizontal: ScrollBar { policy: ScrollBar.AsNeeded }

                    delegate: Item {
                        required property int index
                        required property string type
                        required property string title
                        required property string subtitle
                        required property string iconUrl
                        required property string ratingText
                        required property string badgeText
                        required property string year
                        required property bool isFavorite
                        required property string genre
                        required property string plot
                        property bool previewShown: false
                        z: previewShown ? 5 : 0
                        scale: previewShown ? 1.03 : 1
                        transformOrigin: Item.Center
                        Behavior on scale { NumberAnimation { duration: 160 } }

                        width: 142 * Theme.gridScale
                        height: 142 * Theme.gridScale * 1.5 + 58

                        HoverHandler {
                            id: posterHoverHandler
                        }

                        Rectangle {
                            anchors.fill: parent
                            radius: Theme.radiusMd
                            color: posterHoverHandler.hovered ? Theme.cardHover : Theme.card
                            border.width: 1
                            border.color: posterHoverHandler.hovered
                                          ? Theme.borderActive : Theme.borderCard
                        }

                        Column {
                            width: parent.width
                            spacing: 0

                            Rectangle {
                                x: 1
                                y: 1
                                width: parent.width - 2
                                height: (parent.width - 2) * 1.5
                                radius: Theme.radiusSm
                                color: Theme.surface
                                clip: true

                                Image {
                                    anchors.fill: parent
                                    source: iconUrl
                                    fillMode: Image.PreserveAspectCrop
                                    asynchronous: true
                                    cache: true
                                    sourceSize.width: 284
                                    visible: status === Image.Ready
                                }

                                Icon {
                                    anchors.centerIn: parent
                                    name: type === "series" ? "albums-outline"
                                                            : "film-outline"
                                    size: 30
                                    color: Theme.textMuted
                                    visible: iconUrl === ""
                                }

                                Rectangle {
                                    anchors.top: parent.top
                                    anchors.left: parent.left
                                    anchors.margins: 7
                                    width: newBadgeText.implicitWidth + 14
                                    height: 18
                                    radius: Theme.radiusSm
                                    color: Theme.primary
                                    visible: badgeText === "NUOVO"

                                    Text {
                                        id: newBadgeText
                                        anchors.centerIn: parent
                                        text: qsTr("NUOVO")
                                        color: Theme.textOnPrimary
                                        font.pixelSize: 9
                                        font.weight: Font.ExtraBold
                                        font.letterSpacing: 0.5
                                    }
                                }

                                Rectangle {
                                    anchors.top: parent.top
                                    anchors.right: parent.right
                                    anchors.topMargin: 40
                                    anchors.rightMargin: 7
                                    width: ratingRow.implicitWidth + 12
                                    height: 18
                                    radius: Theme.radiusSm
                                    color: Qt.rgba(0, 0, 0, 0.8)
                                    visible: ratingText !== ""

                                    Row {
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
                                            color: Theme.onVideo
                                            font.pixelSize: 10
                                            font.weight: Font.Bold
                                        }
                                    }
                                }
                            }

                            Text {
                                width: parent.width
                                leftPadding: 8
                                rightPadding: 8
                                topPadding: 8
                                text: title
                                color: Theme.textPrimary
                                font.pixelSize: 12
                                font.weight: Font.DemiBold
                                wrapMode: Text.Wrap
                                maximumLineCount: 2
                                elide: Text.ElideRight
                            }

                            Text {
                                width: parent.width
                                leftPadding: 8
                                rightPadding: 8
                                topPadding: 2
                                visible: section.sectionKey === "new"
                                         ? subtitle !== "" : year !== ""
                                text: section.sectionKey === "new" ? subtitle : year
                                color: Theme.textMuted
                                font.pixelSize: 10
                                elide: Text.ElideRight
                            }
                        }

                        MouseArea {
                            anchors.fill: parent
                            cursorShape: Qt.PointingHandCursor
                            onClicked: Library.openCard(section.sectionKey, index)
                        }

                        Timer {
                            interval: 400
                            running: posterHoverHandler.hovered && !previewShown
                            onTriggered: previewShown = true
                        }
                        Timer {
                            interval: 300
                            running: previewShown && !posterHoverHandler.hovered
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
                            onPlayClicked: Library.playCard(section.sectionKey, index)
                            onFavoriteClicked: Library.toggleCardFavorite(section.sectionKey, index)
                            onDetailsClicked: Library.openCard(section.sectionKey, index)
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
                                                  : Theme.onVideo
                            }

                            MouseArea {
                                anchors.fill: parent
                                cursorShape: Qt.PointingHandCursor
                                onClicked: Library.toggleCardFavorite(
                                               section.sectionKey, index)
                            }
                        }
                    }
                }
            }


            component LiveSection: Column {
                id: liveSection

                property string title: ""
                property string icon: ""
                property string sectionKey: ""
                property var rowModel: null
                property bool rowVisible: true
                property bool removable: false

                width: content.width
                spacing: 12
                bottomPadding: 28
                visible: rowVisible && rowModel !== null && rowModel.count > 0

                RowLayout {
                    width: parent.width - 36
                    x: 18
                    spacing: 9

                    Icon {
                        name: liveSection.icon
                        size: 19
                        color: Theme.primary
                    }

                    Text {
                        text: liveSection.title
                        color: Theme.textPrimary
                        font.pixelSize: 24
                        font.weight: Font.Bold
                    }

                    Item { Layout.fillWidth: true }

                    Item {
                        implicitWidth: liveSeeAllRow.implicitWidth
                        implicitHeight: liveSeeAllRow.implicitHeight

                        Row {
                            id: liveSeeAllRow
                            spacing: 3

                            Text {
                                text: qsTr("Vedi tutti")
                                color: Theme.primary
                                font.pixelSize: 12
                                font.weight: Font.Bold
                            }

                            Icon {
                                name: "chevron-forward"
                                size: 15
                                color: Theme.primary
                            }
                        }

                        MouseArea {
                            anchors.fill: parent
                            cursorShape: Qt.PointingHandCursor
                            onClicked: root.navigate("live")
                        }
                    }
                }

                ListView {
                    width: parent.width
                    height: 196 * Theme.gridScale
                    orientation: ListView.Horizontal
                    spacing: 12
                    clip: true
                    model: liveSection.rowModel
                    boundsBehavior: Flickable.StopAtBounds
                    leftMargin: 16
                    rightMargin: 16
                    ScrollBar.horizontal: ScrollBar { policy: ScrollBar.AsNeeded }

                    delegate: Rectangle {
                        required property int index
                        required property string title
                        required property string subtitle
                        required property string detailText
                        required property string iconUrl
                        required property int progressPercent
                        required property bool isFavorite

                        width: 262 * Theme.gridScale
                        height: 184 * Theme.gridScale
                        radius: Theme.radiusMd
                        color: liveCardHover.containsMouse ? Theme.cardHover
                                                           : Theme.card
                        border.width: 1
                        border.color: liveCardHover.containsMouse
                                      ? Theme.borderActive : Theme.borderCard
                        clip: true

                        ColumnLayout {
                            anchors.fill: parent
                            spacing: 0

                            Rectangle {
                                Layout.fillWidth: true
                                Layout.leftMargin: 1
                                Layout.rightMargin: 1
                                Layout.topMargin: 1
                                Layout.preferredHeight: 104 * Theme.gridScale
                                radius: Theme.radiusSm
                                color: Theme.surface
                                clip: true

                                Image {
                                    anchors.fill: parent
                                    anchors.margins: 14
                                    source: iconUrl
                                    fillMode: Image.PreserveAspectFit
                                    asynchronous: true
                                    cache: true
                                    sourceSize.width: 420
                                    visible: status === Image.Ready
                                }

                                Icon {
                                    anchors.centerIn: parent
                                    name: "tv-outline"
                                    size: 32
                                    color: Theme.textMuted
                                    visible: iconUrl === ""
                                }

                                Rectangle {
                                    anchors.top: parent.top
                                    anchors.left: parent.left
                                    anchors.margins: 7
                                    width: liveBadgeText.implicitWidth + 14
                                    height: 18
                                    radius: Theme.radiusSm
                                    color: Theme.liveRed

                                    Text {
                                        id: liveBadgeText
                                        anchors.centerIn: parent
                                        text: qsTr("LIVE")
                                        color: "#ffffff"
                                        font.pixelSize: 9
                                        font.weight: Font.ExtraBold
                                        font.letterSpacing: 0.5
                                    }
                                }
                            }

                            Text {
                                Layout.fillWidth: true
                                Layout.leftMargin: 10
                                Layout.rightMargin: 10
                                Layout.topMargin: 8
                                text: title
                                color: Theme.textPrimary
                                font.pixelSize: 13
                                font.weight: Font.DemiBold
                                elide: Text.ElideRight
                                maximumLineCount: 1
                            }

                            Text {
                                Layout.fillWidth: true
                                Layout.leftMargin: 10
                                Layout.rightMargin: 10
                                Layout.topMargin: 2
                                text: subtitle !== "" ? subtitle : detailText
                                color: Theme.textMuted
                                font.pixelSize: 11
                                elide: Text.ElideRight
                                maximumLineCount: 1
                                visible: text !== ""
                            }

                            Item { Layout.fillHeight: true }

                            Rectangle {
                                Layout.fillWidth: true
                                Layout.leftMargin: 10
                                Layout.rightMargin: 10
                                Layout.bottomMargin: 10
                                Layout.preferredHeight: 4
                                radius: 2
                                color: Theme.surfaceElevated
                                visible: progressPercent >= 0

                                Rectangle {
                                    width: parent.width
                                           * Math.max(0, Math.min(100, progressPercent)) / 100
                                    height: parent.height
                                    radius: 2
                                    color: Theme.liveRed
                                }
                            }
                        }

                        MouseArea {
                            id: liveCardHover
                            anchors.fill: parent
                            hoverEnabled: true
                            cursorShape: Qt.PointingHandCursor
                            onClicked: Library.openCard(liveSection.sectionKey,
                                                        index)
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
                            visible: !liveSection.removable

                            Icon {
                                anchors.centerIn: parent
                                name: isFavorite ? "star" : "star-outline"
                                size: 16
                                color: isFavorite ? Theme.accentAmber
                                                  : Theme.onVideo
                            }

                            MouseArea {
                                anchors.fill: parent
                                cursorShape: Qt.PointingHandCursor
                                onClicked: Library.toggleCardFavorite(
                                               liveSection.sectionKey, index)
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
                            visible: liveSection.removable

                            Icon {
                                anchors.centerIn: parent
                                name: "close"
                                size: 15
                                color: Theme.onVideo
                            }

                            MouseArea {
                                anchors.fill: parent
                                cursorShape: Qt.PointingHandCursor
                                onClicked: Library.removeRecentLive(index)
                            }
                        }
                    }
                }
            }

            LiveSection {
                title: qsTr("Preferiti live ora in onda")
                icon: "star"
                sectionKey: "favoriteLive"
                rowVisible: AppSettings.showFavoriteLiveRow
                rowModel: Library.favoriteLiveModel
            }

            LiveSection {
                title: qsTr("Canali visti di recente")
                icon: "time-outline"
                sectionKey: "recentLive"
                rowVisible: AppSettings.showRecentLiveRow
                rowModel: Library.recentLiveModel
                removable: true
            }

            PosterSection {
                title: qsTr("Novità")
                icon: "sparkles"
                sectionKey: "new"
                rowVisible: AppSettings.showNewRow
                rowModel: Library.newModel
                subtitle: qsTr("Ultimi 30 giorni")
            }

            PosterSection {
                title: qsTr("Film")
                icon: "film-outline"
                sectionKey: "film"
                rowVisible: AppSettings.showFilmRow
                rowModel: Library.filmModel
                destination: "vod"
            }

            PosterSection {
                title: qsTr("Serie TV")
                icon: "albums-outline"
                sectionKey: "series"
                rowVisible: AppSettings.showSeriesRow
                rowModel: Library.seriesModel
                destination: "series"
            }

            SkeletonGrid {
                x: 16
                width: parent.width - 32
                height: 430
                columns: Math.max(1, Math.floor(width / (154 * Theme.gridScale)))
                cellTargetWidth: width / columns
                visible: Library.homeLoading
            }

            Column {
                width: parent.width
                topPadding: 48
                spacing: 0
                visible: !Library.homeLoading && !Library.homeHasContent

                Icon {
                    anchors.horizontalCenter: parent.horizontalCenter
                    name: Library.homeError !== "" ? "cloud-offline-outline"
                                                   : "library-outline"
                    size: 38
                    color: Theme.textMuted
                }

                Text {
                    anchors.horizontalCenter: parent.horizontalCenter
                    topPadding: 12
                    text: Library.homeError !== "" ? qsTr("Catalogo non caricato")
                                                   : qsTr("La tua Home è pronta")
                    color: Theme.textPrimary
                    font.pixelSize: 18
                    font.weight: Font.Bold
                }

                Text {
                    width: Math.min(parent.width - 60, 360)
                    anchors.horizontalCenter: parent.horizontalCenter
                    topPadding: 7
                    horizontalAlignment: Text.AlignHCenter
                    text: Library.homeError !== ""
                          ? Library.homeError.split("\n")[0]
                          : qsTr("Quando il catalogo sarà disponibile, troverai qui film, serie e contenuti da riprendere.")
                    color: Theme.textMuted
                    font.pixelSize: 13
                    lineHeight: 1.45
                    wrapMode: Text.Wrap
                }

                Rectangle {
                    anchors.horizontalCenter: parent.horizontalCenter
                    width: emptyPrimaryText.implicitWidth + 32
                    height: 40
                    radius: Theme.radiusMd
                    color: Theme.primary
                    visible: Library.homeError !== ""

                    Text {
                        id: emptyPrimaryText
                        anchors.centerIn: parent
                        text: qsTr("Riprova")
                        color: Theme.textOnPrimary
                        font.pixelSize: 12
                        font.weight: Font.ExtraBold
                    }

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: Catalog.refresh()
                    }
                }

                Item { width: 1; height: 18 }

                Rectangle {
                    anchors.horizontalCenter: parent.horizontalCenter
                    width: emptyLiveText.implicitWidth + 32
                    height: 40
                    radius: Theme.radiusMd
                    color: Library.homeError !== "" ? Theme.glassButton : Theme.primary
                    border.width: Library.homeError !== "" ? 1 : 0
                    border.color: Theme.borderHighlight

                    Text {
                        id: emptyLiveText
                        anchors.centerIn: parent
                        text: qsTr("Vai alla TV in diretta")
                        color: Library.homeError !== "" ? Theme.textPrimary
                                                        : Theme.textOnPrimary
                        font.pixelSize: 12
                        font.weight: Font.ExtraBold
                    }

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: root.navigate("live")
                    }
                }
            }
        }
    }

}
