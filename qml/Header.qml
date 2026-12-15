import QtQuick
import Streamix
import QtQuick.Controls
import QtQuick.Layouts

// Barra superiore Streamix, come nella web app: logo e nome, ricerca,
// azioni e la riga delle sezioni. I pulsanti PWA e versione Mobile della
// web qui non esistono (app nativa Windows).
Rectangle {
    id: root

    property string activeTab: "home"
    property string searchQuery: ""

    // Account IPTV collegato: badge "Ciao {username}" al posto di Accedi.
    property bool accountConnected: false
    property string accountUsername: ""
    property string accountType: ""

    // Conteggi catalogo nelle tab Live/Film/Serie: mostrati solo sulla
    // tab attiva, come la web app. -1 = nessun conteggio.
    property int liveCount: -1
    property int vodCount: -1
    property int seriesCount: -1
    // Badge Preferiti: sempre se > 0, come la web app (Blocco 6).
    property int favoritesCount: 0

    signal tabSelected(string tab)
    signal searchChanged(string query)
    signal refreshClicked()
    signal loginClicked()
    signal logoutClicked()

    readonly property var tabs: [
        { id: "home", label: qsTr("Home"), icon: "home-outline" },
        { id: "live", label: qsTr("Canali Live"), icon: "tv-outline" },
        { id: "vod", label: qsTr("Film VOD"), icon: "film-outline" },
        { id: "series", label: qsTr("Serie TV"), icon: "albums-outline" },
        { id: "search", label: qsTr("Cerca"), icon: "search-outline" },
        { id: "favorites", label: qsTr("Preferiti"), icon: "star-outline" },
        { id: "epg", label: qsTr("Guida TV"), icon: "calendar-outline" },
        { id: "settings", label: qsTr("Impostazioni"), icon: "settings-outline" }
    ]

    color: Theme.glass
    implicitHeight: column.implicitHeight + 20

    Rectangle {
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.bottom: parent.bottom
        height: 1
        color: Theme.border
    }

    ColumnLayout {
        id: column
        anchors.fill: parent
        anchors.leftMargin: 16
        anchors.rightMargin: 16
        anchors.topMargin: 12
        anchors.bottomMargin: 8
        spacing: 10

        Item {
            Layout.fillWidth: true
            Layout.preferredHeight: 44

            RowLayout {
                anchors.left: parent.left
                anchors.verticalCenter: parent.verticalCenter
                spacing: 10

                Image {
                    Layout.preferredWidth: 44
                    Layout.preferredHeight: 44
                    source: "../assets/logo.png"
                    fillMode: Image.PreserveAspectFit
                    smooth: true
                    mipmap: true
                }

                Text {
                    text: "Strea<font color=\"#ffffff\">mix</font>"
                    textFormat: Text.RichText
                    color: Theme.textPrimary
                    font.pixelSize: 15
                    font.weight: Font.ExtraBold
                    font.letterSpacing: 0.8
                }
            }

            Rectangle {
                anchors.horizontalCenter: parent.horizontalCenter
                anchors.verticalCenter: parent.verticalCenter
                width: Math.min(420, root.width * 0.4)
                height: 40
                radius: Theme.radiusPill
                color: Theme.card
                border.width: 1
                border.color: Theme.border

                Icon {
                    anchors.left: parent.left
                    anchors.leftMargin: 10
                    anchors.verticalCenter: parent.verticalCenter
                    name: "search"
                    size: 16
                    color: Theme.textMuted
                }

                TextField {
                    id: searchField
                    anchors.fill: parent
                    anchors.leftMargin: 30
                    anchors.rightMargin: root.searchQuery.length > 0 ? 32 : 12
                    placeholderText: qsTr("Cerca canali, film, serie tv...")
                    placeholderTextColor: Theme.textMuted
                    color: Theme.textPrimary
                    font.pixelSize: 13
                    verticalAlignment: TextInput.AlignVCenter
                    background: null
                    text: root.searchQuery
                    onTextEdited: root.searchChanged(text)
                }

                MouseArea {
                    anchors.right: parent.right
                    anchors.rightMargin: 6
                    anchors.verticalCenter: parent.verticalCenter
                    width: 24
                    height: 24
                    visible: root.searchQuery.length > 0
                    cursorShape: Qt.PointingHandCursor
                    onClicked: root.searchChanged("")

                    Icon {
                        anchors.centerIn: parent
                        name: "close-circle"
                        size: 16
                        color: Theme.textSecondary
                    }
                }
            }

            RowLayout {
                anchors.right: parent.right
                anchors.verticalCenter: parent.verticalCenter
                spacing: 8

                Rectangle {
                    Layout.preferredWidth: 36
                    Layout.preferredHeight: 36
                    radius: Theme.radiusPill
                    color: refreshHover.containsMouse ? Theme.glassButtonHover : Theme.glassButton
                    border.width: 1
                    border.color: Theme.border

                    Icon {
                        id: refreshIcon
                        anchors.centerIn: parent
                        name: "reload"
                        size: 16
                        color: Theme.textSecondary

                        RotationAnimation {
                            id: refreshSpin
                            target: refreshIcon
                            from: 0
                            to: 360
                            duration: 600
                            easing.type: Easing.OutCubic
                        }
                    }

                    MouseArea {
                        id: refreshHover
                        anchors.fill: parent
                        hoverEnabled: true
                        cursorShape: Qt.PointingHandCursor
                        onClicked: {
                            refreshSpin.restart();
                            root.refreshClicked();
                        }
                    }

                    ToolTip.visible: refreshHover.containsMouse
                    ToolTip.text: qsTr("Aggiorna contenuti")
                    ToolTip.delay: 600
                }

                // Badge account collegato: pallino verde, "Ciao {username}"
                // e disconnetti, come nella web app. Click sul badge apre
                // la modale per cambiare playlist.
                Rectangle {
                    Layout.preferredHeight: 34
                    Layout.preferredWidth: accountRow.implicitWidth + 20
                    radius: Theme.radiusPill
                    color: Theme.card
                    border.width: 1
                    border.color: Theme.border
                    visible: root.accountConnected

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: root.loginClicked()
                    }

                    RowLayout {
                        id: accountRow
                        anchors.centerIn: parent
                        spacing: 8

                        Rectangle {
                            Layout.preferredWidth: 6
                            Layout.preferredHeight: 6
                            radius: 3
                            color: Theme.accentGreen
                        }

                        Rectangle {
                            Layout.preferredWidth: m3uBadgeText.implicitWidth + 10
                            Layout.preferredHeight: m3uBadgeText.implicitHeight + 2
                            radius: 3
                            color: Theme.primaryMuted
                            visible: root.accountType === "m3u"

                            Text {
                                id: m3uBadgeText
                                anchors.centerIn: parent
                                text: "M3U"
                                color: Theme.primary
                                font.pixelSize: 9
                                font.weight: Font.Bold
                            }
                        }

                        Text {
                            Layout.maximumWidth: 160
                            text: qsTr("Ciao %1").arg(root.accountUsername !== ""
                                                      ? root.accountUsername : qsTr("Utente"))
                            color: Theme.textPrimary
                            font.pixelSize: 12
                            font.weight: Font.DemiBold
                            elide: Text.ElideRight
                        }

                        MouseArea {
                            Layout.preferredWidth: 24
                            Layout.preferredHeight: 24
                            cursorShape: Qt.PointingHandCursor
                            onClicked: root.logoutClicked()

                            Icon {
                                anchors.centerIn: parent
                                name: "log-out-outline"
                                size: 16
                                color: Theme.textMuted
                            }

                            ToolTip.visible: containsMouse
                            ToolTip.text: qsTr("Disconnetti")
                            ToolTip.delay: 600
                        }
                    }

                }

                Rectangle {
                    Layout.preferredHeight: 34
                    Layout.preferredWidth: loginRow.implicitWidth + 28
                    radius: Theme.radiusPill
                    color: loginHover.containsMouse ? Theme.primaryHover : Theme.primary
                    visible: !root.accountConnected

                    RowLayout {
                        id: loginRow
                        anchors.centerIn: parent
                        spacing: 6

                        Icon {
                            name: "log-in-outline"
                            size: 15
                            color: Theme.textOnPrimary
                        }

                        Text {
                            text: qsTr("Accedi")
                            color: Theme.textOnPrimary
                            font.pixelSize: 12
                            font.weight: Font.Bold
                        }
                    }

                    MouseArea {
                        id: loginHover
                        anchors.fill: parent
                        hoverEnabled: true
                        cursorShape: Qt.PointingHandCursor
                        onClicked: root.loginClicked()
                    }
                }
            }
        }

        RowLayout {
            Layout.fillWidth: true
            Layout.preferredHeight: 40
            spacing: 6

            Repeater {
                model: root.tabs

                Rectangle {
                    required property var modelData
                    readonly property bool active: root.activeTab === modelData.id

                    Layout.preferredHeight: 36
                    Layout.preferredWidth: tabRow.implicitWidth + 24
                    radius: Theme.radiusPill
                    color: active ? Theme.primaryMuted
                                  : (tabHover.containsMouse ? Qt.rgba(1, 1, 1, 0.06) : "transparent")

                    RowLayout {
                        id: tabRow
                        anchors.centerIn: parent
                        spacing: 6

                        Icon {
                            name: modelData.icon
                            size: 16
                            color: active ? Theme.primary : Theme.textSecondary
                        }

                        Text {
                            text: modelData.label
                            color: active ? Theme.primary : Theme.textSecondary
                            font.pixelSize: 13
                            font.weight: active ? Font.Bold : Font.Medium
                        }

                        Rectangle {
                            readonly property int count: modelData.id === "live" ? root.liveCount
                                                         : modelData.id === "vod" ? root.vodCount
                                                         : modelData.id === "series" ? root.seriesCount
                                                         : modelData.id === "favorites" ? root.favoritesCount
                                                         : -1

                            Layout.preferredWidth: tabBadgeText.implicitWidth + 12
                            Layout.preferredHeight: tabBadgeText.implicitHeight + 2
                            radius: 10
                            color: active ? Theme.primaryMuted : Theme.surface
                            visible: modelData.id === "favorites"
                                     ? count > 0
                                     : (active && count >= 0)

                            Text {
                                id: tabBadgeText
                                anchors.centerIn: parent
                                text: parent.count
                                color: active ? Theme.primary : Theme.textMuted
                                font.pixelSize: 11
                                font.weight: Font.DemiBold
                            }
                        }
                    }

                    MouseArea {
                        id: tabHover
                        anchors.fill: parent
                        hoverEnabled: true
                        cursorShape: Qt.PointingHandCursor
                        onClicked: root.tabSelected(modelData.id)
                    }
                }
            }

            Item { Layout.fillWidth: true }
        }
    }
}
