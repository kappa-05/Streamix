import QtQuick
import Streamix
import QtQuick.Controls
import QtQuick.Layouts
import QtQuick.Dialogs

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
                    implicitHeight: metadataSection.implicitHeight + 36
                    radius: Theme.radiusMd
                    color: Theme.card
                    border.width: 1
                    border.color: Theme.border

                    ColumnLayout {
                        id: metadataSection
                        anchors.fill: parent
                        anchors.margins: 18
                        spacing: 0

                        RowLayout {
                            Layout.bottomMargin: 14
                            spacing: 9

                            Icon {
                                name: "film-outline"
                                size: 19
                                color: Theme.primary
                            }
                            Text {
                                text: qsTr("Metadati")
                                color: Theme.textPrimary
                                font.pixelSize: 16
                                font.weight: Font.Bold
                            }
                        }

                        ToggleRow {
                            Layout.fillWidth: true
                            Layout.preferredHeight: 40
                            label: qsTr("Arricchisci dettagli con TMDB")
                            checked: Tmdb.enabled
                            onToggled: function(value) {
                                Tmdb.setEnabled(value);
                            }
                        }

                        Text {
                            Layout.topMargin: 8
                            Layout.fillWidth: true
                            text: qsTr("Con la tua chiave TMDB gratuita, Streamix completa trama, cast, regia, voto e locandine nei dettagli di film e serie quando il provider non li fornisce. I dati del provider restano quelli principali.")
                            color: Theme.textMuted
                            font.pixelSize: 11
                            wrapMode: Text.Wrap
                        }

                        Text {
                            Layout.topMargin: 16
                            text: qsTr("Chiave API TMDB")
                            color: Theme.textSecondary
                            font.pixelSize: 12
                            font.weight: Font.DemiBold
                        }

                        RowLayout {
                            Layout.fillWidth: true
                            Layout.topMargin: 8
                            spacing: 8

                            Rectangle {
                                Layout.fillWidth: true
                                Layout.preferredHeight: 40
                                radius: Theme.radiusMd
                                color: Theme.surfaceElevated
                                border.width: 1
                                border.color: Theme.border

                                TextField {
                                    id: tmdbKeyField
                                    anchors.fill: parent
                                    leftPadding: 12
                                    rightPadding: 12
                                    placeholderText: Tmdb.hasKey
                                        ? qsTr("Chiave salvata ••••••••")
                                        : qsTr("Incolla la tua chiave API TMDB")
                                    placeholderTextColor: Theme.textMuted
                                    color: Theme.textPrimary
                                    font.pixelSize: 13
                                    verticalAlignment: TextInput.AlignVCenter
                                    background: null
                                    echoMode: TextInput.Password
                                    onAccepted: saveKeyButton.save()
                                }
                            }

                            Rectangle {
                                id: saveKeyButton
                                Layout.preferredWidth: saveKeyLabel.implicitWidth + 28
                                Layout.preferredHeight: 40
                                radius: Theme.radiusMd
                                color: tmdbKeyField.text.trim() !== ""
                                       ? Theme.primary : Theme.glassButton
                                border.width: 1
                                border.color: tmdbKeyField.text.trim() !== ""
                                              ? Theme.primary : Theme.border

                                function save() {
                                    if (Tmdb.saveKey(tmdbKeyField.text))
                                        tmdbKeyField.text = "";
                                }

                                Text {
                                    id: saveKeyLabel
                                    anchors.centerIn: parent
                                    text: qsTr("Salva")
                                    color: tmdbKeyField.text.trim() !== ""
                                           ? Theme.textOnPrimary
                                           : Theme.textSecondary
                                    font.pixelSize: 12
                                    font.weight: Font.Bold
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: saveKeyButton.save()
                                }
                            }

                            Rectangle {
                                visible: Tmdb.hasKey
                                Layout.preferredWidth: removeKeyLabel.implicitWidth + 28
                                Layout.preferredHeight: 40
                                radius: Theme.radiusMd
                                color: Theme.glassButton
                                border.width: 1
                                border.color: Theme.border

                                Text {
                                    id: removeKeyLabel
                                    anchors.centerIn: parent
                                    text: qsTr("Rimuovi")
                                    color: Theme.textPrimary
                                    font.pixelSize: 12
                                    font.weight: Font.Bold
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: Tmdb.removeKey()
                                }
                            }
                        }

                        Text {
                            Layout.topMargin: 8
                            Layout.fillWidth: true
                            text: Tmdb.hasKey
                                  ? qsTr("Chiave presente, protetta nella cassaforte di Windows e mai mostrata.")
                                  : qsTr("Nessuna chiave salvata: senza chiave i dettagli restano quelli del provider.")
                            color: Theme.textMuted
                            font.pixelSize: 11
                            wrapMode: Text.Wrap
                        }

                        Text {
                            Layout.topMargin: 16
                            text: qsTr("Lingua metadati")
                            color: Theme.textSecondary
                            font.pixelSize: 12
                            font.weight: Font.DemiBold
                        }

                        ChoiceChips {
                            Layout.fillWidth: true
                            Layout.topMargin: 8
                            selected: Tmdb.language
                            options: [
                                { id: "it", label: qsTr("Italiano") },
                                { id: "en", label: qsTr("Inglese") }
                            ]
                            onChosen: function(value) {
                                Tmdb.setLanguage(value);
                            }
                        }

                        Text {
                            Layout.topMargin: 14
                            Layout.fillWidth: true
                            text: qsTr("Privacy: solo quando apri un dettaglio, titolo e anno vengono inviati a TMDB per cercare la corrispondenza. La chiave resta sul tuo PC, protetta nella cassaforte di Windows, e non viene mai inviata ad altri servizi.")
                            color: Theme.textMuted
                            font.pixelSize: 11
                            wrapMode: Text.Wrap
                        }

                        Text {
                            Layout.topMargin: 10
                            Layout.fillWidth: true
                            text: Tmdb.lastError
                            visible: Tmdb.lastError !== ""
                            color: Theme.accentRed
                            font.pixelSize: 11
                            wrapMode: Text.Wrap
                        }

                        RowLayout {
                            Layout.topMargin: 14
                            spacing: 8

                            Rectangle {
                                Layout.preferredWidth: getKeyLabel.implicitWidth + 28
                                Layout.preferredHeight: 36
                                radius: Theme.radiusMd
                                color: Theme.glassButton
                                border.width: 1
                                border.color: Theme.border

                                Text {
                                    id: getKeyLabel
                                    anchors.centerIn: parent
                                    text: qsTr("Ottieni chiave gratuita")
                                    color: Theme.textPrimary
                                    font.pixelSize: 12
                                    font.weight: Font.Bold
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: Qt.openUrlExternally(
                                        "https://www.themoviedb.org/settings/api")
                                }
                            }

                            Rectangle {
                                Layout.preferredWidth: clearCacheLabel.implicitWidth + 28
                                Layout.preferredHeight: 36
                                radius: Theme.radiusMd
                                color: Theme.glassButton
                                border.width: 1
                                border.color: Theme.border

                                Text {
                                    id: clearCacheLabel
                                    anchors.centerIn: parent
                                    text: qsTr("Svuota cache metadati")
                                        + (Tmdb.cacheCount > 0
                                           ? " (" + Tmdb.cacheCount + ")" : "")
                                    color: Theme.textPrimary
                                    font.pixelSize: 12
                                    font.weight: Font.Bold
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: Tmdb.clearCache()
                                }
                            }
                        }

                        Text {
                            Layout.topMargin: 12
                            Layout.fillWidth: true
                            text: qsTr("Questo prodotto usa le API di TMDB ma non è approvato né certificato da TMDB.")
                            color: Theme.textMuted
                            font.pixelSize: 11
                            wrapMode: Text.Wrap
                        }
                    }
                }


                Rectangle {
                    Layout.fillWidth: true
                    Layout.bottomMargin: 16
                    implicitHeight: guideSection.implicitHeight + 36
                    radius: Theme.radiusMd
                    color: Theme.card
                    border.width: 1
                    border.color: Theme.border

                    ColumnLayout {
                        id: guideSection
                        anchors.fill: parent
                        anchors.margins: 18
                        spacing: 0

                        RowLayout {
                            Layout.bottomMargin: 14
                            spacing: 9

                            Icon {
                                name: "calendar-outline"
                                size: 19
                                color: Theme.primary
                            }
                            Text {
                                text: qsTr("Guida TV")
                                color: Theme.textPrimary
                                font.pixelSize: 16
                                font.weight: Font.Bold
                            }
                        }

                        Text {
                            Layout.fillWidth: true
                            text: qsTr("Aggiungi sorgenti XMLTV (link o file .xml/.xml.gz) per avere la programmazione anche con playlist M3U o quando il provider non fornisce la guida. L'aggiornamento è automatico ogni giorno e manuale quando vuoi.")
                            color: Theme.textMuted
                            font.pixelSize: 11
                            wrapMode: Text.Wrap
                        }

                        ToggleRow {
                            Layout.fillWidth: true
                            Layout.topMargin: 10
                            Layout.preferredHeight: 40
                            label: qsTr("Preferisci XMLTV alla guida del provider")
                            checked: Xmltv.preferXmltv
                            onToggled: function(value) {
                                Xmltv.setPreferXmltv(value);
                            }
                        }

                        Text {
                            Layout.fillWidth: true
                            text: qsTr("Spento: la guida del provider resta principale e XMLTV riempie i vuoti. Acceso: XMLTV è la prima scelta.")
                            color: Theme.textMuted
                            font.pixelSize: 11
                            wrapMode: Text.Wrap
                        }

                        RowLayout {
                            Layout.fillWidth: true
                            Layout.topMargin: 14
                            spacing: 10

                            Text {
                                Layout.fillWidth: true
                                text: qsTr("Correzione orario (minuti)")
                                color: Theme.textPrimary
                                font.pixelSize: 13
                                font.weight: Font.DemiBold
                            }

                            Rectangle {
                                Layout.preferredWidth: 110
                                Layout.preferredHeight: 38
                                radius: Theme.radiusMd
                                color: Theme.surfaceElevated
                                border.width: 1
                                border.color: Theme.border

                                TextField {
                                    id: offsetField
                                    anchors.fill: parent
                                    leftPadding: 12
                                    rightPadding: 12
                                    text: Xmltv.offsetMinutes
                                    color: Theme.textPrimary
                                    font.pixelSize: 13
                                    horizontalAlignment: TextInput.AlignHCenter
                                    verticalAlignment: TextInput.AlignVCenter
                                    background: null
                                    validator: IntValidator {
                                        bottom: -720
                                        top: 720
                                    }
                                    onEditingFinished: {
                                        Xmltv.setOffsetMinutes(parseInt(text) || 0);
                                        text = Xmltv.offsetMinutes;
                                    }
                                }
                            }
                        }

                        Text {
                            Layout.topMargin: 6
                            Layout.fillWidth: true
                            text: qsTr("Da -720 a +720 minuti, applicata agli orari XMLTV se la guida risulta spostata.")
                            color: Theme.textMuted
                            font.pixelSize: 11
                            wrapMode: Text.Wrap
                        }

                        Repeater {
                            model: Xmltv.sources

                            delegate: Rectangle {
                                required property var modelData
                                Layout.fillWidth: true
                                Layout.topMargin: 12
                                implicitHeight: sourceColumn.implicitHeight + 24
                                radius: Theme.radiusMd
                                color: Theme.surfaceElevated
                                border.width: 1
                                border.color: Theme.border

                                ColumnLayout {
                                    id: sourceColumn
                                    anchors.fill: parent
                                    anchors.margins: 12
                                    spacing: 0

                                    RowLayout {
                                        Layout.fillWidth: true
                                        spacing: 10

                                        ColumnLayout {
                                            Layout.fillWidth: true
                                            spacing: 2

                                            Text {
                                                Layout.fillWidth: true
                                                text: modelData.name
                                                color: Theme.textPrimary
                                                font.pixelSize: 13
                                                font.weight: Font.Bold
                                                elide: Text.ElideRight
                                            }
                                            Text {
                                                Layout.fillWidth: true
                                                text: modelData.typeLabel + " · " + modelData.locationLabel
                                                color: Theme.textMuted
                                                font.pixelSize: 11
                                                elide: Text.ElideMiddle
                                            }
                                        }

                                        ToggleRow {
                                            Layout.preferredWidth: 64
                                            checked: modelData.enabled
                                            onToggled: function(value) {
                                                Xmltv.setSourceEnabled(modelData.id, value);
                                            }
                                        }
                                    }

                                    Text {
                                        Layout.topMargin: 8
                                        Layout.fillWidth: true
                                        text: modelData.updating
                                              ? qsTr("Aggiornamento in corso…")
                                              : (modelData.lastUpdatedText !== ""
                                                 ? qsTr("Ultimo aggiornamento: ") + modelData.lastUpdatedText
                                                   + " · " + modelData.channelCount + qsTr(" canali · ")
                                                   + modelData.programCount + qsTr(" programmi")
                                                 : qsTr("Mai aggiornata"))
                                        color: Theme.textMuted
                                        font.pixelSize: 11
                                        wrapMode: Text.Wrap
                                    }

                                    Text {
                                        Layout.topMargin: 6
                                        Layout.fillWidth: true
                                        visible: modelData.error !== ""
                                        text: modelData.error
                                        color: Theme.accentRed
                                        font.pixelSize: 11
                                        wrapMode: Text.Wrap
                                    }

                                    RowLayout {
                                        Layout.topMargin: 10
                                        spacing: 8

                                        Rectangle {
                                            Layout.preferredWidth: refreshLabel.implicitWidth + 24
                                            Layout.preferredHeight: 34
                                            radius: Theme.radiusMd
                                            color: Theme.glassButton
                                            border.width: 1
                                            border.color: Theme.border

                                            Text {
                                                id: refreshLabel
                                                anchors.centerIn: parent
                                                text: modelData.updating ? qsTr("Aggiorno…") : qsTr("Aggiorna ora")
                                                color: Theme.textPrimary
                                                font.pixelSize: 12
                                                font.weight: Font.Bold
                                            }
                                            MouseArea {
                                                anchors.fill: parent
                                                cursorShape: Qt.PointingHandCursor
                                                onClicked: Xmltv.refreshSource(modelData.id)
                                            }
                                        }

                                        Rectangle {
                                            Layout.preferredWidth: deleteLabel.implicitWidth + 24
                                            Layout.preferredHeight: 34
                                            radius: Theme.radiusMd
                                            color: Theme.glassButton
                                            border.width: 1
                                            border.color: Theme.border

                                            Text {
                                                id: deleteLabel
                                                anchors.centerIn: parent
                                                text: qsTr("Elimina")
                                                color: Theme.accentRed
                                                font.pixelSize: 12
                                                font.weight: Font.Bold
                                            }
                                            MouseArea {
                                                anchors.fill: parent
                                                cursorShape: Qt.PointingHandCursor
                                                onClicked: Xmltv.removeSource(modelData.id)
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        Text {
                            Layout.topMargin: 16
                            text: qsTr("Nuova sorgente")
                            color: Theme.textSecondary
                            font.pixelSize: 12
                            font.weight: Font.DemiBold
                        }

                        Rectangle {
                            Layout.fillWidth: true
                            Layout.topMargin: 8
                            Layout.preferredHeight: 40
                            radius: Theme.radiusMd
                            color: Theme.surfaceElevated
                            border.width: 1
                            border.color: Theme.border

                            TextField {
                                id: xmltvNameField
                                anchors.fill: parent
                                leftPadding: 12
                                rightPadding: 12
                                placeholderText: qsTr("Nome sorgente (facoltativo)")
                                placeholderTextColor: Theme.textMuted
                                color: Theme.textPrimary
                                font.pixelSize: 13
                                verticalAlignment: TextInput.AlignVCenter
                                background: null
                            }
                        }

                        RowLayout {
                            Layout.fillWidth: true
                            Layout.topMargin: 8
                            spacing: 8

                            Rectangle {
                                Layout.fillWidth: true
                                Layout.preferredHeight: 40
                                radius: Theme.radiusMd
                                color: Theme.surfaceElevated
                                border.width: 1
                                border.color: Theme.border

                                TextField {
                                    id: xmltvUrlField
                                    anchors.fill: parent
                                    leftPadding: 12
                                    rightPadding: 12
                                    placeholderText: qsTr("Link XMLTV https://…")
                                    placeholderTextColor: Theme.textMuted
                                    color: Theme.textPrimary
                                    font.pixelSize: 13
                                    verticalAlignment: TextInput.AlignVCenter
                                    background: null
                                    echoMode: TextInput.Password
                                    onAccepted: addUrlButton.add()
                                }
                            }

                            Rectangle {
                                id: addUrlButton
                                Layout.preferredWidth: addUrlLabel.implicitWidth + 24
                                Layout.preferredHeight: 40
                                radius: Theme.radiusMd
                                color: Theme.primary
                                border.width: 1
                                border.color: Theme.primary

                                function add() {
                                    if (Xmltv.addUrlSource(xmltvNameField.text, xmltvUrlField.text)) {
                                        xmltvNameField.text = "";
                                        xmltvUrlField.text = "";
                                    }
                                }

                                Text {
                                    id: addUrlLabel
                                    anchors.centerIn: parent
                                    text: qsTr("Aggiungi link")
                                    color: Theme.textOnPrimary
                                    font.pixelSize: 12
                                    font.weight: Font.Bold
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: addUrlButton.add()
                                }
                            }
                        }

                        RowLayout {
                            Layout.fillWidth: true
                            Layout.topMargin: 8
                            spacing: 8

                            Rectangle {
                                Layout.fillWidth: true
                                Layout.preferredHeight: 40
                                radius: Theme.radiusMd
                                color: Theme.surfaceElevated
                                border.width: 1
                                border.color: Theme.border

                                TextField {
                                    id: xmltvFileField
                                    anchors.fill: parent
                                    leftPadding: 12
                                    rightPadding: 12
                                    placeholderText: qsTr("Percorso file .xml o .xml.gz")
                                    placeholderTextColor: Theme.textMuted
                                    color: Theme.textPrimary
                                    font.pixelSize: 13
                                    verticalAlignment: TextInput.AlignVCenter
                                    background: null
                                    onAccepted: addFileButton.add()
                                }
                            }

                            Rectangle {
                                Layout.preferredWidth: browseLabel.implicitWidth + 24
                                Layout.preferredHeight: 40
                                radius: Theme.radiusMd
                                color: Theme.glassButton
                                border.width: 1
                                border.color: Theme.border

                                Text {
                                    id: browseLabel
                                    anchors.centerIn: parent
                                    text: qsTr("Sfoglia…")
                                    color: Theme.textPrimary
                                    font.pixelSize: 12
                                    font.weight: Font.Bold
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: xmltvFileDialog.open()
                                }
                            }

                            Rectangle {
                                id: addFileButton
                                Layout.preferredWidth: addFileLabel.implicitWidth + 24
                                Layout.preferredHeight: 40
                                radius: Theme.radiusMd
                                color: Theme.primary
                                border.width: 1
                                border.color: Theme.primary

                                function add() {
                                    if (Xmltv.addFileSource(xmltvNameField.text, xmltvFileField.text)) {
                                        xmltvNameField.text = "";
                                        xmltvFileField.text = "";
                                    }
                                }

                                Text {
                                    id: addFileLabel
                                    anchors.centerIn: parent
                                    text: qsTr("Aggiungi file")
                                    color: Theme.textOnPrimary
                                    font.pixelSize: 12
                                    font.weight: Font.Bold
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: addFileButton.add()
                                }
                            }
                        }

                        FileDialog {
                            id: xmltvFileDialog
                            title: qsTr("Scegli file XMLTV")
                            nameFilters: [qsTr("Guide XMLTV (*.xml *.xml.gz *.gz)"), qsTr("Tutti i file (*)")]
                            onAccepted: {
                                xmltvFileField.text = selectedFile.toString();
                            }
                        }

                        Text {
                            Layout.topMargin: 10
                            Layout.fillWidth: true
                            visible: Xmltv.formError !== ""
                            text: Xmltv.formError
                            color: Theme.accentRed
                            font.pixelSize: 11
                            wrapMode: Text.Wrap
                        }

                        RowLayout {
                            Layout.topMargin: 14
                            spacing: 8

                            Rectangle {
                                visible: Xmltv.sources.length > 0
                                Layout.preferredWidth: refreshAllLabel.implicitWidth + 24
                                Layout.preferredHeight: 36
                                radius: Theme.radiusMd
                                color: Theme.glassButton
                                border.width: 1
                                border.color: Theme.border

                                Text {
                                    id: refreshAllLabel
                                    anchors.centerIn: parent
                                    text: Xmltv.anyUpdating ? qsTr("Aggiornamento in corso…") : qsTr("Aggiorna tutte")
                                    color: Theme.textPrimary
                                    font.pixelSize: 12
                                    font.weight: Font.Bold
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: Xmltv.refreshAll()
                                }
                            }
                        }

                        Text {
                            Layout.topMargin: 12
                            Layout.fillWidth: true
                            text: qsTr("Privacy: i link XMLTV possono contenere credenziali, per questo restano nascosti e protetti nella cassaforte di Windows; qui vedi solo nome e host. I programmi scaricati restano sul tuo PC.")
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
