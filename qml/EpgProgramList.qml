import QtQuick
import Streamix
import QtQuick.Controls
import QtQuick.Layouts

// Elenco programmi EPG condiviso da Guida TV e modale canale, come la
// web app: orari, titolo, badge in onda, barra progresso e descrizione.
// Solo programmi reali del provider: se la lista è vuota mostra lo
// stato "Guida non disponibile per questo canale".
Item {
    id: root

    // true = stile modale ("IN ONDA", "% completato"),
    // false = stile guida ("ORA IN ONDA", "%").
    property bool modalStyle: false

    ListView {
        id: programList
        anchors.fill: parent
        anchors.margins: root.modalStyle ? 16 : 16
        clip: true
        model: Epg.programsModel
        spacing: root.modalStyle ? 0 : 8
        boundsBehavior: Flickable.StopAtBounds
        ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }
        visible: count > 0 && !Epg.loading

        delegate: Rectangle {
            required property string title
            required property string description
            required property string startText
            required property string endText
            required property bool nowPlaying
            required property int progressPercent

            width: programList.width
            height: programRow.implicitHeight + 24
            radius: root.modalStyle ? 6 : Theme.radiusMd
            color: nowPlaying ? Theme.primaryMuted
                              : (root.modalStyle ? "transparent" : Theme.card)
            border.width: root.modalStyle && !nowPlaying ? 0 : 1
            border.color: nowPlaying ? Theme.borderHighlight : Theme.border

            RowLayout {
                id: programRow
                anchors.fill: parent
                anchors.leftMargin: root.modalStyle ? 10 : 14
                anchors.rightMargin: root.modalStyle ? 10 : 14
                anchors.topMargin: 12
                anchors.bottomMargin: 12
                spacing: 14

                ColumnLayout {
                    Layout.preferredWidth: 56
                    Layout.alignment: Qt.AlignTop
                    spacing: 2

                    Text {
                        Layout.alignment: Qt.AlignHCenter
                        text: startText
                        color: nowPlaying ? Theme.primary : Theme.textSecondary
                        font.pixelSize: 13
                        font.weight: Font.Bold
                    }

                    Text {
                        Layout.alignment: Qt.AlignHCenter
                        text: endText
                        color: Theme.textMuted
                        font.pixelSize: 11
                    }
                }

                ColumnLayout {
                    Layout.fillWidth: true
                    spacing: 4

                    RowLayout {
                        Layout.fillWidth: true
                        spacing: 8

                        Text {
                            Layout.fillWidth: true
                            text: title
                            color: Theme.textPrimary
                            font.pixelSize: root.modalStyle ? 14 : 13
                            font.weight: nowPlaying ? Font.Bold : Font.DemiBold
                            elide: Text.ElideRight
                        }

                        Rectangle {
                            visible: nowPlaying
                            Layout.preferredWidth: inOndaText.implicitWidth + 12
                            Layout.preferredHeight: 16
                            radius: 3
                            color: Theme.liveRed

                            Text {
                                id: inOndaText
                                anchors.centerIn: parent
                                text: root.modalStyle ? qsTr("IN ONDA")
                                                      : qsTr("ORA IN ONDA")
                                color: Theme.textPrimary
                                font.pixelSize: 9
                                font.weight: Font.ExtraBold
                                font.letterSpacing: 0.5
                            }
                        }
                    }

                    RowLayout {
                        Layout.fillWidth: true
                        spacing: 8
                        visible: nowPlaying && progressPercent >= 0

                        Rectangle {
                            Layout.fillWidth: true
                            Layout.preferredHeight: 4
                            radius: 2
                            color: Theme.surfaceElevated

                            Rectangle {
                                width: parent.width * progressPercent / 100
                                height: parent.height
                                radius: 2
                                color: Theme.primary
                            }
                        }

                        Text {
                            text: root.modalStyle
                                  ? qsTr("%1% completato").arg(progressPercent)
                                  : qsTr("%1%").arg(progressPercent)
                            color: Theme.textSecondary
                            font.pixelSize: 10
                            font.weight: Font.Bold
                        }
                    }

                    Text {
                        Layout.fillWidth: true
                        visible: description !== ""
                        text: description
                        color: nowPlaying ? Theme.textSecondary : Theme.textMuted
                        font.pixelSize: 12
                        wrapMode: Text.Wrap
                        maximumLineCount: nowPlaying ? 3 : 2
                        elide: Text.ElideRight
                    }
                }
            }
        }
    }

    ColumnLayout {
        anchors.centerIn: parent
        spacing: 12
        visible: Epg.loading

        Icon {
            id: loadingIcon
            Layout.alignment: Qt.AlignHCenter
            name: "reload"
            size: 24
            color: Theme.textSecondary

            RotationAnimation on rotation {
                from: 0
                to: 360
                duration: 900
                loops: Animation.Infinite
                running: Epg.loading
            }
        }

        Text {
            Layout.alignment: Qt.AlignHCenter
            text: qsTr("Caricamento guida TV in corso...")
            color: Theme.textSecondary
            font.pixelSize: 12
        }
    }

    ColumnLayout {
        anchors.centerIn: parent
        spacing: 12
        visible: !Epg.loading && programList.count === 0

        Icon {
            Layout.alignment: Qt.AlignHCenter
            name: "calendar-outline"
            size: 32
            color: Theme.textMuted
        }

        Text {
            Layout.alignment: Qt.AlignHCenter
            text: qsTr("Guida non disponibile per questo canale")
            color: Theme.textMuted
            font.pixelSize: 13
        }
    }
}
