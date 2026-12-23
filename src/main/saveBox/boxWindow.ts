// The corner box's window: over the DAW, even in full screen, and never taking its keyboard.
import { join } from "node:path";
import { BrowserWindow, screen } from "electron";
import type { BoxWindow } from "./saveBox";
import { boxBounds, BOX_WIDTH } from "./boxBounds";

export function openBoxWindow(url: string, onClosed: () => void): BoxWindow {
    const window = new BrowserWindow({
        // macOS: a panel gets the keyboard once clicked without bringing the app forward, and gives it back when it closes.
        ...(process.platform === "darwin" ? { type: "panel" } : {}),
        width: BOX_WIDTH,
        height: 1,
        useContentSize: true,
        title: "StemHub",
        show: false,
        frame: false,
        transparent: true,
        hasShadow: false,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        acceptFirstMouse: true,
        webPreferences: {
            preload: join(__dirname, "../preload/saveBox.js"),
            contextIsolation: true,
            sandbox: true,
            nodeIntegration: false,
            // It counts its time even when macOS finds it out of sight.
            backgroundThrottling: false,
        },
    });
    window.setAlwaysOnTop(true, "screen-saver");
    if (process.platform === "darwin") window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (event) => event.preventDefault());
    window.on("closed", onClosed);
    // Its page is what closes it: without one, it would stay there, unseen.
    const close = () => window.destroy();
    window.webContents.on("render-process-gone", close);
    window.webContents.on("did-fail-load", close);
    void window.loadURL(url).catch((error: unknown) => console.error("Couldn't open the corner box:", error));

    // The screen the user is on when it opens, and no other after that.
    const { id } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    return {
        send: (channel, version) => window.webContents.send(channel, version),
        resize(height) {
            const display = screen.getAllDisplays().find((other) => other.id === id) ?? screen.getPrimaryDisplay();
            window.setBounds(boxBounds(display.workArea, height));
            if (!window.isVisible()) window.showInactive();
        },
        blur: () => window.blur(),
        close,
    };
}
