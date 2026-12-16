import QtQuick
import Streamix
import QtQuick.Controls
import QtQuick.Layouts

Item {
    id: root

    signal openLogin()
    signal logout()

    component ChoiceChips: Flow {
        id: chips
        property var options: []
        property string selected: ""
        signal chosen(string value)
        spacing: 6

        Repeater {
            model: chips.options
            delegate: Rectangle {
                required property var modelData
                readonly property bool isSelected: chips.selected === modelData.id
                width: chipLabel.implicitWidth + 28
                height: 36
                radius: Theme.radiusMd
                color: isSelected ? Theme.primary : Theme.glassButton
                border.width: 1
                border.color: isSelected ? Theme.primary : Theme.border

                Text {
                    id: chipLabel
                    anchors.centerIn: parent
                    text: modelData.label
                    color: isSelected ? Theme.textOnPrimary : Theme.textPrimary
                    font.pixelSize: 12
                    font.weight: Font.Bold
                }
                MouseArea {
                    anchors.fill: parent
                    cursorShape: Qt.PointingHandCursor
                    onClicked: chips.chosen(modelData.id)
                }
            }
        }
    }

    component ToggleRow: RowLayout {
        id: toggleRow
        property string label: ""
        property bool checked: false
        signal toggled(bool value)
        spacing: 10

        Text {
            Layout.fillWidth: true
            text: toggleRow.label
            color: Theme.textPrimary
            font.pixelSize: 13
            font.weight: Font.DemiBold
            wrapMode: Text.Wrap
        }

        Rectangle {
            Layout.preferredWidth: 48
            Layout.preferredHeight: 28
            radius: Theme.radiusMd
            color: toggleRow.checked ? Theme.primary : Theme.surfaceElevated
            border.width: 1
            border.color: toggleRow.checked ? Theme.primary : Theme.border

            Rectangle {
                width: 20
                height: 20
                radius: Theme.radiusSm
                x: toggleRow.checked ? parent.width - width - 4 : 4
                anchors.verticalCenter: parent.verticalCenter
                color: toggleRow.checked ? Theme.textOnPrimary
                                         : Theme.textSecondary
                Behavior on x { NumberAnimation { duration: 140 } }
            }

            MouseArea {
                anchors.fill: parent
                cursorShape: Qt.PointingHandCursor
                onClicked: toggleRow.toggled(!toggleRow.checked)
            }
        }
    }


    Flickable {
        id: scroller
        anchors.fill: parent
        contentWidth: width
        contentHeight: content.height
        clip: true
        boundsBehavior: Flickable.StopAtBounds
        ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }

        ColumnLayout {
            id: content
            width: Math.min(scroller.width, 920)
            x: (scroller.width - width) / 2
            spacing: 0

            ColumnLayout {
                Layout.fillWidth: true
                Layout.margins: 24
                Layout.bottomMargin: 0
                spacing: 0

                Text {
                    text: qsTr("PERSONALIZZAZIONE")
                    color: Theme.primary
                    font.pixelSize: 10
                    font.weight: Font.ExtraBold
                    font.letterSpacing: 1.8
                }

                Text {
                    Layout.topMargin: 7
                    text: qsTr("Impostazioni")
                    color: Theme.textPrimary
                    font.pixelSize: 30
                    font.weight: Font.ExtraBold
                }

                Text {
                    Layout.topMargin: 6
                    Layout.bottomMargin: 24
                    text: qsTr("Gestisci l’aspetto e le preferenze di Streamix.")
                    color: Theme.textSecondary
                    font.pixelSize: 13
                }


                Rectangle {
                    Layout.fillWidth: true
                    Layout.bottomMargin: 16
                    implicitHeight: appearanceSection.implicitHeight + 36
                    radius: Theme.radiusMd
                    color: Theme.card
                    border.width: 1
                    border.color: Theme.border

                    ColumnLayout {
                        id: appearanceSection
                        anchors.fill: parent
                        anchors.margins: 18
                        spacing: 0

                        RowLayout {
                            Layout.bottomMargin: 14
                            spacing: 9

                            Icon {
                                name: "options-outline"
                                size: 19
                                color: Theme.primary
                            }
                            Text {
                                text: qsTr("Aspetto")
                                color: Theme.textPrimary
                                font.pixelSize: 16
                                font.weight: Font.Bold
                            }
                        }

                        Text {
                            text: qsTr("Tema")
                            color: Theme.textSecondary
                            font.pixelSize: 12
                            font.weight: Font.DemiBold
                        }

                        RowLayout {
                            Layout.topMargin: 8
                            spacing: 6

                            Repeater {
                                model: [
                                    { id: "dark", label: qsTr("Scuro") },
                                    { id: "light", label: qsTr("Chiaro") },
                                    { id: "system", label: qsTr("Sistema") }
                                ]

                                delegate: Rectangle {
                                    required property var modelData
                                    readonly property bool selected:
                                        Theme.themeMode === modelData.id
                                    Layout.preferredWidth: themeLabel.implicitWidth + 28
                                    Layout.preferredHeight: 36
                                    radius: Theme.radiusMd
                                    color: selected ? Theme.primary : Theme.glassButton
                                    border.width: 1
                                    border.color: selected ? Theme.primary : Theme.border

                                    Text {
                                        id: themeLabel
                                        anchors.centerIn: parent
                                        text: modelData.label
                                        color: selected ? Theme.textOnPrimary
                                                        : Theme.textPrimary
                                        font.pixelSize: 12
                                        font.weight: Font.Bold
                                    }
                                    MouseArea {
                                        anchors.fill: parent
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: Theme.themeMode = modelData.id
                                    }
                                }
                            }
                        }

                        Text {
                            Layout.topMargin: 18
                            text: qsTr("Colore accento")
                            color: Theme.textSecondary
                            font.pixelSize: 12
                            font.weight: Font.DemiBold
                        }

                        RowLayout {
                            Layout.topMargin: 8
                            spacing: 8

                            Repeater {
                                model: [
                                    { id: "white", label: qsTr("Bianco") },
                                    { id: "blue", label: qsTr("Blu") },
                                    { id: "green", label: qsTr("Verde") },
                                    { id: "violet", label: qsTr("Viola") },
                                    { id: "orange", label: qsTr("Arancio") },
                                    { id: "red", label: qsTr("Rosso") }
                                ]

                                delegate: Rectangle {
                                    required property var modelData
                                    readonly property bool selected:
                                        Theme.accent === modelData.id
                                    Layout.preferredWidth: 36
                                    Layout.preferredHeight: 36
                                    radius: Theme.radiusMd
                                    color: Theme.accentColors[modelData.id]
                                    border.width: selected ? 2 : 1
                                    border.color: selected ? Theme.textPrimary
                                                           : Theme.border

                                    Icon {
                                        anchors.centerIn: parent
                                        name: "checkmark"
                                        size: 16
                                        color: modelData.id === "white"
                                               ? Theme.textOnPrimary : "#ffffff"
                                        visible: selected
                                    }
                                    MouseArea {
                                        id: accentHover
                                        anchors.fill: parent
                                        hoverEnabled: true
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: Theme.accent = modelData.id
                                        ToolTip.visible: containsMouse
                                        ToolTip.text: modelData.label
                                        ToolTip.delay: 500
                                    }
                                }
                            }
                        }

                        RowLayout {
                            Layout.fillWidth: true
                            Layout.topMargin: 18
                            spacing: 10

                            Text {
                                text: qsTr("Dimensione card")
                                color: Theme.textSecondary
                                font.pixelSize: 12
                                font.weight: Font.DemiBold
                            }
                            Item { Layout.fillWidth: true }
                            Text {
                                text: Theme.gridScale <= 0.85 ? qsTr("Compatta")
                                      : Theme.gridScale < 1.15 ? qsTr("Normale")
                                      : Theme.gridScale < 1.35 ? qsTr("Grande")
                                      : qsTr("Molto grande")
                                color: Theme.textPrimary
                                font.pixelSize: 12
                                font.weight: Font.Bold
                            }
                            Text {
                                text: Math.round(Theme.gridScale * 100) + "%"
                                color: Theme.textMuted
                                font.pixelSize: 12
                            }
                        }

                        Slider {
                            id: zoomSlider
                            Layout.fillWidth: true
                            Layout.topMargin: 6
                            from: 0.8
                            to: 1.4
                            stepSize: 0.1
                            snapMode: Slider.SnapAlways
                            value: Theme.gridScale
                            onMoved: Theme.setGridScale(value)

                            background: Rectangle {
                                x: zoomSlider.leftPadding
                                y: zoomSlider.topPadding + zoomSlider.availableHeight / 2 - height / 2
                                width: zoomSlider.availableWidth
                                height: 4
                                radius: 2
                                color: Theme.surfaceElevated

                                Rectangle {
                                    width: zoomSlider.visualPosition * parent.width
                                    height: parent.height
                                    radius: 2
                                    color: Theme.primary
                                }
                            }

                            handle: Rectangle {
                                x: zoomSlider.leftPadding
                                   + zoomSlider.visualPosition
                                     * (zoomSlider.availableWidth - width)
                                y: zoomSlider.topPadding + zoomSlider.availableHeight / 2
                                   - height / 2
                                width: 18
                                height: 18
                                radius: Theme.radiusSm
                                color: Theme.primary
                                border.width: 1
                                border.color: Theme.borderHighlight
                            }
                        }

                        Text {
                            Layout.topMargin: 4
                            text: qsTr("Vale per Canali Live, Film, Serie, Preferiti, Cerca e Home. Nelle griglie puoi usare anche Ctrl+rotella.")
                            color: Theme.textMuted
                            font.pixelSize: 11
                            wrapMode: Text.Wrap
                            Layout.fillWidth: true
                        }
                    }
                }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.bottomMargin: 16
                    implicitHeight: startupSection.implicitHeight + 36
                    radius: Theme.radiusMd
                    color: Theme.card
                    border.width: 1
                    border.color: Theme.border

                    ColumnLayout {
                        id: startupSection
                        anchors.fill: parent
                        anchors.margins: 18
                        spacing: 0

                        RowLayout {
                            Layout.bottomMargin: 14
                            spacing: 9

                            Icon {
                                name: "home-outline"
                                size: 19
                                color: Theme.primary
                            }
                            Text {
                                text: qsTr("Avvio")
                                color: Theme.textPrimary
                                font.pixelSize: 16
                                font.weight: Font.Bold
                            }
                        }

                        Text {
                            text: qsTr("Sezione iniziale")
                            color: Theme.textSecondary
                            font.pixelSize: 12
                            font.weight: Font.DemiBold
                        }

                        ChoiceChips {
                            Layout.fillWidth: true
                            Layout.topMargin: 8
                            selected: AppSettings.startupSection
                            options: [
                                { id: "home", label: qsTr("Home") },
                                { id: "last", label: qsTr("Ultima sezione usata") },
                                { id: "live", label: qsTr("Canali Live") },
                                { id: "vod", label: qsTr("Film VOD") },
                                { id: "series", label: qsTr("Serie TV") },
                                { id: "search", label: qsTr("Cerca") },
                                { id: "favorites", label: qsTr("Preferiti") },
                                { id: "epg", label: qsTr("Guida TV") },
                                { id: "settings", label: qsTr("Impostazioni") }
                            ]
                            onChosen: function(value) {
                                AppSettings.startupSection = value;
                            }
                        }

                        Text {
                            Layout.topMargin: 18
                            text: qsTr("Finestra all'avvio")
                            color: Theme.textSecondary
                            font.pixelSize: 12
                            font.weight: Font.DemiBold
                        }

                        ChoiceChips {
                            Layout.fillWidth: true
                            Layout.topMargin: 8
                            selected: AppSettings.windowMode
                            options: [
                                { id: "last", label: qsTr("Ultima dimensione e posizione") },
                                { id: "maximized", label: qsTr("Massimizzata") },
                                { id: "fullscreen", label: qsTr("Schermo intero") }
                            ]
                            onChosen: function(value) {
                                AppSettings.windowMode = value;
                            }
                        }

                        Text {
                            Layout.topMargin: 8
                            Layout.fillWidth: true
                            text: qsTr("Dimensione e posizione vengono ricordate. Con F11 passi a schermo intero in qualsiasi sezione, con Esc ne esci.")
                            color: Theme.textMuted
                            font.pixelSize: 11
                            wrapMode: Text.Wrap
                        }
                    }
                }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.bottomMargin: 16
                    implicitHeight: homeSection.implicitHeight + 36
                    radius: Theme.radiusMd
                    color: Theme.card
                    border.width: 1
                    border.color: Theme.border

                    ColumnLayout {
                        id: homeSection
                        anchors.fill: parent
                        anchors.margins: 18
                        spacing: 0

                        RowLayout {
                            Layout.bottomMargin: 8
                            spacing: 9

                            Icon {
                                name: "grid-outline"
                                size: 19
                                color: Theme.primary
                            }
                            Text {
                                text: qsTr("Home")
                                color: Theme.textPrimary
                                font.pixelSize: 16
                                font.weight: Font.Bold
                            }
                        }

                        Text {
                            Layout.fillWidth: true
                            Layout.bottomMargin: 8
                            text: qsTr("Scegli quali righe mostrare in Home. Le righe vuote restano nascoste.")
                            color: Theme.textMuted
                            font.pixelSize: 11
                            wrapMode: Text.Wrap
                        }

                        ToggleRow {
                            Layout.fillWidth: true
                            Layout.preferredHeight: 40
                            label: qsTr("Continua a guardare")
                            checked: AppSettings.showContinueRow
                            onToggled: function(value) {
                                AppSettings.showContinueRow = value;
                            }
                        }
                        ToggleRow {
                            Layout.fillWidth: true
                            Layout.preferredHeight: 40
                            label: qsTr("Preferiti live ora in onda")
                            checked: AppSettings.showFavoriteLiveRow
                            onToggled: function(value) {
                                AppSettings.showFavoriteLiveRow = value;
                            }
                        }
                        ToggleRow {
                            Layout.fillWidth: true
                            Layout.preferredHeight: 40
                            label: qsTr("Canali visti di recente")
                            checked: AppSettings.showRecentLiveRow
                            onToggled: function(value) {
                                AppSettings.showRecentLiveRow = value;
                            }
                        }
                        ToggleRow {
                            Layout.fillWidth: true
                            Layout.preferredHeight: 40
                            label: qsTr("Novità")
                            checked: AppSettings.showNewRow
                            onToggled: function(value) {
                                AppSettings.showNewRow = value;
                            }
                        }
                        ToggleRow {
                            Layout.fillWidth: true
                            Layout.preferredHeight: 40
                            label: qsTr("Film")
                            checked: AppSettings.showFilmRow
                            onToggled: function(value) {
                                AppSettings.showFilmRow = value;
                            }
                        }
                        ToggleRow {
                            Layout.fillWidth: true
                            Layout.preferredHeight: 40
                            label: qsTr("Serie TV")
                            checked: AppSettings.showSeriesRow
                            onToggled: function(value) {
                                AppSettings.showSeriesRow = value;
                            }
                        }
                    }
                }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.bottomMargin: 16
                    implicitHeight: playbackSection.implicitHeight + 36
                    radius: Theme.radiusMd
                    color: Theme.card
                    border.width: 1
                    border.color: Theme.border

                    ColumnLayout {
                        id: playbackSection
                        anchors.fill: parent
                        anchors.margins: 18
                        spacing: 0

                        RowLayout {
                            Layout.bottomMargin: 14
                            spacing: 9

                            Icon {
                                name: "play-circle-outline"
                                size: 19
                                color: Theme.primary
                            }
                            Text {
                                text: qsTr("Riproduzione")
                                color: Theme.textPrimary
                                font.pixelSize: 16
                                font.weight: Font.Bold
                            }
                        }

                        Text {
                            text: qsTr("Formato stream live")
                            color: Theme.textSecondary
                            font.pixelSize: 12
                            font.weight: Font.DemiBold
                        }

                        RowLayout {
                            Layout.topMargin: 8
                            spacing: 6
                            visible: Session.connected
                                     && Session.accountType !== "m3u"

                            Repeater {
                                model: [
                                    { id: "auto", label: qsTr("Automatico") },
                                    { id: "ts", label: qsTr("MPEG-TS (.ts)") },
                                    { id: "hls", label: qsTr("HLS (.m3u8)") }
                                ]

                                delegate: Rectangle {
                                    required property var modelData
                                    readonly property bool selected:
                                        Player.liveStreamFormat === modelData.id
                                    Layout.preferredWidth: formatLabel.implicitWidth + 28
                                    Layout.preferredHeight: 36
                                    radius: Theme.radiusMd
                                    color: selected ? Theme.primary : Theme.glassButton
                                    border.width: 1
                                    border.color: selected ? Theme.primary : Theme.border

                                    Text {
                                        id: formatLabel
                                        anchors.centerIn: parent
                                        text: modelData.label
                                        color: selected ? Theme.textOnPrimary
                                                        : Theme.textPrimary
                                        font.pixelSize: 12
                                        font.weight: Font.Bold
                                    }
                                    MouseArea {
                                        anchors.fill: parent
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: Player.setLiveStreamFormat(modelData.id)
                                    }
                                }
                            }
                        }

                        Text {
                            Layout.topMargin: 8
                            Layout.fillWidth: true
                            text: !Session.connected
                                  ? qsTr("Collega un account Xtream per scegliere il formato dei canali live.")
                                  : Session.accountType === "m3u"
                                    ? qsTr("Con le playlist M3U il formato è quello indicato nella playlist: questa impostazione non si applica.")
                                    : qsTr("Automatico (consigliato) parte in MPEG-TS e, se il canale non parte, riprova una volta in HLS. La scelta è salvata per questo account e vale dal prossimo canale; film e serie non cambiano.")
                            color: Theme.textMuted
                            font.pixelSize: 11
                            wrapMode: Text.Wrap
                        }

                        ToggleRow {
                            Layout.fillWidth: true
                            Layout.topMargin: 18
                            Layout.preferredHeight: 40
                            label: qsTr("Sottotitoli accesi all'avvio")
                            checked: Player.subtitlesOnByDefault
                            onToggled: function(value) {
                                Player.setSubtitlesOnByDefault(value);
                            }
                        }

                        Text {
                            Layout.topMargin: 12
                            text: qsTr("Lingua sottotitoli preferita")
                            color: Theme.textSecondary
                            font.pixelSize: 12
                            font.weight: Font.DemiBold
                        }

                        ChoiceChips {
                            Layout.fillWidth: true
                            Layout.topMargin: 8
                            selected: Player.subtitleLanguage
                            options: [
                                { id: "auto", label: qsTr("Automatica") },
                                { id: "it", label: qsTr("Italiano") },
                                { id: "en", label: qsTr("Inglese") },
                                { id: "fr", label: qsTr("Francese") },
                                { id: "de", label: qsTr("Tedesco") },
                                { id: "es", label: qsTr("Spagnolo") },
                                { id: "pt", label: qsTr("Portoghese") }
                            ]
                            onChosen: function(value) {
                                Player.setSubtitleLanguage(value);
                            }
                        }

                        Text {
                            Layout.topMargin: 8
                            Layout.fillWidth: true
                            text: qsTr("Se la lingua scelta non è disponibile, Streamix usa la prima traccia sottotitoli. Nel player puoi sempre cambiare o spegnere i sottotitoli: la scelta manuale non viene sovrascritta durante la riproduzione.")
                            color: Theme.textMuted
                            font.pixelSize: 11
                            wrapMode: Text.Wrap
                        }
                    }
                }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.bottomMargin: 16
                    implicitHeight: accountSection.implicitHeight + 36
                    radius: Theme.radiusMd
                    color: Theme.card
                    border.width: 1
                    border.color: Theme.border

                    ColumnLayout {
                        id: accountSection
                        anchors.fill: parent
                        anchors.margins: 18
                        spacing: 0

                        RowLayout {
                            Layout.bottomMargin: 12
                            spacing: 9

                            Icon {
                                name: "person-circle-outline"
                                size: 19
                                color: Theme.primary
                            }

                            Text {
                                text: qsTr("Account e playlist")
                                color: Theme.textPrimary
                                font.pixelSize: 15
                                font.weight: Font.Bold
                            }
                        }

                        Rectangle {
                            Layout.fillWidth: true
                            Layout.bottomMargin: 8
                            implicitHeight: accountCardRow.implicitHeight + 26
                            radius: Theme.radiusMd
                            color: Theme.surface
                            border.width: 1
                            border.color: Theme.border

                            RowLayout {
                                id: accountCardRow
                                anchors.fill: parent
                                anchors.margins: 13
                                spacing: 12

                                Rectangle {
                                    Layout.preferredWidth: 38
                                    Layout.preferredHeight: 38
                                    radius: Theme.radiusSm
                                    color: Theme.surface

                                    Icon {
                                        anchors.centerIn: parent
                                        name: "person"
                                        size: 20
                                        color: Theme.primary
                                    }
                                }

                                ColumnLayout {
                                    Layout.fillWidth: true
                                    spacing: 3

                                    Text {
                                        Layout.fillWidth: true
                                        text: Session.connected
                                              ? (Session.accountName !== ""
                                                 ? Session.accountName
                                                 : qsTr("Account collegato"))
                                              : qsTr("Nessun account collegato")
                                        color: Theme.textPrimary
                                        font.pixelSize: 13
                                        font.weight: Font.Bold
                                        elide: Text.ElideRight
                                    }

                                    Text {
                                        Layout.fillWidth: true
                                        text: Session.connected
                                              ? (Session.accountType === "m3u"
                                                 ? qsTr("Playlist M3U · %1")
                                                       .arg(Session.accountHost)
                                                 : qsTr("Xtream · %1")
                                                       .arg(Session.accountHost))
                                              : qsTr("Accedi per caricare i tuoi contenuti")
                                        color: Theme.textMuted
                                        font.pixelSize: 11
                                        elide: Text.ElideRight
                                    }

                                    Text {
                                        Layout.fillWidth: true
                                        text: Session.accountMeta
                                        color: Theme.textMuted
                                        font.pixelSize: 11
                                        elide: Text.ElideRight
                                        visible: Session.accountMeta !== ""
                                    }
                                }

                                Rectangle {
                                    Layout.preferredWidth: 8
                                    Layout.preferredHeight: 8
                                    radius: Theme.radiusSm
                                    color: Session.connected ? Theme.accentGreen
                                                             : Theme.textMuted
                                }
                            }
                        }

                        Rectangle {
                            Layout.fillWidth: true
                            Layout.topMargin: 7
                            Layout.preferredHeight: 46
                            radius: Theme.radiusMd
                            color: changeHover.containsMouse ? Theme.cardHover
                                                              : Theme.surface

                            RowLayout {
                                anchors.fill: parent
                                anchors.leftMargin: 12
                                anchors.rightMargin: 12
                                spacing: 11

                                Icon {
                                    name: "swap-horizontal-outline"
                                    size: 18
                                    color: Theme.textPrimary
                                }

                                Text {
                                    Layout.fillWidth: true
                                    text: Session.connected
                                          ? qsTr("Cambia account o playlist")
                                          : qsTr("Aggiungi account o playlist")
                                    color: Theme.textPrimary
                                    font.pixelSize: 12
                                    font.weight: Font.DemiBold
                                }

                                Text {
                                    text: Session.savedCount > 0
                                          ? qsTr("Playlist Salvate (%1)")
                                                .arg(Session.savedCount)
                                          : ""
                                    color: Theme.textMuted
                                    font.pixelSize: 11
                                    visible: Session.savedCount > 0
                                }

                                Icon {
                                    name: "chevron-forward"
                                    size: 17
                                    color: Theme.textMuted
                                }
                            }

                            MouseArea {
                                id: changeHover
                                anchors.fill: parent
                                hoverEnabled: true
                                cursorShape: Qt.PointingHandCursor
                                onClicked: root.openLogin()
                            }
                        }

                        Rectangle {
                            Layout.fillWidth: true
                            Layout.topMargin: 7
                            Layout.preferredHeight: 46
                            radius: Theme.radiusMd
                            color: logoutHover.containsMouse ? Theme.cardHover
                                                              : Theme.surface
                            visible: Session.connected

                            RowLayout {
                                anchors.fill: parent
                                anchors.leftMargin: 12
                                anchors.rightMargin: 12
                                spacing: 11

                                Icon {
                                    name: "log-out-outline"
                                    size: 18
                                    color: Theme.accentRed
                                }

                                Text {
                                    Layout.fillWidth: true
                                    text: qsTr("Disconnetti account")
                                    color: Theme.accentRed
                                    font.pixelSize: 12
                                    font.weight: Font.DemiBold
                                }

                                Icon {
                                    name: "chevron-forward"
                                    size: 17
                                    color: Theme.textMuted
                                }
                            }

                            MouseArea {
                                id: logoutHover
                                anchors.fill: parent
                                hoverEnabled: true
                                cursorShape: Qt.PointingHandCursor
                                onClicked: root.logout()
                            }
                        }
                    }
                }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.bottomMargin: 16
                    implicitHeight: contentSection.implicitHeight + 36
                    radius: Theme.radiusMd
                    color: Theme.card
                    border.width: 1
                    border.color: Theme.border

                    ColumnLayout {
                        id: contentSection
                        anchors.fill: parent
                        anchors.margins: 18
                        spacing: 0

                        RowLayout {
                            Layout.bottomMargin: 12
                            spacing: 9

                            Icon {
                                name: "refresh-circle-outline"
                                size: 19
                                color: Theme.primary
                            }

                            Text {
                                text: qsTr("Gestione contenuti")
                                color: Theme.textPrimary
                                font.pixelSize: 15
                                font.weight: Font.Bold
                            }
                        }

                        Rectangle {
                            Layout.fillWidth: true
                            Layout.topMargin: 7
                            Layout.preferredHeight: 46
                            radius: Theme.radiusMd
                            color: refreshHover.containsMouse && Session.connected
                                   ? Theme.cardHover : Theme.surface

                            RowLayout {
                                anchors.fill: parent
                                anchors.leftMargin: 12
                                anchors.rightMargin: 12
                                spacing: 11

                                Icon {
                                    name: "refresh-outline"
                                    size: 18
                                    color: Session.connected ? Theme.textPrimary
                                                             : Theme.textMuted
                                }

                                Text {
                                    Layout.fillWidth: true
                                    text: qsTr("Aggiorna catalogo e contenuti")
                                    color: Session.connected ? Theme.textPrimary
                                                             : Theme.textMuted
                                    font.pixelSize: 12
                                    font.weight: Font.DemiBold
                                }

                                Icon {
                                    name: "chevron-forward"
                                    size: 17
                                    color: Theme.textMuted
                                }
                            }

                            MouseArea {
                                id: refreshHover
                                anchors.fill: parent
                                hoverEnabled: true
                                enabled: Session.connected
                                cursorShape: Session.connected
                                             ? Qt.PointingHandCursor
                                             : Qt.ArrowCursor
                                onClicked: Catalog.refresh()
                            }
                        }
                    }
                }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.bottomMargin: 16
                    implicitHeight: updateSection.implicitHeight + 36
                    radius: Theme.radiusMd
                    color: Theme.card
                    border.width: 1
                    border.color: Theme.border

                    ColumnLayout {
                        id: updateSection
                        anchors.fill: parent
                        anchors.margins: 18
                        spacing: 0

                        RowLayout {
                            Layout.bottomMargin: 12
                            spacing: 9

                            Icon {
                                name: "refresh-circle-outline"
                                size: 19
                                color: Theme.primary
                            }

                            Text {
                                text: qsTr("Aggiornamenti")
                                color: Theme.textPrimary
                                font.pixelSize: 15
                                font.weight: Font.Bold
                            }
                        }

                        Text {
                            Layout.fillWidth: true
                            text: qsTr("Versione installata: %1")
                                  .arg(Updates.currentVersion)
                            color: Theme.textSecondary
                            font.pixelSize: 12
                        }

                        Text {
                            Layout.fillWidth: true
                            Layout.topMargin: 4
                            text: Updates.statusText
                            color: Updates.errorText !== ""
                                   ? Theme.accentRed : Theme.textMuted
                            font.pixelSize: 12
                            wrapMode: Text.Wrap
                            visible: Updates.statusText !== ""
                        }

                        Rectangle {
                            Layout.fillWidth: true
                            Layout.topMargin: 12
                            Layout.preferredHeight: 4
                            radius: 2
                            color: Theme.surfaceElevated
                            visible: Updates.downloading

                            Rectangle {
                                width: parent.width
                                       * Updates.downloadPercent / 100
                                height: parent.height
                                radius: 2
                                color: Theme.primary
                            }
                        }

                        RowLayout {
                            Layout.topMargin: 12
                            spacing: 8

                            Rectangle {
                                Layout.preferredWidth: checkLabel.implicitWidth + 24
                                Layout.preferredHeight: 36
                                radius: Theme.radiusMd
                                color: checkHover.containsMouse
                                       && !Updates.checking
                                       && !Updates.downloading
                                       ? Theme.glassButtonHover
                                       : Theme.glassButton
                                opacity: Updates.checking
                                         || Updates.downloading ? 0.5 : 1

                                Text {
                                    id: checkLabel
                                    anchors.centerIn: parent
                                    text: Updates.checking
                                          ? qsTr("Controllo in corso…")
                                          : qsTr("Controlla aggiornamenti")
                                    color: Theme.textPrimary
                                    font.pixelSize: 12
                                    font.weight: Font.DemiBold
                                }

                                MouseArea {
                                    id: checkHover
                                    anchors.fill: parent
                                    hoverEnabled: true
                                    enabled: !Updates.checking
                                             && !Updates.downloading
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: Updates.checkForUpdates(true)
                                }
                            }

                            Rectangle {
                                Layout.preferredWidth: nowLabel.implicitWidth + 24
                                Layout.preferredHeight: 36
                                radius: Theme.radiusMd
                                color: Theme.primary
                                visible: Updates.updateAvailable
                                         && !Updates.downloading

                                Text {
                                    id: nowLabel
                                    anchors.centerIn: parent
                                    text: qsTr("Aggiorna ora")
                                    color: Theme.textOnPrimary
                                    font.pixelSize: 12
                                    font.weight: Font.Bold
                                }

                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: Updates.startUpdate()
                                }
                            }
                        }
                    }
                }

                Text {
                    Layout.fillWidth: true
                    Layout.topMargin: 8
                    Layout.bottomMargin: 48
                    horizontalAlignment: Text.AlignHCenter
                    text: qsTr("Streamix · Impostazioni salvate localmente su questo dispositivo")
                    color: Theme.textMuted
                    font.pixelSize: 10
                }
            }
        }
    }
}
