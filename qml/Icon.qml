import QtQuick

// Icona Ionicons (le stesse della web app), disegnata col font
// assets/fonts/Ionicons.ttf. Uso: Icon { name: "home-outline"; size: 16 }
Text {
    id: root

    property string name: ""
    property int size: 16

    // Codici dei glifi Ionicons usati in Streamix (si allarga man mano).
    readonly property var glyphs: ({
        "home-outline": "\uf383",
        "tv-outline": "\uf605",
        "film-outline": "\uf2ff",
        "albums-outline": "\uf110",
        "search-outline": "\uf563",
        "star-outline": "\uf599",
        "calendar-outline": "\uf1d6",
        "settings-outline": "\uf56c",
        "search": "\uf55f",
        "reload": "\uf51a",
        "log-in-outline": "\uf3ce",
        "log-out-outline": "\uf3d1",
        "close-circle": "\uf24b",
        "play": "\uf4c6",
        "pause": "\uf493",
        "star": "\uf595",
        "heart-outline": "\uf377",
        "chevron-back": "\uf229",
        "chevron-forward": "\uf23b",
        "volume-high-outline": "\uf614",
        "expand-outline": "\uf2e1",
        "contract-outline": "\uf28a",
        "ellipsis-horizontal": "\uf2ce",
        "information-circle-outline": "\uf399",
        "warning-outline": "\uf629",
        "checkmark": "\uf21d",
        "close": "\uf24a",
        "add": "\uf103",
        "trash-outline": "\uf5f6",
        "eye-outline": "\uf2ea",
        "eye-off-outline": "\uf2e8",
        "time-outline": "\uf5de",
        "person-outline": "\uf4ac",
        "key-outline": "\uf3a4",
        "server-outline": "\uf569",
        "list-outline": "\uf3bf",
        "grid-outline": "\uf356",
        "musical-notes-outline": "\uf46a",
        "text-outline": "\uf5cc",
        "speedometer-outline": "\uf590",
        "resize-outline": "\uf533",
        "help-circle-outline": "\uf37e",
        "pulse-outline": "\uf4f7",
        "link-outline": "\uf3b9",
        "alert-circle-outline": "\uf114",
        "layers-outline": "\uf3b0",
        "folder-outline": "\uf329",
        "volume-mute": "\uf61c",
        "volume-low": "\uf616",
        "volume-high": "\uf613",
        "expand": "\uf2e0",
        "contract": "\uf289",
        "refresh": "\uf514",
        "play-forward": "\uf4d0",
        "arrow-back": "\uf127",
        "play-circle-outline": "\uf4ce",
        "chatbubble-ellipses-outline": "\uf213",
        "options-outline": "\uf48b",
        "volume-medium-outline": "\uf61a",
        "chatbox-outline": "\uf20f",
        "radio-button-on": "\uf503",
        "radio-button-off": "\uf500",
        "checkmark-circle": "\uf21e",
        "play-forward-outline": "\uf4d4",
        "arrow-undo": "\uf13f",
        "arrow-redo": "\uf139",
        "scan-outline": "\uf55a",
        "crop": "\uf295",
        "resize": "\uf532",
        "sparkles": "\uf58c",
        "cloud-offline-outline": "\uf25b",
        "library-outline": "\uf3b6",
        "time": "\uf5dd",
        "person": "\uf4a5",
        "person-circle-outline": "\uf4aa",
        "swap-horizontal-outline": "\uf5b1",
        "refresh-circle-outline": "\uf516",
        "refresh-outline": "\uf518",
        "keypad-outline": "\uf3a7",
        "copy-outline": "\uf290"
    })

    FontLoader {
        id: ionicons
        source: "../assets/fonts/Ionicons.ttf"
    }

    text: glyphs[name] !== undefined ? glyphs[name] : ""
    font.family: ionicons.name
    font.pixelSize: size
    horizontalAlignment: Text.AlignHCenter
    verticalAlignment: Text.AlignVCenter
    width: size
    height: size
}
