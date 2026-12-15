import QtQuick
import Streamix
import QtQuick.Controls
import QtQuick.Layouts

// Tab Impostazioni (Blocco 8a), come SettingsScreen della web desktop
// adattata alla nativa solo-ospite: Account e playlist + Gestione
// contenuti, testi web. Niente sezione Account Streamix/sync (decisione
// "solo ospite, tutto locale"), niente scelta interfaccia
// Automatica/Desktop/Mobile (la nativa è solo desktop), niente
// Installa PWA/proxy/banner backend.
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

                // --- Account e playlist ---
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
                                    radius: 10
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

                                    // Dati reali provider (scadenza,
                                    // connessioni, prova), solo se noti.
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
                                    radius: 4
                                    color: Session.connected ? Theme.accentGreen
                                                             : Theme.textMuted
                                }
                            }
                        }

                        // Cambia/Aggiungi: apre la modale playlist
                        // (con le Playlist Salvate da aprire/eliminare).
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

                        // Disconnetti: come la web, elimina account
                        // attivo e i suoi dati locali (nessuna conferma
                        // in più rispetto alla web).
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

                // --- Gestione contenuti ---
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
