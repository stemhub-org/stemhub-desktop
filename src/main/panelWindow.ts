// A small window over everything, even a DAW in full screen: the corner box and the menu.
import { BrowserWindow, screen, type Point, type Rectangle } from "electron";

export interface PanelOptions {
    url: string;
    preload: string;
    width: number;
    /** Where it goes in the screen's free area, once its page tells its height. */
    place: (workArea: Rectangle, height: number) => Rectangle;
    /** It opens on this point's screen, and no other after that. */
    near: Point;
    /** Whether the system draws a shadow around it. */
    hasShadow: boolean;
    /** Whether it closes once the user goes elsewhere. */
    isMenu: boolean;
    onClosed: () => void;
}

export interface PanelWindow {
    /** To its page. */
    send(channel: string, message: unknown): void;
    /** Shows it from the first time, without taking the keyboard. */
    resize(height: number): void;
    /** Takes the keyboard, as soon as it shows. */
    focus(): void;
    /** Gives the keyboard back to the app in front. */
    blur(): void;
    close(): void;
}

export function openPanelWindow({ url, preload, width, place, near, hasShadow, isMenu, onClosed }: PanelOptions): PanelWindow {
    const window = new BrowserWindow({
        // macOS: a panel gets the keyboard once clicked without bringing the app forward, and gives it back when it closes.
        ...(process.platform === "darwin" ? { type: "panel" } : {}),
        width,
        height: 1,
        useContentSize: true,
        title: "StemHub",
        show: false,
        frame: false,
        transparent: true,
        hasShadow,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        acceptFirstMouse: true,
        webPreferences: {
            preload,
            contextIsolation: true,
            sandbox: true,
            nodeIntegration: false,
            // The box counts its time even when macOS finds it out of sight.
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
    if (isMenu) window.on("blur", close);
    void window.loadURL(url).catch((error: unknown) => console.error("Couldn't open a panel:", error));

    const { id } = screen.getDisplayNearestPoint(near);
    let isAwaited = false;
    return {
        send: (channel, message) => window.webContents.send(channel, message),
        resize(height) {
            const display = screen.getAllDisplays().find((other) => other.id === id) ?? screen.getPrimaryDisplay();
            window.setBounds(place(display.workArea, height));
            if (window.isVisible()) return;
            window.showInactive();
            if (isAwaited) window.focus();
        },
        focus() {
            isAwaited = true;
            if (window.isVisible()) window.focus();
        },
        blur: () => window.blur(),
        close,
    };
}
