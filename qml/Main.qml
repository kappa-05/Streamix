import QtQuick
import Streamix
import QtQuick.Controls
import QtQuick.Layouts

ApplicationWindow {
    id: window

    width: 1280
    height: 720
    minimumWidth: 960
    minimumHeight: 540
    visible: true
    title: qsTr("Streamix")
    color: Theme.background

    property string activeTab: "home"
    property string searchQuery: ""

    readonly property bool textFieldFocused: activeFocusItem !== null
        && activeFocusItem instanceof TextField

    property bool loginOpen: !Session.connected

    Connections {
        target: Session
        function onLoginSucceeded() { window.loginOpen = false; }
    }

    readonly property bool catalogTab: activeTab === "live" || activeTab === "vod"
                                       || activeTab === "series"

    property string toastText: ""

    Timer {
        id: toastTimer
        interval: 2600
        onTriggered: window.toastText = ""
    }

    function showToast(text) {
        window.toastText = text;
        toastTimer.restart();
    }

    ColumnLayout {
        anchors.fill: parent
        spacing: 0
        visible: !Detail.open && (!Player.open || Player.miniPlayer)

        Header {
            Layout.fillWidth: true
            activeTab: window.activeTab
            searchQuery: window.searchQuery
            accountConnected: Session.connected
            accountUsername: Session.username
            accountType: Session.accountType
            liveCount: Session.connected ? Catalog.liveCount : -1
            vodCount: Session.connected ? Catalog.vodCount : -1
            seriesCount: Session.connected ? Catalog.seriesCount : -1
            favoritesCount: Session.connected ? Library.favoritesCount : 0
            onTabSelected: function(tab) {
                window.activeTab = tab;
                window.searchQuery = "";
                Search.setQuery("");
                Epg.setGuideActive(tab === "epg");
            }
            onSearchChanged: function(query) {
                window.searchQuery = query;
                Search.setQuery(query);
                if (query.length > 0)
                    window.activeTab = "search";
            }
            onRefreshClicked: Catalog.refresh()
            onLoginClicked: window.loginOpen = true
            onLogoutClicked: {
                Session.logout();
                window.loginOpen = true;
            }
        }

        Item {
            Layout.fillWidth: true
            Layout.fillHeight: true

            CatalogView {
                anchors.fill: parent
                visible: window.catalogTab
                catalogType: window.catalogTab ? window.activeTab : "live"
                onItemClicked: function(type, index) {
                    Catalog.requestPlay(type, index);
                }
                onEpgClicked: function(index) {
                    Catalog.requestEpg(index);
                }
                onFavoriteClicked: function(type, index) {
                    Catalog.requestToggleFavorite(type, index);
                }
            }

            HomeView {
                anchors.fill: parent
                visible: window.activeTab === "home"
                onNavigate: function(tab) {
                    window.activeTab = tab;
                    window.searchQuery = "";
                    Search.setQuery("");
                    Epg.setGuideActive(tab === "epg");
                }
            }

            FavoritesView {
                anchors.fill: parent
                visible: window.activeTab === "favorites"
            }

            EpgGuideView {
                anchors.fill: parent
                visible: window.activeTab === "epg"
            }

            SearchView {
                anchors.fill: parent
                visible: window.activeTab === "search"
                query: window.searchQuery
                onQueryEdited: function(query) {
                    window.searchQuery = query;
                    Search.setQuery(query);
                }
            }

            SettingsView {
                anchors.fill: parent
                visible: window.activeTab === "settings"
                onOpenLogin: window.loginOpen = true
                onLogout: {
                    Session.logout();
                    window.loginOpen = true;
                }
            }
        }
    }

    Rectangle {
        anchors.bottom: parent.bottom
        anchors.bottomMargin: 24
        anchors.horizontalCenter: parent.horizontalCenter
        width: toastLabel.implicitWidth + 32
        height: 40
        radius: Theme.radiusMd
        color: Theme.glass
        border.width: 1
        border.color: Theme.border
        visible: window.toastText !== ""
        z: 20

        Text {
            id: toastLabel
            anchors.centerIn: parent
            text: window.toastText
            color: Theme.textPrimary
            font.pixelSize: 13
            font.weight: Font.DemiBold
        }
    }

    Rectangle {
        id: updateBanner
        anchors.bottom: parent.bottom
        anchors.bottomMargin: 24
        anchors.horizontalCenter: parent.horizontalCenter
        width: Math.min(560, parent.width - 32)
        height: updateColumn.implicitHeight + 28
        radius: Theme.radiusLg
        color: Theme.card
        border.width: 1
        border.color: Theme.borderHighlight
        visible: Updates.bannerVisible && !Player.open
        z: 19

        ColumnLayout {
            id: updateColumn
            anchors.fill: parent
            anchors.margins: 14
            spacing: 8

            RowLayout {
                Layout.fillWidth: true
                spacing: 10

                Icon {
                    name: "refresh-circle-outline"
                    size: 22
                    color: Theme.primary
                }

                Text {
                    Layout.fillWidth: true
                    text: Updates.downloading
                          ? qsTr("Download di Streamix %1… %2%")
                                .arg(Updates.latestVersion)
                                .arg(Updates.downloadPercent)
                          : qsTr("È disponibile Streamix %1")
                                .arg(Updates.latestVersion)
                    color: Theme.textPrimary
                    font.pixelSize: 14
                    font.weight: Font.Bold
                    elide: Text.ElideRight
                }
            }

            Text {
                Layout.fillWidth: true
                text: Updates.errorText !== "" ? Updates.errorText
                      : qsTr("L'aggiornamento conserva playlist, preferiti e cronologia.")
                color: Updates.errorText !== "" ? Theme.accentRed
                                                 : Theme.textSecondary
                font.pixelSize: 12
                wrapMode: Text.Wrap
            }

            Rectangle {
                Layout.fillWidth: true
                Layout.preferredHeight: 4
                radius: 2
                color: Theme.surfaceElevated
                visible: Updates.downloading

                Rectangle {
                    width: parent.width * Updates.downloadPercent / 100
                    height: parent.height
                    radius: 2
                    color: Theme.primary
                }
            }

            RowLayout {
                Layout.alignment: Qt.AlignRight
                spacing: 8
                visible: !Updates.downloading

                Rectangle {
                    Layout.preferredWidth: laterLabel.implicitWidth + 24
                    Layout.preferredHeight: 34
                    radius: Theme.radiusMd
                    color: laterHover.containsMouse ? Theme.glassButtonHover
                                                    : Theme.glassButton

                    Text {
                        id: laterLabel
                        anchors.centerIn: parent
                        text: qsTr("Più tardi")
                        color: Theme.textPrimary
                        font.pixelSize: 12
                        font.weight: Font.DemiBold
                    }

                    MouseArea {
                        id: laterHover
                        anchors.fill: parent
                        hoverEnabled: true
                        cursorShape: Qt.PointingHandCursor
                        onClicked: Updates.dismissBanner()
                    }
                }

                Rectangle {
                    Layout.preferredWidth: updateLabel.implicitWidth + 24
                    Layout.preferredHeight: 34
                    radius: Theme.radiusMd
                    color: Theme.primary

                    Text {
                        id: updateLabel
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

    DetailView {
        anchors.fill: parent
        z: 12
    }

    PlayerView {
        id: playerView

        anchors.right: parent.right
        anchors.bottom: parent.bottom
        anchors.rightMargin: Player.miniPlayer ? 16 : 0
        anchors.bottomMargin: Player.miniPlayer ? 16 : 0
        width: Player.miniPlayer ? Math.min(420, parent.width - 32) : parent.width
        height: Player.miniPlayer ? width * 9 / 16 : parent.height
        z: 15
        windowRef: window

        Behavior on width { NumberAnimation { duration: 200 } }
        Behavior on height { NumberAnimation { duration: 200 } }
    }

    Shortcut {
        sequence: "P"
        enabled: Player.open && !window.loginOpen && !window.textFieldFocused
        onActivated: playerView.toggleMini()
    }

    Shortcut {
        sequence: "Escape"
        enabled: Player.open && !window.loginOpen && !window.textFieldFocused
        onActivated: playerView.handleEscape()
    }

    EpgModal {
        anchors.fill: parent
        z: 18
    }

    Connections {
        target: Player
        function onStateChanged() {
            if (!Player.open && Detail.open)
                Detail.refreshResume();
        }
    }

    Connections {
        target: Library
        function onNoticeRequested(message) {
            window.showToast(message);
        }
    }

    LoginModal {
        anchors.fill: parent
        z: 10
        visible: window.loginOpen
        canClose: Session.connected
        onClosed: window.loginOpen = false
    }
}
