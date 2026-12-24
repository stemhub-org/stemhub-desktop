import { join } from "node:path";
import { Menu, Tray } from "electron";

interface IconOptions {
    /** The folder of the app's pictures. */
    folder: string;
    onClick: () => void;
    openApp: () => void;
    quit: () => void;
}

/** A click opens the menu; a right click, the system's own, which works even if the rest doesn't. */
export function createIcon({ folder, onClick, openApp, quit }: IconOptions): Tray {
    // macOS colours a "Template" picture for its menu bar. The taskbar of Windows doesn't: the app's own icon goes on any.
    const icon = new Tray(join(folder, process.platform === "darwin" ? "menuBarTemplate.png" : "notificationArea.png"));
    const choices = Menu.buildFromTemplate([{ label: "Ouvrir StemHub", click: openApp }, { type: "separator" }, { label: "Quitter StemHub", click: quit }]);
    icon.setToolTip("StemHub");
    icon.on("click", onClick);
    icon.on("right-click", () => icon.popUpContextMenu(choices));
    return icon;
}
