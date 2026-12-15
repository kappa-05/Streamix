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

    // Le scorciatoie del player non agiscono mentre si scrive in un
    // campo di testo (ricerca header/cataloghi sotto il mini-player).
    readonly property bool textFieldFocused: activeFocusItem !== null
        && activeFocusItem instanceof TextField

    // Modale di login: aperta all'avvio se nessun account è collegato
    // (e non chiudibile finché non ci si collega), riapribile da Accedi
    // o dal badge account per cambiare playlist.
    property bool loginOpen: !Session.connected

    Connections {
        target: Session
        function onLoginSucceeded() { window.loginOpen = false; }
    }

    // Tutte le sezioni sono vere (Blocco 8a: Cerca e Impostazioni).

    readonly property bool catalogTab: activeTab === "live" || activeTab === "vod"
                                       || activeTab === "series"

    // Messaggio temporaneo in basso (onesto, niente azioni finte).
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
        // Col player a tutto schermo o col dettaglio aperti si vede
        // solo quello (requisito di Giuseppe): barra superiore e
        // cataloghi spariscono. In mini-player (Blocco 8b) i
        // cataloghi sotto restano visibili e usabili.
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
        radius: Theme.radiusPill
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

    DetailView {
        anchors.fill: parent
        z: 12
    }

    PlayerView {
        id: playerView

        // A tutto schermo nella stessa finestra; in mini-player
        // ristretto in basso a destra sopra i cataloghi (8b). Lo
        // stesso video libmpv continua senza ricaricare lo stream.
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

    // P (mini-player) ed Esc funzionano anche quando il mini-player
    // non ha il focus tastiera, ma mai scrivendo in un campo.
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

    // Modale EPG canale: sopra cataloghi e player (Blocco 5).
    EpgModal {
        anchors.fill: parent
        z: 18
    }

    // Al ritorno dal player film il dettaglio rilegge la posizione
    // salvata (Riprendi % aggiornato o sparito se finito).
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
