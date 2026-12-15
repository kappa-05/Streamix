import QtQuick
import Streamix
import QtQuick.Layouts
import QtQuick.Controls

// Diagnostica player (Blocco 8b), come la web app
// (PlayerDiagnosticsModal): valori reali libmpv letti in C++,
// aggiornati ogni secondo mentre la modale è aperta, report
// copiabile senza indirizzi del flusso né credenziali.
Item {
    id: root

    signal closed()

    property string copyFeedback: ""

    onVisibleChanged: {
        if (visible) {
            copyFeedback = "";
            Player.refreshDiagnostics();
        }
    }

    Timer {
        interval: 1000
        repeat: true
        running: root.visible
        onTriggered: Player.refreshDiagnostics()
    }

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
        height: Math.min(root.height - 64, 640)
        radius: Theme.radiusLg
        color: "#161618"
        border.width: 1
        border.color: Theme.border
        clip: true

        MouseArea {
            anchors.fill: parent
        }

        ColumnLayout {
            anchors.fill: parent
            spacing: 0

            RowLayout {
                Layout.fillWidth: true
                Layout.leftMargin: 20
                Layout.rightMargin: 20
                Layout.topMargin: 16
                Layout.bottomMargin: 16
                spacing: 10

                Icon {
                    name: "pulse-outline"
                    size: 20
                    color: Theme.primary
                }

                Text {
                    Layout.fillWidth: true
                    text: qsTr("Diagnostica player")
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

            Rectangle {
                Layout.fillWidth: true
                Layout.preferredHeight: 1
                color: Theme.border
            }

            Flickable {
                Layout.fillWidth: true
                Layout.fillHeight: true
                contentWidth: width
                contentHeight: diagColumn.implicitHeight + 40
                clip: true
                boundsBehavior: Flickable.StopAtBounds
                ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }

                ColumnLayout {
                    id: diagColumn

                    x: 20
                    y: 20
                    width: parent.width - 40
                    spacing: 8

                    Text {
                        Layout.fillWidth: true
                        Layout.bottomMargin: 8
                        text: qsTr("Dati tecnici della sessione corrente. Il report non include indirizzi del flusso né credenziali.")
                        color: Theme.textSecondary
                        font.pixelSize: 12
                        wrapMode: Text.Wrap
                    }

                    GridLayout {
                        Layout.fillWidth: true
                        columns: 2
                        columnSpacing: 8
                        rowSpacing: 8

                        Repeater {
                            model: Player.diagnosticsRows

                            delegate: Rectangle {
                                required property var modelData

                                Layout.fillWidth: true
                                Layout.preferredHeight: 48
                                radius: Theme.radiusMd
                                color: Theme.card
                                border.width: 1
                                border.color: Theme.border

                                ColumnLayout {
                                    anchors.fill: parent
                                    anchors.margins: 11
                                    spacing: 2

                                    Text {
                                        Layout.fillWidth: true
                                        text: modelData.label
                                        color: Theme.textSecondary
                                        font.pixelSize: 11
                                        elide: Text.ElideRight
                                    }

                                    Text {
                                        Layout.fillWidth: true
                                        text: modelData.value
                                        color: Theme.textPrimary
                                        font.pixelSize: 13
                                        font.weight: Font.Bold
                                        elide: Text.ElideRight
                                    }
                                }
                            }
                        }
                    }

                    Text {
                        Layout.fillWidth: true
                        Layout.topMargin: 12
                        text: qsTr("Errori registrati")
                        color: Theme.textPrimary
                        font.pixelSize: 13
                        font.weight: Font.Bold
                    }

                    Text {
                        Layout.fillWidth: true
                        visible: Player.diagnosticsErrors.length === 0
                        text: qsTr("Nessun errore registrato in questa sessione.")
                        color: Theme.textSecondary
                        font.pixelSize: 12
                    }

                    Repeater {
                        model: Player.diagnosticsErrors

                        delegate: Rectangle {
                            required property var modelData

                            Layout.fillWidth: true
                            implicitHeight: errorRow.implicitHeight + 20
                            radius: Theme.radiusMd
                            color: Qt.rgba(250 / 255, 45 / 255, 72 / 255, 0.10)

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
                                    text: modelData
                                    color: Theme.accentRed
                                    font.pixelSize: 12
                                    wrapMode: Text.Wrap
                                }
                            }
                        }
                    }
                }
            }

            Rectangle {
                Layout.fillWidth: true
                Layout.preferredHeight: 1
                color: Theme.border
            }

            Rectangle {
                Layout.fillWidth: true
                Layout.preferredHeight: 66
                color: "#161618"

                RowLayout {
                    anchors.fill: parent
                    anchors.leftMargin: 20
                    anchors.rightMargin: 20
                    anchors.topMargin: 14
                    anchors.bottomMargin: 14
                    spacing: 10

                Rectangle {
                    Layout.preferredWidth: copyRow.implicitWidth + 28
                    Layout.preferredHeight: 38
                    radius: Theme.radiusPill
                    color: Theme.primary

                    RowLayout {
                        id: copyRow

                        anchors.centerIn: parent
                        spacing: 7

                        Icon {
                            name: "copy-outline"
                            size: 17
                            color: Theme.textOnPrimary
                        }

                        Text {
                            text: qsTr("Copia report")
                            color: Theme.textOnPrimary
                            font.pixelSize: 13
                            font.weight: Font.Bold
                        }
                    }

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: root.copyFeedback =
                            Player.copyDiagnosticsReport()
                            ? qsTr("Copiato")
                            : qsTr("Copia non disponibile")
                    }
                }

                    Text {
                        text: root.copyFeedback
                        color: Theme.textSecondary
                        font.pixelSize: 12
                    }

                    Item { Layout.fillWidth: true }
                }
            }
        }
    }
}
