import QtQuick
import Streamix
import QtQuick.Controls
import QtQuick.Layouts

// Modale "Carica Playlist IPTV", come nella web app: segmenti Xtream
// Codes / Link M3U Diretto, playlist salvate, box errore con titolo e
// dettaglio. Lo switch bypass proxy della web qui non esiste (app
// nativa, connessione diretta).
Item {
    id: root

    // False quando nessun account è collegato: la modale è un muro,
    // niente X e niente Esc (come canClose della web app).
    property bool canClose: false

    signal closed()

    property string loginMode: "xtream"
    property string localError: ""
    readonly property string errorText: localError !== "" ? localError : Session.errorMessage

    opacity: visible ? 1 : 0
    Behavior on opacity { NumberAnimation { duration: 160 } }

    Shortcut {
        sequence: "Escape"
        enabled: root.visible && root.canClose
        onActivated: root.closed()
    }

    Connections {
        target: Session
        function onLoginSucceeded() {
            passwordField.text = "";
            m3uUrlField.text = ""; // Può contenere credenziali.
            root.localError = "";
        }
    }

    function submit() {
        if (Session.busy)
            return;
        root.localError = "";
        Session.clearError();
        if (root.loginMode === "xtream") {
            if (hostField.text.trim() === "" || usernameField.text.trim() === "") {
                root.localError = qsTr("Inserisci sia l'indirizzo del server che lo username.");
                return;
            }
            Session.loginXtream(hostField.text, usernameField.text, passwordField.text);
        } else {
            if (m3uUrlField.text.trim() === "") {
                root.localError = qsTr("Inserisci l'indirizzo URL della playlist M3U.");
                return;
            }
            Session.loginM3u(m3uNameField.text, m3uUrlField.text);
        }
    }

    // Campo con etichetta, come i form della web app.
    component LabeledField: ColumnLayout {
        id: fieldRoot

        property string label: ""
        property string placeholder: ""
        property bool passwordField: false
        property bool showPassword: false
        property alias text: input.text

        signal accepted()

        spacing: 4

        Text {
            text: fieldRoot.label
            color: Theme.textSecondary
            font.pixelSize: 11
            font.weight: Font.DemiBold
        }

        Rectangle {
            Layout.fillWidth: true
            Layout.preferredHeight: 44
            radius: Theme.radiusMd
            color: Theme.card
            border.width: 1
            border.color: input.activeFocus ? Theme.borderActive : Theme.border

            TextField {
                id: input
                anchors.fill: parent
                leftPadding: 12
                rightPadding: fieldRoot.passwordField ? 38 : 12
                placeholderText: fieldRoot.placeholder
                placeholderTextColor: Theme.textMuted
                color: Theme.textPrimary
                font.pixelSize: 13
                verticalAlignment: TextInput.AlignVCenter
                background: null
                echoMode: fieldRoot.passwordField && !fieldRoot.showPassword
                          ? TextInput.Password : TextInput.Normal
                onAccepted: fieldRoot.accepted()
            }

            MouseArea {
                anchors.right: parent.right
                anchors.rightMargin: 6
                anchors.verticalCenter: parent.verticalCenter
                width: 28
                height: 28
                visible: fieldRoot.passwordField
                cursorShape: Qt.PointingHandCursor
                onClicked: fieldRoot.showPassword = !fieldRoot.showPassword

                Icon {
                    anchors.centerIn: parent
                    name: fieldRoot.showPassword ? "eye-off-outline" : "eye-outline"
                    size: 16
                    color: Theme.textMuted
                }
            }
        }
    }

    Rectangle {
        anchors.fill: parent
        color: Theme.modalOverlay

        // Blocca i click verso il guscio sotto la modale.
        MouseArea { anchors.fill: parent }
    }

    Rectangle {
        id: card
        anchors.centerIn: parent
        width: Math.min(460, root.width - 32)
        height: Math.min(contentColumn.implicitHeight + 40, root.height * 0.92)
        radius: Theme.radiusLg
        color: "#161618"
        border.width: 1
        border.color: Theme.border
        clip: true

        Flickable {
            anchors.fill: parent
            anchors.margins: 20
            contentWidth: width
            contentHeight: contentColumn.implicitHeight
            clip: true
            boundsBehavior: Flickable.StopAtBounds

            ColumnLayout {
                id: contentColumn
                width: parent.width
                spacing: 0

                // Intestazione
                ColumnLayout {
                    Layout.fillWidth: true
                    Layout.bottomMargin: 14
                    spacing: 0

                    Rectangle {
                        Layout.alignment: Qt.AlignHCenter
                        Layout.preferredWidth: 44
                        Layout.preferredHeight: 44
                        Layout.bottomMargin: 8
                        radius: Theme.radiusMd
                        color: Theme.primaryMuted

                        Icon {
                            anchors.centerIn: parent
                            name: "tv-outline"
                            size: 20
                            color: Theme.primary
                        }
                    }

                    Text {
                        Layout.fillWidth: true
                        horizontalAlignment: Text.AlignHCenter
                        text: qsTr("Carica Playlist IPTV")
                        color: Theme.textPrimary
                        font.pixelSize: 20
                        font.weight: Font.ExtraBold
                    }

                    Text {
                        Layout.fillWidth: true
                        Layout.topMargin: 3
                        text: qsTr("Scegli tra credenziali Xtream Codes o link M3U diretto")
                        color: Theme.textSecondary
                        font.pixelSize: 12
                        horizontalAlignment: Text.AlignHCenter
                    }
                }

                // Segmenti Xtream / M3U
                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 38
                    Layout.bottomMargin: 14
                    radius: Theme.radiusPill
                    color: Theme.card
                    border.width: 1
                    border.color: Theme.border

                    RowLayout {
                        anchors.fill: parent
                        anchors.margins: 3
                        spacing: 0

                        Repeater {
                            model: [
                                { id: "xtream", label: qsTr("Xtream Codes"), icon: "server-outline" },
                                { id: "m3u", label: qsTr("Link M3U Diretto"), icon: "link-outline" }
                            ]

                            Rectangle {
                                required property var modelData
                                readonly property bool active: root.loginMode === modelData.id

                                Layout.fillWidth: true
                                Layout.fillHeight: true
                                radius: Theme.radiusPill
                                color: active ? Theme.primary : "transparent"

                                RowLayout {
                                    anchors.centerIn: parent
                                    spacing: 6

                                    Icon {
                                        name: modelData.icon
                                        size: 15
                                        color: active ? Theme.textOnPrimary : Theme.textSecondary
                                    }

                                    Text {
                                        text: modelData.label
                                        color: active ? Theme.textOnPrimary : Theme.textSecondary
                                        font.pixelSize: 12
                                        font.weight: active ? Font.Bold : Font.DemiBold
                                    }
                                }

                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: {
                                        root.loginMode = modelData.id;
                                        root.localError = "";
                                        Session.clearError();
                                    }
                                }
                            }
                        }
                    }
                }

                // Box errore: titolo + dettaglio su riga separata
                Rectangle {
                    Layout.fillWidth: true
                    Layout.bottomMargin: 12
                    implicitHeight: errorRow.implicitHeight + 20
                    radius: Theme.radiusMd
                    color: Qt.rgba(250 / 255, 45 / 255, 72 / 255, 0.12)
                    border.width: 1
                    border.color: Qt.rgba(250 / 255, 45 / 255, 72 / 255, 0.3)
                    visible: root.errorText !== ""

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

                        ColumnLayout {
                            Layout.fillWidth: true
                            spacing: 2

                            Text {
                                Layout.fillWidth: true
                                text: root.errorText.split("\n")[0]
                                color: Theme.accentRed
                                font.pixelSize: 12
                                wrapMode: Text.Wrap
                            }

                            Text {
                                Layout.fillWidth: true
                                text: root.errorText.split("\n").slice(1).join("\n")
                                color: Theme.textSecondary
                                font.pixelSize: 11
                                wrapMode: Text.Wrap
                                visible: text !== ""
                            }
                        }
                    }
                }

                // Form Xtream Codes
                ColumnLayout {
                    Layout.fillWidth: true
                    spacing: 10
                    visible: root.loginMode === "xtream"

                    LabeledField {
                        id: hostField
                        Layout.fillWidth: true
                        label: qsTr("Server URL / Host")
                        placeholder: qsTr("es. http://iptv-server.net:8080")
                        onAccepted: root.submit()
                    }

                    LabeledField {
                        id: usernameField
                        Layout.fillWidth: true
                        label: qsTr("Username")
                        placeholder: qsTr("Nome utente")
                        onAccepted: root.submit()
                    }

                    LabeledField {
                        id: passwordField
                        Layout.fillWidth: true
                        label: qsTr("Password")
                        placeholder: qsTr("Password")
                        passwordField: true
                        onAccepted: root.submit()
                    }
                }

                // Form Link M3U Diretto
                ColumnLayout {
                    Layout.fillWidth: true
                    spacing: 10
                    visible: root.loginMode === "m3u"

                    LabeledField {
                        id: m3uNameField
                        Layout.fillWidth: true
                        label: qsTr("Nome Playlist (Opzionale)")
                        placeholder: qsTr("es. Mia Playlist M3U")
                        onAccepted: root.submit()
                    }

                    LabeledField {
                        id: m3uUrlField
                        Layout.fillWidth: true
                        label: qsTr("URL Playlist M3U / M3U8")
                        placeholder: qsTr("https://example.com/playlist.m3u")
                        onAccepted: root.submit()
                    }
                }

                // Pulsante di connessione
                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 44
                    Layout.topMargin: 14
                    radius: Theme.radiusPill
                    color: Theme.primary
                    opacity: Session.busy ? 0.6 : 1

                    Text {
                        anchors.centerIn: parent
                        text: root.loginMode === "xtream"
                              ? qsTr("Connetti Xtream") : qsTr("Scarica e Carica M3U")
                        color: Theme.textOnPrimary
                        font.pixelSize: 13
                        font.weight: Font.Bold
                        visible: !Session.busy
                    }

                    Icon {
                        id: busyIcon
                        anchors.centerIn: parent
                        name: "reload"
                        size: 18
                        color: Theme.textOnPrimary
                        visible: Session.busy

                        RotationAnimation on rotation {
                            from: 0
                            to: 360
                            duration: 800
                            loops: Animation.Infinite
                            running: Session.busy
                        }
                    }

                    MouseArea {
                        anchors.fill: parent
                        enabled: !Session.busy
                        cursorShape: Qt.PointingHandCursor
                        onClicked: root.submit()
                    }
                }

                // Playlist salvate
                ColumnLayout {
                    Layout.fillWidth: true
                    Layout.topMargin: 20
                    spacing: 6
                    visible: Session.savedAccounts.length > 0

                    Rectangle {
                        Layout.fillWidth: true
                        Layout.preferredHeight: 1
                        Layout.bottomMargin: 6
                        color: Theme.border
                    }

                    Text {
                        text: qsTr("Playlist Salvate (%1)").arg(Session.savedAccounts.length)
                        color: Theme.textSecondary
                        font.pixelSize: 11
                        font.weight: Font.Bold
                        font.capitalization: Font.AllUppercase
                    }

                    Repeater {
                        model: Session.savedAccounts

                        Rectangle {
                            required property var modelData
                            readonly property bool isM3u: modelData.accountType === "m3u"

                            Layout.fillWidth: true
                            implicitHeight: savedRow.implicitHeight + 16
                            radius: Theme.radiusMd
                            color: Theme.card
                            border.width: 1
                            border.color: Theme.border

                            RowLayout {
                                id: savedRow
                                anchors.fill: parent
                                anchors.margins: 8
                                spacing: 8

                                ColumnLayout {
                                    Layout.fillWidth: true
                                    spacing: 2

                                    RowLayout {
                                        Layout.fillWidth: true
                                        spacing: 6

                                        Rectangle {
                                            Layout.preferredWidth: badgeText.implicitWidth + 10
                                            Layout.preferredHeight: badgeText.implicitHeight + 2
                                            radius: 3
                                            color: isM3u ? Theme.primaryMuted : Theme.surfaceElevated

                                            Text {
                                                id: badgeText
                                                anchors.centerIn: parent
                                                text: isM3u ? "M3U" : "XTREAM"
                                                color: Theme.textSecondary
                                                font.pixelSize: 9
                                                font.weight: Font.Bold
                                            }
                                        }

                                        Text {
                                            Layout.fillWidth: true
                                            text: modelData.name !== "" ? modelData.name : modelData.username
                                            color: Theme.textPrimary
                                            font.pixelSize: 12
                                            font.weight: Font.DemiBold
                                            elide: Text.ElideRight
                                        }
                                    }

                                    Text {
                                        Layout.fillWidth: true
                                        text: modelData.host
                                        color: Theme.textMuted
                                        font.pixelSize: 11
                                        elide: Text.ElideRight
                                    }
                                }

                                Rectangle {
                                    Layout.preferredWidth: openText.implicitWidth + 20
                                    Layout.preferredHeight: 26
                                    radius: Theme.radiusPill
                                    color: Theme.surfaceElevated
                                    opacity: Session.busy ? 0.6 : 1

                                    Text {
                                        id: openText
                                        anchors.centerIn: parent
                                        text: qsTr("Apri")
                                        color: Theme.textPrimary
                                        font.pixelSize: 11
                                        font.weight: Font.DemiBold
                                    }

                                    MouseArea {
                                        anchors.fill: parent
                                        enabled: !Session.busy
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: {
                                            root.localError = "";
                                            Session.connectSaved(modelData.id);
                                        }
                                    }
                                }

                                MouseArea {
                                    Layout.preferredWidth: 28
                                    Layout.preferredHeight: 28
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: Session.deleteSaved(modelData.id)

                                    Icon {
                                        anchors.centerIn: parent
                                        name: "trash-outline"
                                        size: 15
                                        color: Theme.textMuted
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // X di chiusura, solo se un account è già collegato
        Rectangle {
            anchors.top: parent.top
            anchors.right: parent.right
            anchors.topMargin: 14
            anchors.rightMargin: 14
            width: 32
            height: 32
            radius: Theme.radiusPill
            color: Theme.glassButton
            visible: root.canClose
            z: 2

            Icon {
                anchors.centerIn: parent
                name: "close"
                size: 20
                color: Theme.textSecondary
            }

            MouseArea {
                anchors.fill: parent
                cursorShape: Qt.PointingHandCursor
                onClicked: root.closed()
            }
        }
    }
}
