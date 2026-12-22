import QtQuick
import Streamix

GridView {
    id: root

    property int columns: 5
    property real cellTargetWidth: 0
    property bool live: false

    interactive: false
    clip: true
    model: 18
    cellWidth: cellTargetWidth > 0 ? cellTargetWidth
                                    : width / Math.max(1, columns)
    cellHeight: live ? 100 : Math.floor((cellWidth - 12) * 1.5) + 92

    delegate: Item {
        required property int index
        width: root.cellWidth
        height: root.cellHeight

        Rectangle {
            anchors.fill: parent
            anchors.leftMargin: 6
            anchors.rightMargin: 6
            anchors.bottomMargin: root.live ? 8 : 14
            radius: Theme.radiusMd
            color: Theme.card
            border.width: 1
            border.color: Theme.borderCard
            SequentialAnimation on opacity {
                loops: Animation.Infinite
                NumberAnimation { from: 0.35; to: 0.75; duration: 700 }
                NumberAnimation { from: 0.75; to: 0.35; duration: 700 }
            }

            Rectangle {
                anchors.left: parent.left
                anchors.right: parent.right
                anchors.top: parent.top
                anchors.margins: 1
                height: root.live ? 44 : (parent.width - 2) * 1.5
                color: Theme.surfaceElevated
            }

            Rectangle {
                anchors.left: parent.left
                anchors.leftMargin: 10
                anchors.bottom: parent.bottom
                anchors.bottomMargin: root.live ? 14 : 42
                width: parent.width * 0.65
                height: 12
                radius: Theme.radiusSm
                color: Theme.surfaceElevated
            }

            Rectangle {
                anchors.left: parent.left
                anchors.leftMargin: 10
                anchors.bottom: parent.bottom
                anchors.bottomMargin: root.live ? 14 : 22
                width: parent.width * 0.4
                height: 10
                radius: Theme.radiusSm
                color: Theme.surfaceElevated
                visible: !root.live
            }
        }
    }
}
