import QtQuick
import Streamix
import StreamixPlayer
import QtQuick.Controls
import QtQuick.Layouts
import QtQuick.Window

Item {
    id: root
    objectName: "playerView"

    property var windowRef: null
    readonly property bool isFullscreen: windowRef !== null
                                         && windowRef.visibility === Window.FullScreen

    property int visibilityBeforeFullscreen: Window.Windowed
    property bool controlsVisible: true
    property point lastPointerPosition: Qt.point(-10000, -10000)
    property bool pointerPositionKnown: false
    readonly property bool controlsPinned: !Player.playing
                                           || Player.errorMessage !== ""
                                           || modalOpen
                                           || Player.resumePromptVisible
                                           || volumeSlider.pressed
                                           || timeline.scrubbing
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
    readonly property bool mini: Player.miniPlayer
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
        if (controlsPinned)
            hideTimer.stop();
        else
            hideTimer.restart();
    }

    onControlsPinnedChanged: {
        if (!Player.open || mini)
            return;
        if (controlsPinned) {
            controlsVisible = true;
            hideTimer.stop();
        } else if (controlsVisible) {
            hideTimer.restart();
        }
    }

    function toggleFullscreen() {
        if (windowRef === null)
            return;
        if (isFullscreen) {
            windowRef.visibility = windowRef.visibilityBeforeFullscreen !== undefined
                ? windowRef.visibilityBeforeFullscreen
                : visibilityBeforeFullscreen;
        } else {
            visibilityBeforeFullscreen = windowRef.visibility;
            if (windowRef.visibilityBeforeFullscreen !== undefined)
                windowRef.visibilityBeforeFullscreen = windowRef.visibility;
            windowRef.visibility = Window.FullScreen;
        }
        showControls();
    }

    function closePlayer() {
        if (isFullscreen)
            windowRef.visibility = windowRef.visibilityBeforeFullscreen !== undefined
                ? windowRef.visibilityBeforeFullscreen
                : visibilityBeforeFullscreen;
        Player.close();
    }

    function toggleMini() {
        if (!Player.miniPlayer && isFullscreen)
            windowRef.visibility = windowRef.visibilityBeforeFullscreen !== undefined
                ? windowRef.visibilityBeforeFullscreen
                : visibilityBeforeFullscreen;
        Player.toggleMiniPlayer();
        showControls();
    }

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
        interval: 2800
        onTriggered: {
            if (Player.open && !root.mini && !root.controlsPinned)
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
        interval: 1500
        onTriggered: root.fitFeedback = ""
    }

    Timer {
        id: singleClickTimer
        interval: 280
        onTriggered: Player.togglePlayPause()
    }

    Keys.onPressed: function(event) {
        if (!Player.open)
            return;
        if (root.modalOpen) {
            if (event.key === Qt.Key_Question || event.key === Qt.Key_H) {
                root.shortcutsModalOpen = !root.shortcutsModalOpen;
                root.showControls();
                event.accepted = true;
            }
            return;
        }
        root.showControls();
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
            Player.cycleSubtitles();
            root.showControls();
            event.accepted = true;
            break;
        default:
            if (!Player.isLive && event.key >= Qt.Key_0 && event.key <= Qt.Key_9) {
                Player.seekToPercent((event.key - Qt.Key_0) * 10);
                root.showControls();
                event.accepted = true;
            }
            break;
        }
    }

    component CtrlButton: Rectangle {
        id: btn

        property string icon: ""
        property string textLabel: ""
        property string tooltip: ""

        signal clicked()

        Layout.preferredWidth: textLabel !== "" ? btnText.implicitWidth + 24 : 40
        Layout.preferredHeight: 40
        radius: Theme.radiusMd
        color: btnHover.containsMouse ? Qt.rgba(1,1,1,0.28) : Qt.rgba(1,1,1,0.18)
        border.width: 1
        border.color: Qt.rgba(1,1,1,0.12)

        Icon {
            anchors.centerIn: parent
            visible: btn.textLabel === ""
            name: btn.icon
            size: 20
            color: Theme.onVideo
        }

        Text {
            id: btnText
            anchors.centerIn: parent
            visible: btn.textLabel !== ""
            text: btn.textLabel
            color: Theme.onVideo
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
        onPointChanged: {
            if (!Player.open || root.mini)
                return;
            const position = point.position;
            const dx = position.x - root.lastPointerPosition.x;
            const dy = position.y - root.lastPointerPosition.y;
            if (root.pointerPositionKnown && dx * dx + dy * dy < 100)
                return;
            root.lastPointerPosition = position;
            root.pointerPositionKnown = true;
            root.showControls();
        }
    }

    Rectangle {
        anchors.top: parent.top
        anchors.left: parent.left
        anchors.right: parent.right
        height: 110
        enabled: root.controlsVisible && !root.mini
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
                radius: Theme.radiusMd
                color: backHover.containsMouse ? Qt.rgba(1,1,1,0.28) : Qt.rgba(1,1,1,0.18)
                border.width: 1
                border.color: Qt.rgba(1,1,1,0.12)

                RowLayout {
                    id: backRow
                    anchors.centerIn: parent
                    spacing: 2

                    Icon {
                        name: "chevron-back"
                        size: 20
                        color: Theme.onVideo
                    }

                    Text {
                        text: qsTr("Chiudi")
                        color: Theme.onVideo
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
                radius: Theme.radiusSm
                color: Player.isLive ? Theme.liveRed : Theme.primary

                Text {
                    id: liveBadgeText
                    anchors.centerIn: parent
                    text: Player.isLive ? qsTr("LIVE")
                          : Player.kind === "series" ? qsTr("SERIE") : qsTr("FILM")
                    color: Player.isLive ? Theme.onVideo : Theme.textOnPrimary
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
                    color: Theme.onVideo
                    font.pixelSize: 16
                    font.weight: Font.Bold
                    elide: Text.ElideRight
                }

                Text {
                    Layout.fillWidth: true
                    visible: Player.subtitle !== ""
                    text: Player.subtitle
                    color: Theme.onVideoSecondary
                    font.pixelSize: 12
                    elide: Text.ElideRight
                }
            }

            Rectangle {
                visible: Player.isLive
                Layout.preferredWidth: guidaRow.implicitWidth + 24
                Layout.preferredHeight: 38
                radius: Theme.radiusMd
                color: guidaHover.containsMouse ? Qt.rgba(1,1,1,0.28)
                                                : Qt.rgba(1,1,1,0.18)
                border.width: 1
                border.color: Qt.rgba(1,1,1,0.12)

                RowLayout {
                    id: guidaRow
                    anchors.centerIn: parent
                    spacing: 6

                    Icon {
                        name: "calendar-outline"
                        size: 16
                        color: Theme.onVideo
                    }

                    Text {
                        text: qsTr("Guida TV")
                        color: Theme.onVideo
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

    Rectangle {
        anchors.centerIn: parent
        width: bufferingRow.implicitWidth + 28
        height: 42
        radius: Theme.radiusMd
        color: Qt.rgba(22/255,22/255,24/255,0.72)
        border.width: 1
        border.color: Qt.rgba(1,1,1,0.12)
        visible: Player.buffering && !Player.reconnecting && Player.errorMessage === ""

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
                color: Theme.onVideo
                font.pixelSize: 13
                font.weight: Font.DemiBold
            }
        }
    }

    Rectangle {
        anchors.centerIn: parent
        width: Math.min(420, root.width - 48)
        height: reconnectColumn.implicitHeight + 40
        radius: Theme.radiusLg
        color: Qt.rgba(22/255,22/255,24/255,0.82)
        border.width: 1
        border.color: Qt.rgba(1,1,1,0.12)
        visible: Player.reconnecting
        z: 6

        ColumnLayout {
            id: reconnectColumn
            anchors.centerIn: parent
            width: parent.width - 40
            spacing: 10

            Icon {
                Layout.alignment: Qt.AlignHCenter
                name: "reload"
                size: 34
                color: Theme.primary

                RotationAnimation on rotation {
                    from: 0
                    to: 360
                    duration: 900
                    loops: Animation.Infinite
                    running: Player.reconnecting
                }
            }

            Text {
                Layout.fillWidth: true
                horizontalAlignment: Text.AlignHCenter
                text: qsTr("Riconnessione… tentativo %1 di %2")
                          .arg(Player.reconnectAttempt)
                          .arg(Player.reconnectMaxAttempts)
                color: Theme.onVideo
                font.pixelSize: 16
                font.weight: Font.Bold
                wrapMode: Text.Wrap
            }

            Text {
                Layout.fillWidth: true
                horizontalAlignment: Text.AlignHCenter
                text: Player.isLive
                      ? qsTr("Lo stream si è interrotto: Streamix riprova da sola.")
                      : qsTr("Lo stream si è interrotto: la riproduzione riprenderà dalla posizione raggiunta.")
                color: Theme.onVideoSecondary
                font.pixelSize: 12
                wrapMode: Text.Wrap
            }

            RowLayout {
                Layout.alignment: Qt.AlignHCenter
                Layout.topMargin: 4
                spacing: 10

                Rectangle {
                    Layout.preferredWidth: cancelReconnectText.implicitWidth + 28
                    Layout.preferredHeight: 40
                    radius: Theme.radiusMd
                    color: Qt.rgba(1,1,1,0.18)
                    border.width: 1
                    border.color: Qt.rgba(1,1,1,0.12)

                    Text {
                        id: cancelReconnectText
                        anchors.centerIn: parent
                        text: qsTr("Annulla")
                        color: Theme.onVideo
                        font.pixelSize: 13
                        font.weight: Font.DemiBold
                    }

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: Player.cancelReconnect()
                    }
                }

                Rectangle {
                    Layout.preferredWidth: closeReconnectText.implicitWidth + 28
                    Layout.preferredHeight: 40
                    radius: Theme.radiusMd
                    color: Theme.primary

                    Text {
                        id: closeReconnectText
                        anchors.centerIn: parent
                        text: qsTr("Chiudi")
                        color: Theme.textOnPrimary
                        font.pixelSize: 13
                        font.weight: Font.Bold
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

    Rectangle {
        anchors.centerIn: parent
        width: 76
        height: 76
        radius: Theme.radiusMd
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
        color: Qt.rgba(22/255,22/255,24/255,0.72)
        border.width: 1
        border.color: Qt.rgba(1,1,1,0.12)
        visible: root.volumeHudVisible && Player.errorMessage === "" && !root.mini

        RowLayout {
            id: volumeHudRow
            anchors.centerIn: parent
            spacing: 8

            Icon {
                name: Player.muted || Player.volume === 0 ? "volume-mute"
                      : Player.volume < 0.5 ? "volume-low" : "volume-high"
                size: 24
                color: Theme.onVideo
            }

            Text {
                text: qsTr("%1%").arg(Player.muted ? 0 : Math.round(Player.volume * 100))
                color: Theme.onVideo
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
        color: Qt.rgba(22/255,22/255,24/255,0.72)
        border.width: 1
        border.color: Qt.rgba(1,1,1,0.12)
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
                color: Theme.onVideo
                font.pixelSize: 17
                font.weight: Font.Bold
            }

            Text {
                Layout.fillWidth: true
                horizontalAlignment: Text.AlignHCenter
                text: Player.errorMessage
                color: Theme.onVideoSecondary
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
                    radius: Theme.radiusMd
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
                    radius: Theme.radiusMd
                    color: Qt.rgba(1,1,1,0.18)
                    border.width: 1
                    border.color: Qt.rgba(1,1,1,0.12)

                    Text {
                        id: closeErrorText
                        anchors.centerIn: parent
                        text: qsTr("Chiudi")
                        color: Theme.onVideo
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

    Rectangle {
        id: bottomBar

        anchors.bottom: parent.bottom
        anchors.left: parent.left
        anchors.right: parent.right
        height: Player.isLive ? 110 : 148
        enabled: root.controlsVisible && !root.mini
        opacity: root.controlsVisible && !root.mini ? 1 : 0
        visible: opacity > 0
        Behavior on opacity { NumberAnimation { duration: 200 } }
        gradient: Gradient {
            GradientStop { position: 0; color: "transparent" }
            GradientStop { position: 1; color: Qt.rgba(0, 0, 0, 0.75) }
        }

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

            property real dragPosition: -1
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
                color: Qt.rgba(1,1,1,0.18)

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
                radius: Theme.radiusMd
                color: Qt.rgba(22/255,22/255,24/255,0.72)
                border.width: 1
                border.color: Qt.rgba(1,1,1,0.12)
                anchors.bottom: parent.top
                anchors.bottomMargin: 4
                x: Math.max(0, Math.min(parent.width - width,
                                        timeline.progress * parent.width - width / 2))

                Text {
                    id: timelineTooltipText

                    anchors.centerIn: parent
                    text: root.formatTime(timeline.dragPosition >= 0 ? timeline.dragPosition : timeline.shownPosition)
                    color: Theme.onVideo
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
                color: Theme.onVideo
                font.pixelSize: 13
                font.weight: Font.DemiBold
            }

            Rectangle {
                visible: Player.isLive
                Layout.preferredWidth: direttaRow.implicitWidth + 20
                Layout.preferredHeight: 30
                radius: Theme.radiusMd
                color: Qt.rgba(1,1,1,0.18)
                border.width: 1
                border.color: Qt.rgba(1,1,1,0.12)

                RowLayout {
                    id: direttaRow
                    anchors.centerIn: parent
                    spacing: 6

                    Rectangle {
                        Layout.preferredWidth: 7
                        Layout.preferredHeight: 7
                        radius: Theme.radiusSm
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
                        color: Player.behindLive ? Theme.liveRed : Theme.onVideo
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
                    color: Qt.rgba(1,1,1,0.18)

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

    Rectangle {
        anchors.centerIn: parent
        width: fitFeedbackText.implicitWidth + 28
        height: 48
        radius: Theme.radiusMd
        color: Qt.rgba(22/255,22/255,24/255,0.72)
        border.width: 1
        border.color: Qt.rgba(1,1,1,0.12)
        visible: root.fitFeedback !== ""

        Text {
            id: fitFeedbackText

            anchors.centerIn: parent
            text: root.fitFeedback
            color: Theme.onVideo
            font.pixelSize: 15
            font.weight: Font.Bold
        }
    }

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
            color: Qt.rgba(22/255,22/255,24/255,0.72)
            border.width: 1
            border.color: Qt.rgba(1,1,1,0.12)

            ColumnLayout {
                id: resumeColumn

                anchors.centerIn: parent
                width: parent.width - 48
                spacing: 12

                Icon {
                    Layout.alignment: Qt.AlignHCenter
                    name: "play-circle-outline"
                    size: 34
                    color: Theme.onVideo
                }

                Text {
                    Layout.fillWidth: true
                    horizontalAlignment: Text.AlignHCenter
                    text: qsTr("Vuoi riprendere la visione?")
                    color: Theme.onVideo
                    font.pixelSize: 17
                    font.weight: Font.Bold
                    wrapMode: Text.Wrap
                }

                Text {
                    Layout.fillWidth: true
                    horizontalAlignment: Text.AlignHCenter
                    text: qsTr("Hai lasciato questo contenuto a %1.")
                        .arg(root.formatTime(Player.resumePromptTime))
                    color: Theme.onVideoSecondary
                    font.pixelSize: 13
                    wrapMode: Text.Wrap
                }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 44
                    radius: Theme.radiusMd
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
                    radius: Theme.radiusMd
                    color: Qt.rgba(1,1,1,0.18)
                    border.width: 1
                    border.color: Qt.rgba(1,1,1,0.12)

                    Text {
                        anchors.centerIn: parent
                        text: qsTr("Dall'inizio")
                        color: Theme.onVideo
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

    Rectangle {
        anchors.right: parent.right
        anchors.bottom: bottomBar.top
        anchors.rightMargin: 16
        anchors.bottomMargin: 8
        width: Math.min(360, root.width - 32)
        height: autoNextColumn.implicitHeight + 32
        radius: Theme.radiusMd
        color: Qt.rgba(22/255,22/255,24/255,0.72)
        border.width: 1
        border.color: Qt.rgba(1,1,1,0.12)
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
                    color: Theme.onVideo
                }

                Text {
                    Layout.fillWidth: true
                    text: qsTr("Prossimo episodio tra %1").arg(Player.autoNextRemaining)
                    color: Theme.onVideo
                    font.pixelSize: 15
                    font.weight: Font.Bold
                    elide: Text.ElideRight
                }
            }

            Text {
                Layout.fillWidth: true
                text: Player.autoNextTitle
                color: Theme.onVideoSecondary
                font.pixelSize: 13
                elide: Text.ElideRight
            }

            RowLayout {
                Layout.topMargin: 4
                spacing: 10

                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 40
                    radius: Theme.radiusMd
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
                    radius: Theme.radiusMd
                    color: Qt.rgba(1,1,1,0.18)
                    border.width: 1
                    border.color: Qt.rgba(1,1,1,0.12)

                    Text {
                        anchors.centerIn: parent
                        text: qsTr("Annulla")
                        color: Theme.onVideo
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

    Rectangle {
        id: tracksModal

        anchors.fill: parent
        color: Theme.modalOverlay
        visible: root.tracksModalOpen

        property int activeTab: 0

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
            border.color: Qt.rgba(1,1,1,0.12)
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
                        color: Theme.onVideo
                    }

                    Text {
                        Layout.fillWidth: true
                        text: qsTr("Audio & Sottotitoli")
                        color: Theme.onVideo
                        font.pixelSize: 17
                        font.weight: Font.Bold
                    }

                    Rectangle {
                        Layout.preferredWidth: 32
                        Layout.preferredHeight: 32
                        radius: Theme.radiusMd
                        color: Qt.rgba(1,1,1,0.18)

                        Icon {
                            anchors.centerIn: parent
                            name: "close"
                            size: 16
                            color: Theme.onVideo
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
                            radius: Theme.radiusMd
                            color: selected ? Theme.primaryMuted : "#1c1c1e"
                            border.width: 1
                            border.color: selected ? Theme.borderActive : Qt.rgba(1,1,1,0.12)

                            RowLayout {
                                anchors.centerIn: parent
                                spacing: 6

                                Icon {
                                    name: modelData.icon
                                    size: 15
                                    color: selected ? Theme.onVideo
                                                    : Theme.onVideoSecondary
                                }

                                Text {
                                    text: modelData.label
                                    color: selected ? Theme.onVideo
                                                    : Theme.onVideoSecondary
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

                        Rectangle {
                            visible: tracksModal.activeTab === 1
                            width: parent.width
                            height: 46
                            radius: Theme.radiusMd
                            color: Player.activeSubtitleTrack < 0
                                ? Theme.primaryMuted : "transparent"
                            border.width: Player.activeSubtitleTrack < 0 ? 1 : 0
                            border.color: Qt.rgba(1,1,1,0.25)

                            RowLayout {
                                anchors.fill: parent
                                anchors.leftMargin: 12
                                anchors.rightMargin: 12
                                spacing: 10

                                Icon {
                                    name: Player.activeSubtitleTrack < 0
                                        ? "radio-button-on" : "radio-button-off"
                                    size: 18
                                    color: Theme.onVideo
                                }

                                Text {
                                    Layout.fillWidth: true
                                    text: qsTr("Disattivati (Nessun sottotitolo)")
                                    color: Theme.onVideo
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
                                border.color: Qt.rgba(1,1,1,0.25)

                                RowLayout {
                                    anchors.fill: parent
                                    anchors.leftMargin: 12
                                    anchors.rightMargin: 12
                                    spacing: 10

                                    Icon {
                                        name: selected ? "radio-button-on"
                                                       : "radio-button-off"
                                        size: 18
                                        color: Theme.onVideo
                                    }

                                    Text {
                                        Layout.fillWidth: true
                                        text: modelData.label
                                        color: Theme.onVideo
                                        font.pixelSize: 14
                                        elide: Text.ElideRight
                                    }

                                    Rectangle {
                                        visible: modelData.language !== ""
                                        Layout.preferredWidth: langText.implicitWidth + 12
                                        Layout.preferredHeight: 20
                                        radius: Theme.radiusSm
                                        color: Qt.rgba(1,1,1,0.18)

                                        Text {
                                            id: langText

                                            anchors.centerIn: parent
                                            text: modelData.language
                                            color: Theme.onVideoSecondary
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
                            color: Theme.onVideoMuted
                            font.pixelSize: 13
                            topPadding: 8
                            bottomPadding: 8
                        }
                    }
                }
            }
        }
    }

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
            border.color: Qt.rgba(1,1,1,0.12)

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
                        color: Theme.onVideo
                    }

                    Text {
                        Layout.fillWidth: true
                        text: qsTr("Velocità di Riproduzione")
                        color: Theme.onVideo
                        font.pixelSize: 17
                        font.weight: Font.Bold
                    }

                    Rectangle {
                        Layout.preferredWidth: 32
                        Layout.preferredHeight: 32
                        radius: Theme.radiusMd
                        color: Qt.rgba(1,1,1,0.18)

                        Icon {
                            anchors.centerIn: parent
                            name: "close"
                            size: 16
                            color: Theme.onVideo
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
                        border.color: Qt.rgba(1,1,1,0.25)

                        RowLayout {
                            anchors.fill: parent
                            anchors.leftMargin: 12
                            anchors.rightMargin: 12
                            spacing: 10

                            Icon {
                                name: selected ? "radio-button-on" : "radio-button-off"
                                size: 18
                                color: Theme.onVideo
                            }

                            Text {
                                Layout.fillWidth: true
                                text: modelData === 1 ? qsTr("Normale (1.0x)")
                                                      : modelData + "x"
                                color: Theme.onVideo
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

    Rectangle {
        anchors.fill: parent
        visible: root.mini
        color: "transparent"
        border.width: 1
        border.color: Qt.rgba(1,1,1,0.25)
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
                    radius: Theme.radiusSm
                    color: Player.isLive ? Theme.liveRed : Theme.primary

                    Text {
                        id: miniBadgeText

                        anchors.centerIn: parent
                        text: Player.isLive ? qsTr("LIVE")
                              : Player.kind === "series" ? qsTr("SERIE") : qsTr("FILM")
                        color: Player.isLive ? Theme.onVideo : Theme.textOnPrimary
                        font.pixelSize: 9
                        font.weight: Font.ExtraBold
                        font.letterSpacing: 0.5
                    }
                }

                Text {
                    Layout.fillWidth: true
                    text: Player.title
                    color: Theme.onVideo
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
                        color: Qt.rgba(1,1,1,0.18)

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
