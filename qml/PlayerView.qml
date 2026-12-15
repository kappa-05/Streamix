import QtQuick
import Streamix
import StreamixPlayer
import QtQuick.Controls
import QtQuick.Layouts
import QtQuick.Window

// Player a tutto schermo nella stessa finestra (Blocco 4a live,
// 4b film/serie): cataloghi e barra superiore spariscono, resta solo
// il video con i controlli in sovrimpressione, come la web app. Il
// video lo rende libmpv nella scena QML (MpvVideoItem); qui vivono
// solo overlay, timeline, modali tracce/velocità, prompt ripresa,
// overlay prossimo episodio, tastiera, mouse e fullscreen.
Item {
    id: root
    objectName: "playerView"

    // Finestra principale, per il fullscreen vero di Windows.
    property var windowRef: null
    readonly property bool isFullscreen: windowRef !== null
                                         && windowRef.visibility === Window.FullScreen

    property bool controlsVisible: true
    property bool volumeHudVisible: false
    property bool tracksModalOpen: false
    property bool speedModalOpen: false
    property bool shortcutsModalOpen: false
    property bool diagnosticsModalOpen: false
    property string fitFeedback: ""
    readonly property bool modalOpen: tracksModalOpen || speedModalOpen
                                      || shortcutsModalOpen
                                      || diagnosticsModalOpen
                                      || Epg.modalOpen
    // Mini-player nella stessa finestra (Blocco 8b): Main.qml lo
    // restringe in basso a destra, i cataloghi sotto restano usabili.
    readonly property bool mini: Player.miniPlayer
    // Pulsante tracce solo con tracce reali utili, come la web app
    // (anche live, se mpv le espone: miglioria dichiarata).
    readonly property bool hasTracks: Player.audioTracks.length > 1
                                      || Player.subtitleTracks.length > 0

    function formatTime(seconds) {
        if (!isFinite(seconds) || seconds < 0)
            seconds = 0;
        const total = Math.floor(seconds);
        const h = Math.floor(total / 3600);
        const m = Math.floor((total % 3600) / 60);
        const s = total % 60;
        const mm = (m < 10 ? "0" : "") + m;
        const ss = (s < 10 ? "0" : "") + s;
        return h > 0 ? h + ":" + mm + ":" + ss : mm + ":" + ss;
    }

    function speedLabel() {
        return Player.playbackSpeed === 1 ? "1x" : Player.playbackSpeed + "x";
    }

    visible: Player.open
    focus: visible

    function showControls() {
        controlsVisible = true;
        if (Player.playing && Player.errorMessage === "" && !modalOpen
                && !Player.resumePromptVisible)
            hideTimer.restart();
        else
            hideTimer.stop();
    }

    function toggleFullscreen() {
        if (windowRef === null)
            return;
        windowRef.visibility = isFullscreen ? Window.Windowed : Window.FullScreen;
        showControls();
    }

    function closePlayer() {
        if (isFullscreen)
            windowRef.visibility = Window.Windowed;
        Player.close();
    }

    function toggleMini() {
        // Dal fullscreen si esce prima: il mini-player vive nella
        // finestra normale, sopra i cataloghi.
        if (!Player.miniPlayer && isFullscreen)
            windowRef.visibility = Window.Windowed;
        Player.toggleMiniPlayer();
        showControls();
    }

    // Esc (scorciatoia in Main.qml, con guardia campo di testo):
    // chiude prima le modali, poi esce da fullscreen/mini-player,
    // infine chiude il player.
    function handleEscape() {
        if (!Player.open)
            return;
        if (modalOpen) {
            tracksModalOpen = false;
            speedModalOpen = false;
            shortcutsModalOpen = false;
            diagnosticsModalOpen = false;
            Epg.closeModal();
            showControls();
        } else if (isFullscreen)
            toggleFullscreen();
        else if (mini) {
            Player.setMiniPlayer(false);
            forceActiveFocus();
            showControls();
        } else
            closePlayer();
    }

    onVisibleChanged: {
        if (visible) {
            tracksModalOpen = false;
            speedModalOpen = false;
            shortcutsModalOpen = false;
            diagnosticsModalOpen = false;
            forceActiveFocus();
            showControls();
        }
    }

    Connections {
        target: Player
        function onStateChanged() {
            if (!Player.open)
                return;
            if (!Player.playing || Player.errorMessage !== "")
                root.showControls();
        }
        function onVolumeChanged() { root.showVolumeHud(); }
        function onMutedChanged() { root.showVolumeHud(); }
    }

    function showVolumeHud() {
        if (!Player.open || volumeSlider.pressed)
            return;
        volumeHudVisible = true;
        volumeHudTimer.restart();
    }

    Timer {
        id: hideTimer
        interval: 2800 // come la web app
        onTriggered: {
            if (Player.playing && Player.errorMessage === "" && !root.modalOpen
                    && !Player.resumePromptVisible)
                root.controlsVisible = false;
        }
    }

    Timer {
        id: volumeHudTimer
        interval: 900
        onTriggered: root.volumeHudVisible = false
    }

    Timer {
        id: fitHudTimer
        interval: 1500 // come la web app
        onTriggered: root.fitFeedback = ""
    }

    // Click singolo = play/pausa, doppio = fullscreen (come la web,
    // ma senza far partire la pausa al primo click del doppio).
    Timer {
        id: singleClickTimer
        interval: 280
        onTriggered: Player.togglePlayPause()
    }

    Keys.onPressed: function(event) {
        if (!Player.open)
            return;
        // Con una modale aperta le scorciatoie non agiscono sotto:
        // ?/H chiude la guida, Esc (in Main.qml) chiude la modale.
        if (root.modalOpen) {
            if (event.key === Qt.Key_Question || event.key === Qt.Key_H) {
                root.shortcutsModalOpen = !root.shortcutsModalOpen;
                root.showControls();
                event.accepted = true;
            }
            return;
        }
        switch (event.key) {
        case Qt.Key_Space:
        case Qt.Key_K:
            Player.togglePlayPause();
            root.showControls();
            event.accepted = true;
            break;
        case Qt.Key_F:
            root.toggleFullscreen();
            event.accepted = true;
            break;
        case Qt.Key_M:
            Player.toggleMute();
            root.showControls();
            event.accepted = true;
            break;
        case Qt.Key_Up:
            Player.adjustVolume(0.05);
            root.showControls();
            event.accepted = true;
            break;
        case Qt.Key_Down:
            Player.adjustVolume(-0.05);
            root.showControls();
            event.accepted = true;
            break;
        case Qt.Key_D:
            if (Player.behindLive)
                Player.returnToLive();
            event.accepted = true;
            break;
        case Qt.Key_Left:
        case Qt.Key_J:
            if (!Player.isLive)
                Player.seekRelative(-10);
            root.showControls();
            event.accepted = true;
            break;
        case Qt.Key_Right:
        case Qt.Key_L:
            if (!Player.isLive)
                Player.seekRelative(10);
            root.showControls();
            event.accepted = true;
            break;
        case Qt.Key_A:
            root.fitFeedback = Player.cycleVideoFit();
            fitHudTimer.restart();
            root.showControls();
            event.accepted = true;
            break;
        case Qt.Key_PageUp:
            // Zapping come telecomando TV: PagSu canale successivo.
            if (Player.canZap)
                Player.zapNext();
            root.showControls();
            event.accepted = true;
            break;
        case Qt.Key_PageDown:
            if (Player.canZap)
                Player.zapPrevious();
            root.showControls();
            event.accepted = true;
            break;
        case Qt.Key_Question:
        case Qt.Key_H:
            root.shortcutsModalOpen = !root.shortcutsModalOpen;
            root.showControls();
            event.accepted = true;
            break;
        case Qt.Key_C:
            // Cicla i sottotitoli (nella web app il tasto è dichiarato
            // ma non collegato: qui funziona).
            Player.cycleSubtitles();
            root.showControls();
            event.accepted = true;
            break;
        // Esc e P sono scorciatoie in Main.qml: devono funzionare
        // anche col mini-player senza focus, ma mai mentre si scrive
        // in un campo di testo dei cataloghi sotto.
        default:
            // Tasti 0-9: salta al 0%-90% (solo film/serie).
            if (!Player.isLive && event.key >= Qt.Key_0 && event.key <= Qt.Key_9) {
                Player.seekToPercent((event.key - Qt.Key_0) * 10);
                root.showControls();
                event.accepted = true;
            }
            break;
        }
    }

    // Pulsante rotondo di vetro dei controlli, come la web app.
    component CtrlButton: Rectangle {
        id: btn

        property string icon: ""
        property string textLabel: ""
        property string tooltip: ""

        signal clicked()

        Layout.preferredWidth: textLabel !== "" ? btnText.implicitWidth + 24 : 40
        Layout.preferredHeight: 40
        radius: Theme.radiusPill
        color: btnHover.containsMouse ? Theme.glassButtonHover : Theme.glassButton
        border.width: 1
        border.color: Theme.border

        Icon {
            anchors.centerIn: parent
            visible: btn.textLabel === ""
            name: btn.icon
            size: 20
            color: Theme.textPrimary
        }

        Text {
            id: btnText
            anchors.centerIn: parent
            visible: btn.textLabel !== ""
            text: btn.textLabel
            color: Theme.textPrimary
            font.pixelSize: 13
            font.weight: Font.Bold
        }

        MouseArea {
            id: btnHover
            anchors.fill: parent
            hoverEnabled: true
            cursorShape: Qt.PointingHandCursor
            onClicked: btn.clicked()

            ToolTip.visible: containsMouse && btn.tooltip !== ""
            ToolTip.text: btn.tooltip
            ToolTip.delay: 600
        }
    }

    clip: true

    Rectangle {
        anchors.fill: parent
        color: "#000000"
        radius: root.mini ? Theme.radiusMd : 0
    }

    MpvVideoItem {
        anchors.fill: parent
        controller: Player
    }

    // Area mouse sul video: click, doppio click, rotella volume.
    MouseArea {
        anchors.fill: parent
        cursorShape: root.controlsVisible ? Qt.ArrowCursor : Qt.BlankCursor
        onClicked: singleClickTimer.restart()
        onDoubleClicked: {
            singleClickTimer.stop();
            if (root.mini)
                root.toggleMini();
            else
                root.toggleFullscreen();
        }
        onWheel: function(wheel) {
            Player.adjustVolume(wheel.angleDelta.y > 0 ? 0.05 : -0.05);
            root.showControls();
        }
    }

    HoverHandler {
        onPointChanged: root.showControls()
    }

    // --- Barra superiore: Chiudi, badge LIVE, nome canale ---
    Rectangle {
        anchors.top: parent.top
        anchors.left: parent.left
        anchors.right: parent.right
        height: 110
        opacity: root.controlsVisible && !root.mini ? 1 : 0
        visible: opacity > 0
        Behavior on opacity { NumberAnimation { duration: 200 } }
        gradient: Gradient {
            GradientStop { position: 0; color: Qt.rgba(0, 0, 0, 0.75) }
            GradientStop { position: 1; color: "transparent" }
        }

        RowLayout {
            anchors.top: parent.top
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.margins: 16
            spacing: 12

            Rectangle {
                Layout.preferredWidth: backRow.implicitWidth + 24
                Layout.preferredHeight: 38
                radius: Theme.radiusPill
                color: backHover.containsMouse ? Theme.glassButtonHover : Theme.glassButton
                border.width: 1
                border.color: Theme.border

                RowLayout {
                    id: backRow
                    anchors.centerIn: parent
                    spacing: 2

                    Icon {
                        name: "chevron-back"
                        size: 20
                        color: Theme.textPrimary
                    }

                    Text {
                        text: qsTr("Chiudi")
                        color: Theme.textPrimary
                        font.pixelSize: 13
                        font.weight: Font.DemiBold
                    }
                }

                MouseArea {
                    id: backHover
                    anchors.fill: parent
                    hoverEnabled: true
                    cursorShape: Qt.PointingHandCursor
                    onClicked: root.closePlayer()
                }
            }

            Rectangle {
                Layout.preferredWidth: liveBadgeText.implicitWidth + 16
                Layout.preferredHeight: 20
                radius: 5
                color: Player.isLive ? Theme.liveRed : Theme.primary

                Text {
                    id: liveBadgeText
                    anchors.centerIn: parent
                    text: Player.isLive ? qsTr("LIVE")
                          : Player.kind === "series" ? qsTr("SERIE") : qsTr("FILM")
                    color: Player.isLive ? Theme.textPrimary : Theme.textOnPrimary
                    font.pixelSize: 10
                    font.weight: Font.ExtraBold
                    font.letterSpacing: 0.5
                }
            }

            ColumnLayout {
                Layout.fillWidth: true
                spacing: 1

                Text {
                    Layout.fillWidth: true
                    text: Player.title
                    color: Theme.textPrimary
                    font.pixelSize: 16
                    font.weight: Font.Bold
                    elide: Text.ElideRight
                }

                Text {
                    Layout.fillWidth: true
                    visible: Player.subtitle !== ""
                    text: Player.subtitle
                    color: Theme.textSecondary
                    font.pixelSize: 12
                    elide: Text.ElideRight
                }
            }

            // Pulsante Guida TV, solo live (come la web app).
            Rectangle {
                visible: Player.isLive
                Layout.preferredWidth: guidaRow.implicitWidth + 24
                Layout.preferredHeight: 38
                radius: Theme.radiusPill
                color: guidaHover.containsMouse ? Theme.glassButtonHover
                                                : Theme.glassButton
                border.width: 1
                border.color: Theme.border

                RowLayout {
                    id: guidaRow
                    anchors.centerIn: parent
                    spacing: 6

                    Icon {
                        name: "calendar-outline"
                        size: 16
                        color: Theme.textPrimary
                    }

                    Text {
                        text: qsTr("Guida TV")
                        color: Theme.textPrimary
                        font.pixelSize: 13
                        font.weight: Font.DemiBold
                    }
                }

                MouseArea {
                    id: guidaHover
                    anchors.fill: parent
                    hoverEnabled: true
                    cursorShape: Qt.PointingHandCursor
                    onClicked: {
                        Epg.openModalForPlaying();
                        root.showControls();
                    }
                }
            }

            CtrlButton {
                icon: "contract-outline"
                tooltip: qsTr("Mini-player (P)")
                onClicked: root.toggleMini()
            }

            CtrlButton {
                icon: "help-circle-outline"
                tooltip: qsTr("Scorciatoie da tastiera (?)")
                onClicked: {
                    root.shortcutsModalOpen = true;
                    root.showControls();
                }
            }

            CtrlButton {
                icon: "pulse-outline"
                tooltip: qsTr("Diagnostica player")
                onClicked: {
                    Player.refreshDiagnostics();
                    root.diagnosticsModalOpen = true;
                    root.showControls();
                }
            }
        }
    }

    // --- Centro: buffering, play grande in pausa, volume, errore ---
    Rectangle {
        anchors.centerIn: parent
        width: bufferingRow.implicitWidth + 28
        height: 42
        radius: Theme.radiusPill
        color: Theme.glass
        border.width: 1
        border.color: Theme.border
        visible: Player.buffering && Player.errorMessage === ""

        RowLayout {
            id: bufferingRow
            anchors.centerIn: parent
            spacing: 8

            Icon {
                id: bufferingIcon
                name: "reload"
                size: 17
                color: Theme.primary

                RotationAnimation on rotation {
                    from: 0
                    to: 360
                    duration: 800
                    loops: Animation.Infinite
                    running: Player.buffering
                }
            }

            Text {
                text: qsTr("Buffering...")
                color: Theme.textPrimary
                font.pixelSize: 13
                font.weight: Font.DemiBold
            }
        }
    }

    Rectangle {
        anchors.centerIn: parent
        width: 76
        height: 76
        radius: Theme.radiusPill
        color: Theme.primary
        visible: Player.paused && !Player.buffering && Player.errorMessage === "" && !root.mini

        Icon {
            anchors.centerIn: parent
            anchors.horizontalCenterOffset: 3
            name: "play"
            size: 40
            color: Theme.textOnPrimary
        }

        MouseArea {
            anchors.fill: parent
            cursorShape: Qt.PointingHandCursor
            onClicked: Player.togglePlayPause()
        }
    }

    Rectangle {
        anchors.centerIn: parent
        width: volumeHudRow.implicitWidth + 28
        height: 48
        radius: Theme.radiusMd
        color: Theme.glass
        border.width: 1
        border.color: Theme.border
        visible: root.volumeHudVisible && Player.errorMessage === "" && !root.mini

        RowLayout {
            id: volumeHudRow
            anchors.centerIn: parent
            spacing: 8

            Icon {
                name: Player.muted || Player.volume === 0 ? "volume-mute"
                      : Player.volume < 0.5 ? "volume-low" : "volume-high"
                size: 24
                color: Theme.textPrimary
            }

            Text {
                text: qsTr("%1%").arg(Player.muted ? 0 : Math.round(Player.volume * 100))
                color: Theme.textPrimary
                font.pixelSize: 15
                font.weight: Font.Bold
            }
        }
    }

    Rectangle {
        anchors.centerIn: parent
        width: Math.min(420, root.width - 48)
        height: errorColumn.implicitHeight + 40
        radius: Theme.radiusLg
        color: Theme.glass
        border.width: 1
        border.color: Theme.border
        visible: Player.errorMessage !== ""

        ColumnLayout {
            id: errorColumn
            anchors.centerIn: parent
            width: parent.width - 40
            spacing: 10

            Icon {
                Layout.alignment: Qt.AlignHCenter
                name: "alert-circle-outline"
                size: 42
                color: Theme.accentRed
            }

            Text {
                Layout.fillWidth: true
                horizontalAlignment: Text.AlignHCenter
                text: qsTr("Errore di Riproduzione")
                color: Theme.textPrimary
                font.pixelSize: 17
                font.weight: Font.Bold
            }

            Text {
                Layout.fillWidth: true
                horizontalAlignment: Text.AlignHCenter
                text: Player.errorMessage
                color: Theme.textSecondary
                font.pixelSize: 13
                wrapMode: Text.Wrap
            }

            RowLayout {
                Layout.alignment: Qt.AlignHCenter
                Layout.topMargin: 4
                spacing: 10

                Rectangle {
                    Layout.preferredWidth: retryRow.implicitWidth + 28
                    Layout.preferredHeight: 40
                    radius: Theme.radiusPill
                    color: Theme.primary

                    RowLayout {
                        id: retryRow
                        anchors.centerIn: parent
                        spacing: 6

                        Icon {
                            name: "refresh"
                            size: 16
                            color: Theme.textOnPrimary
                        }

                        Text {
                            text: qsTr("Riprova")
                            color: Theme.textOnPrimary
                            font.pixelSize: 13
                            font.weight: Font.Bold
                        }
                    }

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: Player.retry()
                    }
                }

                Rectangle {
                    Layout.preferredWidth: closeErrorText.implicitWidth + 28
                    Layout.preferredHeight: 40
                    radius: Theme.radiusPill
                    color: Theme.glassButton
                    border.width: 1
                    border.color: Theme.border

                    Text {
                        id: closeErrorText
                        anchors.centerIn: parent
                        text: qsTr("Chiudi")
                        color: Theme.textPrimary
                        font.pixelSize: 13
                        font.weight: Font.DemiBold
                    }

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: root.closePlayer()
                    }
                }
            }
        }
    }

    // --- Barra inferiore: timeline (film/serie), play/pausa, -10/+10,
    // tempi o DIRETTA, tracce, velocità, formato, volume, fullscreen ---
    Rectangle {
        id: bottomBar

        anchors.bottom: parent.bottom
        anchors.left: parent.left
        anchors.right: parent.right
        height: Player.isLive ? 110 : 148
        opacity: root.controlsVisible && !root.mini ? 1 : 0
        visible: opacity > 0
        Behavior on opacity { NumberAnimation { duration: 200 } }
        gradient: Gradient {
            GradientStop { position: 0; color: "transparent" }
            GradientStop { position: 1; color: Qt.rgba(0, 0, 0, 0.75) }
        }

        // Timeline film/serie: cliccabile e trascinabile, con buffer
        // (demuxer-cache-time mpv) e tooltip del tempo.
        Item {
            id: timeline

            visible: !Player.isLive
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.leftMargin: 16
            anchors.rightMargin: 16
            anchors.bottom: controlsRow.top
            anchors.bottomMargin: 10
            height: 28

            property real dragPosition: -1 // secondi sotto il mouse, -1 = fuori
            property bool scrubbing: false
            readonly property real shownPosition: scrubbing && dragPosition >= 0
                ? dragPosition : Player.position
            readonly property real progress: Player.duration > 0
                ? Math.min(1, shownPosition / Player.duration) : 0
            readonly property real buffered: Player.duration > 0
                ? Math.min(1, Player.bufferedPosition / Player.duration) : 0

            Rectangle {
                id: timelineTrack

                anchors.left: parent.left
                anchors.right: parent.right
                anchors.verticalCenter: parent.verticalCenter
                height: timelineMouse.containsMouse || timelineMouse.pressed ? 6 : 4
                radius: height / 2
                color: Theme.glassButton

                Rectangle {
                    width: parent.width * timeline.buffered
                    height: parent.height
                    radius: parent.radius
                    color: Qt.rgba(1, 1, 1, 0.35)
                }

                Rectangle {
                    width: parent.width * timeline.progress
                    height: parent.height
                    radius: parent.radius
                    color: Theme.primary
                }
            }

            Rectangle {
                width: 14
                height: 14
                radius: 7
                color: Theme.primary
                anchors.verticalCenter: parent.verticalCenter
                x: Math.max(0, Math.min(parent.width - width,
                                        timeline.progress * parent.width - width / 2))
                visible: timelineMouse.containsMouse || timelineMouse.pressed
            }

            Rectangle {
                id: timelineTooltip

                visible: (timelineMouse.containsMouse || timelineMouse.pressed)
                         && Player.duration > 0
                width: timelineTooltipText.implicitWidth + 16
                height: 26
                radius: 6
                color: Theme.glass
                border.width: 1
                border.color: Theme.border
                anchors.bottom: parent.top
                anchors.bottomMargin: 4
                x: Math.max(0, Math.min(parent.width - width,
                                        timeline.progress * parent.width - width / 2))

                Text {
                    id: timelineTooltipText

                    anchors.centerIn: parent
                    text: root.formatTime(timeline.dragPosition >= 0 ? timeline.dragPosition : timeline.shownPosition)
                    color: Theme.textPrimary
                    font.pixelSize: 12
                    font.weight: Font.Bold
                }
            }

            MouseArea {
                id: timelineMouse

                anchors.fill: parent
                hoverEnabled: true
                cursorShape: Qt.PointingHandCursor

                function positionAt(mouseX) {
                    if (Player.duration <= 0 || width <= 0)
                        return 0;
                    return Math.max(0, Math.min(Player.duration,
                                                mouseX / width * Player.duration));
                }

                onPressed: function(mouse) {
                    timeline.scrubbing = true;
                    timeline.dragPosition = positionAt(mouse.x);
                    root.showControls();
                }
                onPositionChanged: function(mouse) {
                    if (pressed)
                        timeline.dragPosition = positionAt(mouse.x);
                    else
                        timeline.dragPosition = positionAt(mouse.x);
                }
                onReleased: function(mouse) {
                    Player.seekTo(positionAt(mouse.x));
                    timeline.scrubbing = false;
                    timeline.dragPosition = -1;
                    root.showControls();
                }
                onExited: if (!pressed)
                    timeline.dragPosition = -1
            }
        }

        RowLayout {
            id: controlsRow

            anchors.bottom: parent.bottom
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.margins: 16
            spacing: 10

            CtrlButton {
                visible: Player.canZap
                icon: "chevron-back"
                tooltip: qsTr("Canale precedente (PagGiù)")
                onClicked: Player.zapPrevious()
            }

            CtrlButton {
                icon: Player.paused ? "play" : "pause"
                tooltip: Player.paused ? qsTr("Riproduci") : qsTr("Pausa")
                onClicked: Player.togglePlayPause()
            }

            CtrlButton {
                visible: Player.canZap
                icon: "chevron-forward"
                tooltip: qsTr("Canale successivo (PagSu)")
                onClicked: Player.zapNext()
            }

            CtrlButton {
                visible: !Player.isLive
                icon: "arrow-undo"
                tooltip: qsTr("Indietro di 10 secondi")
                onClicked: Player.seekRelative(-10)
            }

            CtrlButton {
                visible: !Player.isLive
                icon: "arrow-redo"
                tooltip: qsTr("Avanti di 10 secondi")
                onClicked: Player.seekRelative(10)
            }

            Text {
                visible: !Player.isLive
                text: root.formatTime(Player.position) + " / "
                      + root.formatTime(Player.duration)
                color: Theme.textPrimary
                font.pixelSize: 13
                font.weight: Font.DemiBold
            }

            // In diretta: badge statico. Dietro di oltre 10 s: diventa
            // il pulsante "Torna alla diretta", come la web app.
            Rectangle {
                visible: Player.isLive
                Layout.preferredWidth: direttaRow.implicitWidth + 20
                Layout.preferredHeight: 30
                radius: Theme.radiusPill
                color: Theme.glassButton
                border.width: 1
                border.color: Theme.border

                RowLayout {
                    id: direttaRow
                    anchors.centerIn: parent
                    spacing: 6

                    Rectangle {
                        Layout.preferredWidth: 7
                        Layout.preferredHeight: 7
                        radius: 4
                        color: Theme.liveRed
                        visible: !Player.behindLive
                    }

                    Icon {
                        name: "play-forward"
                        size: 13
                        color: Theme.liveRed
                        visible: Player.behindLive
                    }

                    Text {
                        text: qsTr("DIRETTA")
                        color: Player.behindLive ? Theme.liveRed : Theme.textPrimary
                        font.pixelSize: 11
                        font.weight: Font.ExtraBold
                        font.letterSpacing: 0.5
                    }
                }

                MouseArea {
                    anchors.fill: parent
                    enabled: Player.behindLive
                    cursorShape: Qt.PointingHandCursor
                    onClicked: Player.returnToLive()

                    ToolTip.visible: containsMouse
                    ToolTip.text: qsTr("Torna alla diretta")
                    ToolTip.delay: 600
                }
            }

            Item { Layout.fillWidth: true }

            CtrlButton {
                visible: root.hasTracks
                icon: "chatbubble-ellipses-outline"
                tooltip: qsTr("Audio & Sottotitoli")
                onClicked: {
                    root.tracksModalOpen = true;
                    root.showControls();
                }
            }

            CtrlButton {
                visible: !Player.isLive
                textLabel: root.speedLabel()
                tooltip: qsTr("Velocità di Riproduzione")
                onClicked: {
                    root.speedModalOpen = true;
                    root.showControls();
                }
            }

            CtrlButton {
                icon: Player.videoFit === "cover" ? "crop"
                      : Player.videoFit === "fill" ? "resize" : "scan-outline"
                tooltip: qsTr("Formato video (Adatta / Riempi / Allunga)")
                onClicked: {
                    root.fitFeedback = Player.cycleVideoFit();
                    fitHudTimer.restart();
                    root.showControls();
                }
            }

            CtrlButton {
                icon: Player.muted || Player.volume === 0 ? "volume-mute"
                      : Player.volume < 0.5 ? "volume-low" : "volume-high"
                tooltip: Player.muted ? qsTr("Riattiva audio") : qsTr("Muto")
                onClicked: Player.toggleMute()
            }

            Slider {
                id: volumeSlider
                Layout.preferredWidth: 80
                from: 0
                to: 1
                stepSize: 0.05
                value: Player.muted ? 0 : Player.volume
                focusPolicy: Qt.NoFocus
                onMoved: Player.setVolume(value)

                background: Rectangle {
                    x: volumeSlider.leftPadding
                    y: volumeSlider.topPadding + volumeSlider.availableHeight / 2 - height / 2
                    width: volumeSlider.availableWidth
                    height: 4
                    radius: 2
                    color: Theme.glassButton

                    Rectangle {
                        width: volumeSlider.visualPosition * parent.width
                        height: parent.height
                        radius: 2
                        color: Theme.primary
                    }
                }

                handle: Rectangle {
                    x: volumeSlider.leftPadding
                       + volumeSlider.visualPosition * (volumeSlider.availableWidth - width)
                    y: volumeSlider.topPadding + volumeSlider.availableHeight / 2 - height / 2
                    width: 14
                    height: 14
                    radius: 7
                    color: Theme.primary
                }
            }

            CtrlButton {
                icon: "albums-outline"
                tooltip: qsTr("Mini-player (P)")
                onClicked: root.toggleMini()
            }

            CtrlButton {
                icon: root.isFullscreen ? "contract" : "expand"
                tooltip: root.isFullscreen ? qsTr("Esci da schermo intero")
                                            : qsTr("Schermo intero")
                onClicked: root.toggleFullscreen()
            }
        }
    }

    // Feedback formato video (tasto A o pulsante), come la web app.
    Rectangle {
        anchors.centerIn: parent
        width: fitFeedbackText.implicitWidth + 28
        height: 48
        radius: Theme.radiusMd
        color: Theme.glass
        border.width: 1
        border.color: Theme.border
        visible: root.fitFeedback !== ""

        Text {
            id: fitFeedbackText

            anchors.centerIn: parent
            text: root.fitFeedback
            color: Theme.textPrimary
            font.pixelSize: 15
            font.weight: Font.Bold
        }
    }

    // Prompt ripresa: apertura senza posizione esplicita ma con
    // cronologia valida.
    Rectangle {
        anchors.fill: parent
        color: Qt.rgba(0, 0, 0, 0.48)
        visible: Player.resumePromptVisible && !root.mini

        MouseArea {
            anchors.fill: parent
        }

        Rectangle {
            anchors.centerIn: parent
            width: Math.min(360, root.width - 48)
            height: resumeColumn.implicitHeight + 48
            radius: Theme.radiusMd
            color: Theme.glass
            border.width: 1
            border.color: Theme.border

            ColumnLayout {
                id: resumeColumn

                anchors.centerIn: parent
                width: parent.width - 48
                spacing: 12

                Icon {
                    Layout.alignment: Qt.AlignHCenter
                    name: "play-circle-outline"
                    size: 34
                    color: Theme.textPrimary
                }

                Text {
                    Layout.fillWidth: true
                    horizontalAlignment: Text.AlignHCenter
                    text: qsTr("Vuoi riprendere la visione?")
                    color: Theme.textPrimary
                    font.pixelSize: 17
                    font.weight: Font.Bold
                    wrapMode: Text.Wrap
                }

                Text {
                    Layout.fillWidth: true
                    horizontalAlignment: Text.AlignHCenter
                    text: qsTr("Hai lasciato questo contenuto a %1.")
                        .arg(root.formatTime(Player.resumePromptTime))
                    color: Theme.textSecondary
                    font.pixelSize: 13
                    wrapMode: Text.Wrap
                }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 44
                    radius: Theme.radiusPill
                    color: Theme.primary

                    Text {
                        anchors.centerIn: parent
                        text: qsTr("Riprendi")
                        color: Theme.textOnPrimary
                        font.pixelSize: 14
                        font.weight: Font.Bold
                    }

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: Player.acceptResume()
                    }
                }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 44
                    radius: Theme.radiusPill
                    color: Theme.glassButton
                    border.width: 1
                    border.color: Theme.border

                    Text {
                        anchors.centerIn: parent
                        text: qsTr("Dall'inizio")
                        color: Theme.textPrimary
                        font.pixelSize: 14
                        font.weight: Font.DemiBold
                    }

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: Player.dismissResume()
                    }
                }
            }
        }
    }

    // Overlay prossimo episodio (ultimi 10 s, stessa stagione).
    Rectangle {
        anchors.right: parent.right
        anchors.bottom: bottomBar.top
        anchors.rightMargin: 16
        anchors.bottomMargin: 8
        width: Math.min(360, root.width - 32)
        height: autoNextColumn.implicitHeight + 32
        radius: Theme.radiusMd
        color: Theme.glass
        border.width: 1
        border.color: Theme.border
        visible: Player.autoNextVisible && Player.errorMessage === ""

        ColumnLayout {
            id: autoNextColumn

            anchors.centerIn: parent
            width: parent.width - 32
            spacing: 8

            RowLayout {
                spacing: 8

                Icon {
                    name: "play-forward"
                    size: 20
                    color: Theme.textPrimary
                }

                Text {
                    Layout.fillWidth: true
                    text: qsTr("Prossimo episodio tra %1").arg(Player.autoNextRemaining)
                    color: Theme.textPrimary
                    font.pixelSize: 15
                    font.weight: Font.Bold
                    elide: Text.ElideRight
                }
            }

            Text {
                Layout.fillWidth: true
                text: Player.autoNextTitle
                color: Theme.textSecondary
                font.pixelSize: 13
                elide: Text.ElideRight
            }

            RowLayout {
                Layout.topMargin: 4
                spacing: 10

                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 40
                    radius: Theme.radiusPill
                    color: Theme.primary

                    Text {
                        anchors.centerIn: parent
                        text: qsTr("Riproduci ora")
                        color: Theme.textOnPrimary
                        font.pixelSize: 13
                        font.weight: Font.Bold
                    }

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: Player.playNextEpisodeNow()
                    }
                }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 40
                    radius: Theme.radiusPill
                    color: Theme.glassButton
                    border.width: 1
                    border.color: Theme.border

                    Text {
                        anchors.centerIn: parent
                        text: qsTr("Annulla")
                        color: Theme.textPrimary
                        font.pixelSize: 13
                        font.weight: Font.DemiBold
                    }

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: Player.cancelAutoNext()
                    }
                }
            }
        }
    }

    // Modale Audio & Sottotitoli (tracce native mpv, cambio immediato).
    Rectangle {
        id: tracksModal

        anchors.fill: parent
        color: Theme.modalOverlay
        visible: root.tracksModalOpen

        property int activeTab: 0 // 0 audio, 1 sottotitoli

        onVisibleChanged: if (visible)
            activeTab = 0

        MouseArea {
            anchors.fill: parent
            onClicked: {
                root.tracksModalOpen = false;
                root.showControls();
            }
        }

        Rectangle {
            anchors.centerIn: parent
            width: Math.min(440, root.width - 48)
            height: Math.min(tracksColumn.implicitHeight + 40, root.height - 64)
            radius: Theme.radiusLg
            color: "#161618"
            border.width: 1
            border.color: Theme.border
            clip: true

            MouseArea {
                anchors.fill: parent
            }

            ColumnLayout {
                id: tracksColumn

                anchors.fill: parent
                anchors.margins: 20
                spacing: 14

                RowLayout {
                    Layout.fillWidth: true
                    spacing: 10

                    Icon {
                        name: "options-outline"
                        size: 22
                        color: Theme.textPrimary
                    }

                    Text {
                        Layout.fillWidth: true
                        text: qsTr("Audio & Sottotitoli")
                        color: Theme.textPrimary
                        font.pixelSize: 17
                        font.weight: Font.Bold
                    }

                    Rectangle {
                        Layout.preferredWidth: 32
                        Layout.preferredHeight: 32
                        radius: 16
                        color: Theme.glassButton

                        Icon {
                            anchors.centerIn: parent
                            name: "close"
                            size: 16
                            color: Theme.textPrimary
                        }

                        MouseArea {
                            anchors.fill: parent
                            cursorShape: Qt.PointingHandCursor
                            onClicked: {
                                root.tracksModalOpen = false;
                                root.showControls();
                            }
                        }
                    }
                }

                RowLayout {
                    Layout.fillWidth: true
                    spacing: 8

                    Repeater {
                        model: [
                            { tab: 0, icon: "volume-medium-outline",
                              label: qsTr("Audio (%1)").arg(Player.audioTracks.length) },
                            { tab: 1, icon: "chatbox-outline",
                              label: qsTr("Sottotitoli (%1)").arg(Player.subtitleTracks.length) }
                        ]

                        delegate: Rectangle {
                            required property var modelData

                            readonly property bool selected:
                                tracksModal.activeTab === modelData.tab

                            Layout.fillWidth: true
                            Layout.preferredHeight: 38
                            radius: Theme.radiusPill
                            color: selected ? Theme.primaryMuted : Theme.card
                            border.width: 1
                            border.color: selected ? Theme.borderActive : Theme.border

                            RowLayout {
                                anchors.centerIn: parent
                                spacing: 6

                                Icon {
                                    name: modelData.icon
                                    size: 15
                                    color: selected ? Theme.textPrimary
                                                    : Theme.textSecondary
                                }

                                Text {
                                    text: modelData.label
                                    color: selected ? Theme.textPrimary
                                                    : Theme.textSecondary
                                    font.pixelSize: 13
                                    font.weight: selected ? Font.Bold : Font.Medium
                                }
                            }

                            MouseArea {
                                anchors.fill: parent
                                cursorShape: Qt.PointingHandCursor
                                onClicked: tracksModal.activeTab = modelData.tab
                            }
                        }
                    }
                }

                Flickable {
                    Layout.fillWidth: true
                    Layout.preferredHeight: Math.min(300, tracksList.implicitHeight)
                    contentWidth: width
                    contentHeight: tracksList.implicitHeight
                    clip: true
                    boundsBehavior: Flickable.StopAtBounds

                    Column {
                        id: tracksList

                        width: parent.width
                        spacing: 4

                        // Sottotitoli disattivati (solo tab sottotitoli)
                        Rectangle {
                            visible: tracksModal.activeTab === 1
                            width: parent.width
                            height: 46
                            radius: Theme.radiusMd
                            color: Player.activeSubtitleTrack < 0
                                ? Theme.primaryMuted : "transparent"
                            border.width: Player.activeSubtitleTrack < 0 ? 1 : 0
                            border.color: Theme.borderHighlight

                            RowLayout {
                                anchors.fill: parent
                                anchors.leftMargin: 12
                                anchors.rightMargin: 12
                                spacing: 10

                                Icon {
                                    name: Player.activeSubtitleTrack < 0
                                        ? "radio-button-on" : "radio-button-off"
                                    size: 18
                                    color: Theme.textPrimary
                                }

                                Text {
                                    Layout.fillWidth: true
                                    text: qsTr("Disattivati (Nessun sottotitolo)")
                                    color: Theme.textPrimary
                                    font.pixelSize: 14
                                    elide: Text.ElideRight
                                }
                            }

                            MouseArea {
                                anchors.fill: parent
                                cursorShape: Qt.PointingHandCursor
                                onClicked: {
                                    Player.setSubtitleTrack(-1);
                                    root.tracksModalOpen = false;
                                    root.showControls();
                                }
                            }
                        }

                        Repeater {
                            model: tracksModal.activeTab === 0
                                ? Player.audioTracks : Player.subtitleTracks

                            delegate: Rectangle {
                                required property var modelData

                                readonly property bool selected: modelData.selected === true

                                width: tracksList.width
                                height: 46
                                radius: Theme.radiusMd
                                color: selected ? Theme.primaryMuted : "transparent"
                                border.width: selected ? 1 : 0
                                border.color: Theme.borderHighlight

                                RowLayout {
                                    anchors.fill: parent
                                    anchors.leftMargin: 12
                                    anchors.rightMargin: 12
                                    spacing: 10

                                    Icon {
                                        name: selected ? "radio-button-on"
                                                       : "radio-button-off"
                                        size: 18
                                        color: Theme.textPrimary
                                    }

                                    Text {
                                        Layout.fillWidth: true
                                        text: modelData.label
                                        color: Theme.textPrimary
                                        font.pixelSize: 14
                                        elide: Text.ElideRight
                                    }

                                    Rectangle {
                                        visible: modelData.language !== ""
                                        Layout.preferredWidth: langText.implicitWidth + 12
                                        Layout.preferredHeight: 20
                                        radius: 5
                                        color: Theme.glassButton

                                        Text {
                                            id: langText

                                            anchors.centerIn: parent
                                            text: modelData.language
                                            color: Theme.textSecondary
                                            font.pixelSize: 10
                                            font.weight: Font.ExtraBold
                                        }
                                    }
                                }

                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: {
                                        if (tracksModal.activeTab === 0)
                                            Player.setAudioTrack(modelData.id);
                                        else
                                            Player.setSubtitleTrack(modelData.id);
                                        root.tracksModalOpen = false;
                                        root.showControls();
                                    }
                                }
                            }
                        }

                        Text {
                            visible: (tracksModal.activeTab === 0
                                      && Player.audioTracks.length === 0)
                                     || (tracksModal.activeTab === 1
                                         && Player.subtitleTracks.length === 0)
                            width: parent.width
                            text: tracksModal.activeTab === 0
                                ? qsTr("Nessuna traccia audio disponibile.")
                                : qsTr("Nessun sottotitolo disponibile.")
                            color: Theme.textMuted
                            font.pixelSize: 13
                            topPadding: 8
                            bottomPadding: 8
                        }
                    }
                }
            }
        }
    }

    // Modale Velocità di Riproduzione.
    Rectangle {
        anchors.fill: parent
        color: Theme.modalOverlay
        visible: root.speedModalOpen

        MouseArea {
            anchors.fill: parent
            onClicked: {
                root.speedModalOpen = false;
                root.showControls();
            }
        }

        Rectangle {
            anchors.centerIn: parent
            width: Math.min(360, root.width - 48)
            height: speedColumn.implicitHeight + 40
            radius: Theme.radiusLg
            color: "#161618"
            border.width: 1
            border.color: Theme.border

            MouseArea {
                anchors.fill: parent
            }

            ColumnLayout {
                id: speedColumn

                anchors.fill: parent
                anchors.margins: 20
                spacing: 6

                RowLayout {
                    Layout.fillWidth: true
                    Layout.bottomMargin: 8
                    spacing: 10

                    Icon {
                        name: "play-forward-outline"
                        size: 22
                        color: Theme.textPrimary
                    }

                    Text {
                        Layout.fillWidth: true
                        text: qsTr("Velocità di Riproduzione")
                        color: Theme.textPrimary
                        font.pixelSize: 17
                        font.weight: Font.Bold
                    }

                    Rectangle {
                        Layout.preferredWidth: 32
                        Layout.preferredHeight: 32
                        radius: 16
                        color: Theme.glassButton

                        Icon {
                            anchors.centerIn: parent
                            name: "close"
                            size: 16
                            color: Theme.textPrimary
                        }

                        MouseArea {
                            anchors.fill: parent
                            cursorShape: Qt.PointingHandCursor
                            onClicked: {
                                root.speedModalOpen = false;
                                root.showControls();
                            }
                        }
                    }
                }

                Repeater {
                    model: [0.5, 0.75, 1, 1.25, 1.5, 2]

                    delegate: Rectangle {
                        required property var modelData

                        readonly property bool selected:
                            Player.playbackSpeed === modelData

                        Layout.fillWidth: true
                        Layout.preferredHeight: 46
                        radius: Theme.radiusMd
                        color: selected ? Theme.primaryMuted : "transparent"
                        border.width: selected ? 1 : 0
                        border.color: Theme.borderHighlight

                        RowLayout {
                            anchors.fill: parent
                            anchors.leftMargin: 12
                            anchors.rightMargin: 12
                            spacing: 10

                            Icon {
                                name: selected ? "radio-button-on" : "radio-button-off"
                                size: 18
                                color: Theme.textPrimary
                            }

                            Text {
                                Layout.fillWidth: true
                                text: modelData === 1 ? qsTr("Normale (1.0x)")
                                                      : modelData + "x"
                                color: Theme.textPrimary
                                font.pixelSize: 14
                            }
                        }

                        MouseArea {
                            anchors.fill: parent
                            cursorShape: Qt.PointingHandCursor
                            onClicked: {
                                Player.setPlaybackSpeed(modelData);
                                root.speedModalOpen = false;
                                root.showControls();
                            }
                        }
                    }
                }
            }
        }
    }

    // --- Mini-player: controlli essenziali sopra il video ristretto.
    // Play/pausa, volume/muto, espandi, chiudi (chiudere il mini
    // chiude la riproduzione, come Chiudi). Niente auto-next qui.
    Rectangle {
        anchors.fill: parent
        visible: root.mini
        color: "transparent"
        border.width: 1
        border.color: Theme.borderHighlight
        radius: Theme.radiusMd

        Rectangle {
            anchors.top: parent.top
            anchors.left: parent.left
            anchors.right: parent.right
            height: 64
            radius: Theme.radiusMd
            gradient: Gradient {
                GradientStop { position: 0; color: Qt.rgba(0, 0, 0, 0.75) }
                GradientStop { position: 1; color: "transparent" }
            }

            RowLayout {
                anchors.top: parent.top
                anchors.left: parent.left
                anchors.right: parent.right
                anchors.margins: 10
                spacing: 8

                Rectangle {
                    Layout.preferredWidth: miniBadgeText.implicitWidth + 12
                    Layout.preferredHeight: 18
                    radius: 5
                    color: Player.isLive ? Theme.liveRed : Theme.primary

                    Text {
                        id: miniBadgeText

                        anchors.centerIn: parent
                        text: Player.isLive ? qsTr("LIVE")
                              : Player.kind === "series" ? qsTr("SERIE") : qsTr("FILM")
                        color: Player.isLive ? Theme.textPrimary : Theme.textOnPrimary
                        font.pixelSize: 9
                        font.weight: Font.ExtraBold
                        font.letterSpacing: 0.5
                    }
                }

                Text {
                    Layout.fillWidth: true
                    text: Player.title
                    color: Theme.textPrimary
                    font.pixelSize: 13
                    font.weight: Font.Bold
                    elide: Text.ElideRight
                }

                CtrlButton {
                    icon: "expand-outline"
                    tooltip: qsTr("Espandi player (P)")
                    onClicked: root.toggleMini()
                }

                CtrlButton {
                    icon: "close"
                    tooltip: qsTr("Chiudi player")
                    onClicked: root.closePlayer()
                }
            }
        }

        Rectangle {
            anchors.bottom: parent.bottom
            anchors.left: parent.left
            anchors.right: parent.right
            height: 72
            radius: Theme.radiusMd
            gradient: Gradient {
                GradientStop { position: 0; color: "transparent" }
                GradientStop { position: 1; color: Qt.rgba(0, 0, 0, 0.75) }
            }

            RowLayout {
                anchors.bottom: parent.bottom
                anchors.left: parent.left
                anchors.right: parent.right
                anchors.margins: 10
                spacing: 8

                CtrlButton {
                    visible: Player.canZap
                    icon: "chevron-back"
                    tooltip: qsTr("Canale precedente (PagGiù)")
                    onClicked: Player.zapPrevious()
                }

                CtrlButton {
                    icon: Player.paused ? "play" : "pause"
                    tooltip: Player.paused ? qsTr("Riproduci") : qsTr("Pausa")
                    onClicked: Player.togglePlayPause()
                }

                CtrlButton {
                    visible: Player.canZap
                    icon: "chevron-forward"
                    tooltip: qsTr("Canale successivo (PagSu)")
                    onClicked: Player.zapNext()
                }

                Item { Layout.fillWidth: true }

                CtrlButton {
                    icon: Player.muted || Player.volume === 0 ? "volume-mute"
                          : Player.volume < 0.5 ? "volume-low" : "volume-high"
                    tooltip: Player.muted ? qsTr("Riattiva audio") : qsTr("Muto")
                    onClicked: Player.toggleMute()
                }

                Slider {
                    id: miniVolumeSlider

                    Layout.preferredWidth: 64
                    from: 0
                    to: 1
                    stepSize: 0.05
                    value: Player.muted ? 0 : Player.volume
                    focusPolicy: Qt.NoFocus
                    onMoved: Player.setVolume(value)

                    background: Rectangle {
                        x: miniVolumeSlider.leftPadding
                        y: miniVolumeSlider.topPadding
                           + miniVolumeSlider.availableHeight / 2 - height / 2
                        width: miniVolumeSlider.availableWidth
                        height: 4
                        radius: 2
                        color: Theme.glassButton

                        Rectangle {
                            width: miniVolumeSlider.visualPosition * parent.width
                            height: parent.height
                            radius: 2
                            color: Theme.primary
                        }
                    }

                    handle: Rectangle {
                        x: miniVolumeSlider.leftPadding
                           + miniVolumeSlider.visualPosition
                             * (miniVolumeSlider.availableWidth - width)
                        y: miniVolumeSlider.topPadding
                           + miniVolumeSlider.availableHeight / 2 - height / 2
                        width: 14
                        height: 14
                        radius: 7
                        color: Theme.primary
                    }
                }
            }
        }
    }

    ShortcutsModal {
        anchors.fill: parent
        visible: root.shortcutsModalOpen && !root.mini
        onClosed: {
            root.shortcutsModalOpen = false;
            root.showControls();
        }
    }

    DiagnosticsModal {
        anchors.fill: parent
        visible: root.diagnosticsModalOpen && !root.mini
        onClosed: {
            root.diagnosticsModalOpen = false;
            root.showControls();
        }
    }
}
