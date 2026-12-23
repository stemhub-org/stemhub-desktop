// The app's window has its own title bar (src/renderer/frame): the system only draws the window's
// buttons over it, on the left on macOS and on the right on Windows.
import type { BrowserWindowConstructorOptions } from "electron";
import { FRAME_CHANNELS, type AutoSaveStatus } from "../shared/bridge";
import { isAppUrl } from "./routes";

const TITLE_BAR_HEIGHT = 48;
/** On macOS: in the middle of the bar's height, as far from the edge as its other end. */
const MAC_BUTTONS = { x: 16, y: 16 };
/** The website's background and text (stemhub/frontend/app/globals.css). */
const DARK = { color: "#0A0A0A", symbolColor: "#FFFFFF" };
const LIGHT = { color: "#FFFFFF", symbolColor: "#0A0A0A" };

/** A pixel shorter: on Windows, the buttons have a background, which would hide the line under the bar. */
export const BUTTONS_HEIGHT = TITLE_BAR_HEIGHT - 1;

/** The overlay also tells the page where the buttons are (env(titlebar-area-…) in its styles). */
export function frameOptions(platform: NodeJS.Platform): Pick<BrowserWindowConstructorOptions, "titleBarStyle" | "titleBarOverlay" | "trafficLightPosition" | "backgroundColor"> {
    return {
        titleBarStyle: "hidden",
        trafficLightPosition: MAC_BUTTONS,
        titleBarOverlay: platform === "darwin" ? { height: BUTTONS_HEIGHT } : { ...DARK, height: BUTTONS_HEIGHT },
        backgroundColor: DARK.color,
    };
}

export interface FrameEvent {
    senderFrame: { url: string } | null;
}

interface Options {
    ipc: {
        handle(channel: string, listener: (event: FrameEvent, ...args: unknown[]) => unknown): unknown;
        on(channel: string, listener: (event: FrameEvent, ...args: unknown[]) => void): unknown;
    };
    appOrigin: string;
    /** Sends to the app's window. */
    send(channel: string, ...args: unknown[]): void;
    /** Gives the window and its buttons these colours. */
    paint(colors: { color: string; symbolColor: string }): void;
    /** null while it isn't known. */
    autoSave(): AutoSaveStatus | null;
    /** For an hour, or ends the pause. */
    pause(isPaused: boolean): void;
}

export interface WindowFrame {
    /** What auto-save does may have changed. */
    refresh(): void;
}

export function serveWindowFrame({ ipc, appOrigin, send, paint, autoSave, pause }: Options): WindowFrame {
    const fromApp = ({ senderFrame }: FrameEvent) => senderFrame !== null && isAppUrl(senderFrame.url, appOrigin);

    ipc.handle(FRAME_CHANNELS.readAutoSave, (event) => (fromApp(event) ? autoSave() : null));
    ipc.on(FRAME_CHANNELS.theme, (event, isDark) => {
        if (fromApp(event) && typeof isDark === "boolean") paint(isDark ? DARK : LIGHT);
    });
    ipc.on(FRAME_CHANNELS.pause, (event, isPaused) => {
        if (fromApp(event) && typeof isPaused === "boolean") pause(isPaused);
    });
    return { refresh: () => send(FRAME_CHANNELS.autoSaveChanged, autoSave()) };
}
