import QtQuick
import Streamix
import QtQuick.Layouts

// Guida scorciatoie da tastiera (Blocco 8b), come la web app
// (KeyboardShortcutsModal): elenco reale della nativa, inclusi
// zapping PagSu/PagGiù, mini-player con P e C sottotitoli funzionante.
Item {
    id: root

    signal closed()

    readonly property var shortcuts: [
        { key: "Spazio / K", desc: "Riproduci / Metti in pausa" },
        { key: "← / →", desc: "Indietro / Avanti di 10 secondi" },
        { key: "J / L", desc: "Indietro / Avanti di 10 secondi" },
        { key: "Pag ↑ / Pag ↓", desc: "Canale successivo / precedente (solo live)" },
        { key: "D", desc: "Torna alla diretta (solo live, se in ritardo)" },
        { key: "↑ / ↓", desc: "Aumenta / Diminuisci volume (±5%)" },
        { key: "Rotella Mouse", desc: "Regola volume rapidamente" },
        { key: "Clic Video", desc: "Riproduci / Pausa" },
        { key: "Doppio Clic / F", desc: "Schermo intero" },
        { key: "A", desc: "Formato video (Adatta / Riempi / Allunga)" },
        { key: "M", desc: "Attiva / Disattiva muto" },
        { key: "P", desc: "Mini-player (finestra mobile nella stessa finestra)" },
        { key: "C", desc: "Cicla le tracce dei sottotitoli" },
        { key: "0 - 9", desc: "Salta rapidamente dal 0% al 90%" },
        { key: "Esc", desc: "Chiudi modale, esci da mini-player o chiudi player" },
        { key: "? / H", desc: "Mostra / Nascondi questa guida scorciatoie" }
    ]

    Rectangle {
        anchors.fill: parent
        color: Theme.modalOverlay

        MouseArea {
            anchors.fill: parent
            onClicked: root.closed()
        }
    }

    Rectangle {
        anchors.centerIn: parent
        width: Math.min(520, root.width - 40)
        height: Math.min(shortcutsColumn.implicitHeight + 40, root.height - 64)
        radius: Theme.radiusLg
        color: "#161618"
        border.width: 1
        border.color: Theme.border
        clip: true

        MouseArea {
            anchors.fill: parent
        }

        ColumnLayout {
            id: shortcutsColumn

            anchors.fill: parent
            anchors.margins: 20
            spacing: 12

            RowLayout {
                Layout.fillWidth: true
                spacing: 10

                Icon {
                    name: "keypad-outline"
                    size: 20
                    color: Theme.primary
                }

                Text {
                    Layout.fillWidth: true
                    text: qsTr("Scorciatoie da Tastiera PC")
                    color: Theme.textPrimary
                    font.pixelSize: 16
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
                        onClicked: root.closed()
                    }
                }
            }

            Text {
                Layout.fillWidth: true
                text: qsTr("Usa i controlli rapidi da tastiera per un'esperienza fluida su PC:")
                color: Theme.textSecondary
                font.pixelSize: 12
                wrapMode: Text.Wrap
            }

            Flickable {
                Layout.fillWidth: true
                Layout.fillHeight: true
                // Senza altezza preferita la card si schiaccia su
                // intestazione+hint: la tabella è 16 righe da 34.
                Layout.preferredHeight: root.shortcuts.length * 34
                contentWidth: width
                contentHeight: shortcutsTable.implicitHeight
                clip: true
                boundsBehavior: Flickable.StopAtBounds

                Rectangle {
                    id: shortcutsTable

                    width: parent.width
                    implicitHeight: shortcutsList.implicitHeight
                    radius: 12
                    color: "transparent"
                    border.width: 1
                    border.color: Theme.border
                    clip: true

                    Column {
                        id: shortcutsList

                        width: parent.width

                        Repeater {
                            model: root.shortcuts

                            delegate: Rectangle {
                                required property var modelData
                                required property int index

                                width: shortcutsList.width
                                height: 34
                                color: index % 2 === 1
                                       ? Qt.rgba(1, 1, 1, 0.015)
                                       : Qt.rgba(1, 1, 1, 0.03)

                                RowLayout {
                                    anchors.fill: parent
                                    anchors.leftMargin: 12
                                    anchors.rightMargin: 12
                                    spacing: 14

                                    Rectangle {
                                        Layout.preferredWidth: 110
                                        Layout.preferredHeight: 24
                                        radius: 6
                                        color: Theme.primaryMuted
                                        border.width: 1
                                        border.color: Theme.borderHighlight

                                        Text {
                                            anchors.centerIn: parent
                                            text: modelData.key
                                            color: Theme.textPrimary
                                            font.pixelSize: 11
                                            font.weight: Font.Bold
                                        }
                                    }

                                    Text {
                                        Layout.fillWidth: true
                                        text: modelData.desc
                                        color: Theme.textPrimary
                                        font.pixelSize: 13
                                        elide: Text.ElideRight
                                    }
                                }

                                Rectangle {
                                    anchors.bottom: parent.bottom
                                    width: parent.width
                                    height: 1
                                    color: Theme.border
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
