import QtQuick
import Streamix
import QtQuick.Controls
import QtQuick.Layouts

Item {
    id: root

    signal openLogin()
    signal logout()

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
