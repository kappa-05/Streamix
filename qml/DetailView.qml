import QtQuick
import Streamix

Item {
    id: root

    opacity: Detail.open ? 1 : 0
    visible: opacity > 0
    focus: Detail.open
    Behavior on opacity { NumberAnimation { duration: 180 } }

    onVisibleChanged: if (visible)
        forceActiveFocus()

    Keys.onEscapePressed: Detail.close()

    Rectangle {
        anchors.fill: parent
        color: Theme.modalOverlay

        MouseArea {
            anchors.fill: parent
        }
    }

    Rectangle {
        id: sheet

        width: Math.min(parent.width - 32, 1180)
        height: parent.height - 32
        anchors.centerIn: parent
        radius: Theme.radiusLg
        color: Theme.modalCard
        clip: true
        scale: Detail.open ? 1 : 0.985
        Behavior on scale { NumberAnimation { duration: 180 } }

        Flickable {
            id: scroller
            objectName: "detailScroller"

            anchors.fill: parent
            contentWidth: width
            contentHeight: content.height
            clip: true
            boundsBehavior: Flickable.StopAtBounds

            Column {
                id: content

                width: scroller.width

                Item {
                    id: hero

                    width: parent.width
                    height: Math.max(680, sheet.height * 0.88)

                    Image {
                        anchors.fill: parent
                        source: Detail.backdropUrl
                        fillMode: Image.PreserveAspectCrop
                        asynchronous: true
                        visible: Detail.backdropUrl !== ""
                    }

                    Rectangle {
                        anchors.fill: parent
                        gradient: Gradient {
                            GradientStop {
                                position: 0
                                color: Qt.rgba(22 / 255, 22 / 255, 24 / 255, 0.22)
                            }
                            GradientStop {
                                position: 1
                                color: Theme.modalCard
                            }
                        }
                    }

                    Rectangle {
                        anchors.top: parent.top
                        anchors.left: parent.left
                        anchors.right: parent.right
                        height: 128
                        gradient: Gradient {
                            GradientStop {
                                position: 0
                                color: Qt.rgba(0, 0, 0, 0.48)
                            }
                            GradientStop {
                                position: 1
                                color: Qt.rgba(0, 0, 0, 0)
                            }
                        }
                    }

                    Item {
                        anchors.top: parent.top
                        anchors.left: parent.left
                        anchors.right: parent.right
                        height: 72

                        Rectangle {
                            id: backButton

                            width: 40
                            height: 40
                            radius: Theme.radiusMd
                            anchors.left: parent.left
                            anchors.leftMargin: 28
                            anchors.verticalCenter: parent.verticalCenter
                            color: backMouse.containsMouse
                                ? Qt.rgba(10 / 255, 10 / 255, 12 / 255, 0.85)
                                : Qt.rgba(10 / 255, 10 / 255, 12 / 255, 0.62)
                            border.width: 1
                            border.color: backMouse.containsMouse
                                ? Qt.rgba(1, 1, 1, 0.65)
                                : Qt.rgba(1, 1, 1, 0.40)
                            Behavior on color { ColorAnimation { duration: 120 } }
                            Behavior on border.color {
                                ColorAnimation { duration: 120 }
                            }

                            Icon {
                                anchors.centerIn: parent
                                name: "arrow-back"
                                size: 20
                                color: "#ffffff"
                            }

                            MouseArea {
                                id: backMouse

                                anchors.fill: parent
                                hoverEnabled: true
                                cursorShape: Qt.PointingHandCursor
                                onClicked: Detail.close()
                            }
                        }

                        Text {
                            anchors.right: parent.right
                            anchors.rightMargin: 28
                            anchors.verticalCenter: parent.verticalCenter
                            text: "STREAMIX"
                            color: Theme.textSecondary
                            font.pixelSize: 14
                            font.weight: Font.ExtraBold
                            font.letterSpacing: 3
                        }
                    }

                    Row {
                        anchors.left: parent.left
                        anchors.right: parent.right
                        anchors.bottom: parent.bottom
                        anchors.leftMargin: 48
                        anchors.rightMargin: 48
                        anchors.bottomMargin: 28
                        spacing: 54

                        Rectangle {
                            width: 250
                            height: 375
                            radius: Theme.radiusMd
                            color: Theme.card
                            border.color: Theme.borderHighlight
                            border.width: 1
                            clip: true

                            Image {
                                anchors.fill: parent
                                anchors.margins: 1
                                source: Detail.coverUrl
                                fillMode: Image.PreserveAspectCrop
                                asynchronous: true
                            }

                            Icon {
                                anchors.centerIn: parent
                                visible: Detail.coverUrl === ""
                                name: Detail.isSeries ? "tv-outline" : "film-outline"
                                size: 48
                                color: Theme.textMuted
                            }
                        }

                        Column {
                            width: Math.min(680, hero.width - 250 - 54 - 96)
                            spacing: 14
                            anchors.bottom: parent.bottom

                            Text {
                                text: Detail.isSeries ? "SERIE TV" : "FILM"
                                color: Theme.textSecondary
                                font.pixelSize: 12
                                font.weight: Font.ExtraBold
                                font.letterSpacing: 2
                            }

                            Text {
                                width: parent.width
                                text: Detail.title
                                color: Theme.textPrimary
                                font.pixelSize: 52
                                font.weight: Font.ExtraBold
                                wrapMode: Text.Wrap
                                maximumLineCount: 3
                                elide: Text.ElideRight
                                lineHeight: 1.08
                            }

                            Row {
                                spacing: 14

                                Text {
                                    visible: Detail.releaseYear !== ""
                                    text: Detail.releaseYear
                                    color: Theme.textSecondary
                                    font.pixelSize: 14
                                    font.weight: Font.DemiBold
                                    anchors.verticalCenter: parent.verticalCenter
                                }

                                Row {
                                    visible: Detail.durationText !== ""
                                    spacing: 5
                                    anchors.verticalCenter: parent.verticalCenter

                                    Icon {
                                        name: "time-outline"
                                        size: 15
                                        color: Theme.textSecondary
                                        anchors.verticalCenter: parent.verticalCenter
                                    }

                                    Text {
                                        text: Detail.durationText
                                        color: Theme.textSecondary
                                        font.pixelSize: 14
                                        font.weight: Font.DemiBold
                                        anchors.verticalCenter: parent.verticalCenter
                                    }
                                }

                                Text {
                                    visible: Detail.genre !== ""
                                    text: Detail.genre
                                    color: Theme.textSecondary
                                    font.pixelSize: 14
                                    font.weight: Font.DemiBold
                                    elide: Text.ElideRight
                                    width: Math.min(implicitWidth, 320)
                                    anchors.verticalCenter: parent.verticalCenter
                                }

                                Row {
                                    visible: Detail.ratingText !== ""
                                    spacing: 4
                                    anchors.verticalCenter: parent.verticalCenter

                                    Icon {
                                        name: "star"
                                        size: 14
                                        color: Theme.accentAmber
                                        anchors.verticalCenter: parent.verticalCenter
                                    }

                                    Text {
                                        text: Detail.ratingText
                                        color: Theme.textSecondary
                                        font.pixelSize: 14
                                        font.weight: Font.DemiBold
                                        anchors.verticalCenter: parent.verticalCenter
                                    }
                                }
                            }

                            Row {
                                visible: Detail.tmdbUsed
                                spacing: 8

                                Rectangle {
                                    width: tmdbBadgeLabel.implicitWidth + 18
                                    height: 24
                                    radius: Theme.radiusSm
                                    color: Theme.glass
                                    border.width: 1
                                    border.color: Theme.borderHighlight

                                    Text {
                                        id: tmdbBadgeLabel
                                        anchors.centerIn: parent
                                        text: "Metadati TMDB"
                                        color: Theme.textSecondary
                                        font.pixelSize: 11
                                        font.weight: Font.Bold
                                    }
                                }

                                Text {
                                    visible: Detail.tmdbRatingText !== ""
                                    text: "★ " + Detail.tmdbRatingText + " TMDB"
                                    color: Theme.textSecondary
                                    font.pixelSize: 12
                                    font.weight: Font.DemiBold
                                    anchors.verticalCenter: parent.verticalCenter
                                }
                            }

                            Text {
                                width: parent.width
                                text: Detail.plot !== "" ? Detail.plot
                                                         : "Nessuna descrizione disponibile."
                                color: Detail.plot !== "" ? Theme.textSecondary
                                                          : Theme.textMuted
                                font.pixelSize: 15
                                font.italic: Detail.plot === ""
                                lineHeight: 1.7
                                wrapMode: Text.Wrap
                                maximumLineCount: 9
                                elide: Text.ElideRight
                            }

                            Row {
                                visible: !Detail.isSeries
                                spacing: 12
                                topPadding: 8

                                Rectangle {
                                    id: playButton

                                    width: 220
                                    height: 52
                                    radius: Theme.radiusMd
                                    color: playMouse.containsMouse ? Theme.primaryHover
                                                                   : Theme.primary
                                    clip: true

                                    Row {
                                        anchors.centerIn: parent
                                        spacing: 8

                                        Icon {
                                            name: "play"
                                            size: 18
                                            color: Theme.textOnPrimary
                                            anchors.verticalCenter: parent.verticalCenter
                                        }

                                        Text {
                                            text: Detail.hasResume
                                                ? "Riprendi · " + Detail.resumePercent + "%"
                                                : "Riproduci"
                                            color: Theme.textOnPrimary
                                            font.pixelSize: 15
                                            font.weight: Font.Bold
                                            anchors.verticalCenter: parent.verticalCenter
                                        }
                                    }

                                    Rectangle {
                                        visible: Detail.hasResume
                                        anchors.left: parent.left
                                        anchors.leftMargin: 16
                                        anchors.bottom: parent.bottom
                                        height: 4
                                        radius: 2
                                        width: (parent.width - 32)
                                            * Detail.resumePercent / 100
                                        color: Theme.accentGreen
                                    }

                                    MouseArea {
                                        id: playMouse

                                        anchors.fill: parent
                                        hoverEnabled: true
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: Detail.hasResume
                                            ? Detail.playFilmResume()
                                            : Detail.playFilm()
                                    }
                                }

                                Rectangle {
                                    visible: Detail.hasResume
                                    height: 52
                                    width: restartRow.implicitWidth + 36
                                    radius: Theme.radiusMd
                                    color: restartMouse.containsMouse
                                        ? (Theme.dark ? Qt.rgba(22/255, 22/255, 24/255, 0.92)
                                                      : Qt.rgba(1, 1, 1, 0.97))
                                        : Theme.glass
                                    border.width: 1
                                    border.color: Theme.borderHighlight

                                    Row {
                                        id: restartRow

                                        anchors.centerIn: parent
                                        spacing: 8

                                        Icon {
                                            name: "refresh"
                                            size: 16
                                            color: Theme.textPrimary
                                            anchors.verticalCenter: parent.verticalCenter
                                        }

                                        Text {
                                            text: "Ricomincia"
                                            color: Theme.textPrimary
                                            font.pixelSize: 15
                                            font.weight: Font.Bold
                                            anchors.verticalCenter: parent.verticalCenter
                                        }
                                    }

                                    MouseArea {
                                        id: restartMouse

                                        anchors.fill: parent
                                        hoverEnabled: true
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: Detail.playFilmRestart()
                                    }
                                }

                                Rectangle {
                                    height: 52
                                    width: favRow.implicitWidth + 36
                                    radius: Theme.radiusMd
                                    color: favMouse.containsMouse
                                        ? (Theme.dark ? Qt.rgba(22/255, 22/255, 24/255, 0.92)
                                                      : Qt.rgba(1, 1, 1, 0.97))
                                        : Theme.glass
                                    border.width: 1
                                    border.color: Theme.borderHighlight

                                    Row {
                                        id: favRow

                                        anchors.centerIn: parent
                                        spacing: 8

                                        Icon {
                                            name: Detail.isFavorite ? "star"
                                                                    : "star-outline"
                                            size: 20
                                            color: Detail.isFavorite
                                                ? Theme.accentAmber : Theme.textPrimary
                                            anchors.verticalCenter: parent.verticalCenter
                                        }

                                        Text {
                                            text: Detail.isFavorite
                                                ? "Nei preferiti"
                                                : "Aggiungi ai preferiti"
                                            color: Theme.textPrimary
                                            font.pixelSize: 15
                                            font.weight: Font.Bold
                                            anchors.verticalCenter: parent.verticalCenter
                                        }
                                    }

                                    MouseArea {
                                        id: favMouse

                                        anchors.fill: parent
                                        hoverEnabled: true
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: Detail.toggleFavorite()
                                    }
                                }
                            }

                            Rectangle {
                                visible: Detail.isSeries
                                height: 52
                                width: seriesFavRow.implicitWidth + 36
                                radius: Theme.radiusMd
                                color: seriesFavMouse.containsMouse
                                    ? (Theme.dark ? Qt.rgba(22/255, 22/255, 24/255, 0.92)
                                                  : Qt.rgba(1, 1, 1, 0.97))
                                    : Theme.glass
                                border.width: 1
                                border.color: Theme.borderHighlight

                                Row {
                                    id: seriesFavRow

                                    anchors.centerIn: parent
                                    spacing: 8

                                    Icon {
                                        name: Detail.isFavorite ? "star"
                                                                : "star-outline"
                                        size: 20
                                        color: Detail.isFavorite
                                            ? Theme.accentAmber : Theme.textPrimary
                                        anchors.verticalCenter: parent.verticalCenter
                                    }

                                    Text {
                                        text: Detail.isFavorite
                                            ? "Nei preferiti"
                                            : "Aggiungi ai preferiti"
                                        color: Theme.textPrimary
                                        font.pixelSize: 15
                                        font.weight: Font.Bold
                                        anchors.verticalCenter: parent.verticalCenter
                                    }
                                }

                                MouseArea {
                                    id: seriesFavMouse

                                    anchors.fill: parent
                                    hoverEnabled: true
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: Detail.toggleFavorite()
                                }
                            }
                        }
                    }
                }

                Column {
                    width: parent.width - 56
                    x: 28
                    topPadding: 38
                    bottomPadding: 80
                    spacing: 24

                    Row {
                        visible: Detail.loading
                        spacing: 10

                        Icon {
                            id: spinner

                            name: "reload"
                            size: 18
                            color: Theme.textSecondary
                            anchors.verticalCenter: parent.verticalCenter

                            RotationAnimator on rotation {
                                from: 0
                                to: 360
                                duration: 900
                                loops: Animation.Infinite
                                running: Detail.loading
                            }
                        }

                        Text {
                            text: "Caricamento dettagli..."
                            color: Theme.textSecondary
                            font.pixelSize: 14
                            anchors.verticalCenter: parent.verticalCenter
                        }
                    }

                    Row {
                        visible: Detail.errorMessage !== ""
                        spacing: 10
                        width: parent.width

                        Icon {
                            name: "alert-circle-outline"
                            size: 20
                            color: Theme.accentRed
                        }

                        Text {
                            width: parent.width - 30
                            text: Detail.errorMessage
                            color: Theme.accentRed
                            font.pixelSize: 14
                            wrapMode: Text.Wrap
                        }
                    }

                    Column {
                        width: parent.width
                        spacing: 0
                        visible: Detail.director !== "" || Detail.cast !== ""
                            || Detail.durationText !== ""

                        Repeater {
                            model: [
                                { label: "Regia", value: Detail.director },
                                { label: "Cast", value: Detail.cast },
                                { label: "Durata", value: Detail.durationText }
                            ]

                            delegate: Column {
                                required property var modelData

                                width: parent.width
                                visible: modelData.value !== ""

                                Row {
                                    width: parent.width
                                    topPadding: 10
                                    bottomPadding: 10
                                    spacing: 16

                                    Text {
                                        width: 80
                                        text: modelData.label
                                        color: Theme.textMuted
                                        font.pixelSize: 13
                                        font.weight: Font.Bold
                                    }

                                    Text {
                                        width: parent.width - 96
                                        text: modelData.value
                                        color: Theme.textSecondary
                                        font.pixelSize: 13
                                        lineHeight: 1.55
                                        wrapMode: Text.Wrap
                                    }
                                }

                                Rectangle {
                                    width: parent.width
                                    height: 1
                                    color: Theme.border
                                }
                            }
                        }
                    }

                    Column {
                        width: parent.width
                        spacing: 16
                        visible: Detail.isSeries

                        Text {
                            text: "Episodi"
                            color: Theme.textPrimary
                            font.pixelSize: 22
                            font.weight: Font.ExtraBold
                        }

                        Flow {
                            width: parent.width
                            spacing: 8

                            Repeater {
                                model: Detail.seasonsModel

                                delegate: Rectangle {
                                    required property string seasonNumber
                                    required property string name

                                    readonly property bool selected:
                                        Detail.selectedSeason === seasonNumber

                                    height: 36
                                    width: seasonLabel.implicitWidth + 28
                                    radius: Theme.radiusMd
                                    color: selected ? Theme.primaryMuted : Theme.card
                                    border.color: selected ? Theme.borderActive
                                                           : Theme.border
                                    border.width: 1

                                    Text {
                                        id: seasonLabel

                                        anchors.centerIn: parent
                                        text: name
                                        color: selected ? Theme.textPrimary
                                                        : Theme.textSecondary
                                        font.pixelSize: 13
                                        font.weight: selected ? Font.Bold
                                                              : Font.Medium
                                    }

                                    MouseArea {
                                        anchors.fill: parent
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: Detail.selectSeason(seasonNumber)
                                    }
                                }
                            }
                        }

                        Text {
                            visible: !Detail.loading && Detail.episodeCount === 0
                                && Detail.errorMessage === ""
                            text: "Nessun episodio disponibile."
                            color: Theme.textMuted
                            font.pixelSize: 14
                        }

                        Column {
                            width: parent.width
                            spacing: 4

                            Repeater {
                                model: Detail.episodesModel

                                delegate: Rectangle {
                                    required property int index
                                    required property string episodeNum
                                    required property string title
                                    required property string durationText
                                    required property string plot

                                    width: parent.width
                                    height: Math.max(68, episodeTexts.implicitHeight + 24)
                                    radius: Theme.radiusMd
                                    color: episodeMouse.containsMouse ? Theme.cardHover
                                                                      : "transparent"

                                    Row {
                                        anchors.fill: parent
                                        anchors.leftMargin: 12
                                        anchors.rightMargin: 12
                                        spacing: 16

                                        Rectangle {
                                            width: 64
                                            height: 40
                                            radius: Theme.radiusMd
                                            color: Theme.primaryMuted
                                            anchors.verticalCenter: parent.verticalCenter

                                            Icon {
                                                anchors.centerIn: parent
                                                name: "play"
                                                size: 16
                                                color: Theme.textPrimary
                                            }
                                        }

                                        Column {
                                            id: episodeTexts

                                            width: parent.width - 64 - 16 - 32 - 32
                                            spacing: 3
                                            anchors.verticalCenter: parent.verticalCenter

                                            Text {
                                                width: parent.width
                                                text: episodeNum + ". " + title
                                                color: Theme.textPrimary
                                                font.pixelSize: 15
                                                font.weight: Font.DemiBold
                                                elide: Text.ElideRight
                                            }

                                            Text {
                                                width: parent.width
                                                visible: durationText !== "" || plot !== ""
                                                text: durationText !== "" && plot !== ""
                                                    ? durationText + " · " + plot
                                                    : (durationText !== "" ? durationText
                                                                           : plot)
                                                color: Theme.textMuted
                                                font.pixelSize: 13
                                                elide: Text.ElideRight
                                                maximumLineCount: 2
                                                wrapMode: Text.Wrap
                                            }
                                        }

                                        Icon {
                                            name: "play-circle-outline"
                                            size: 26
                                            color: Theme.textSecondary
                                            anchors.verticalCenter: parent.verticalCenter
                                        }
                                    }

                                    MouseArea {
                                        id: episodeMouse

                                        anchors.fill: parent
                                        hoverEnabled: true
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: Detail.playEpisode(index)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
