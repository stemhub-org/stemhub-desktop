// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { FRAME_CHANNELS, type AutoSaveStatus } from "../shared/bridge";
import { frameOptions, serveWindowFrame, type FrameEvent } from "./windowFrame";

const APP = "app://stemhub";

function setUp(autoSave: AutoSaveStatus | null = { pausedUntil: null }) {
    const listeners = new Map<string, (event: FrameEvent, ...args: unknown[]) => unknown>();
    const listen = (channel: string, listener: (event: FrameEvent, ...args: unknown[]) => unknown) => listeners.set(channel, listener);
    const send = vi.fn();
    const paint = vi.fn();
    const pause = vi.fn();
    const frame = serveWindowFrame({ ipc: { handle: listen, on: listen }, appOrigin: APP, send, paint, autoSave: () => autoSave, pause });
    const emit = (channel: string, url: string | null, ...args: unknown[]) => listeners.get(channel)!({ senderFrame: url === null ? null : { url } }, ...args);
    return { emit, frame, send, paint, pause };
}

describe("frameOptions", () => {
    it("keeps the system's own window buttons, over the app's title bar", () => {
        for (const platform of ["darwin", "win32"] as const) {
            expect(frameOptions(platform).titleBarStyle).toBe("hidden");
            expect(frameOptions(platform).titleBarOverlay).toBeTruthy();
        }
    });

    it("leaves the bar's bottom line visible under the buttons of Windows", () => {
        expect(frameOptions("win32").titleBarOverlay).toEqual({ color: "#0A0A0A", symbolColor: "#FFFFFF", height: 47 });
    });
});

describe("serveWindowFrame", () => {
    it("tells the app's pages what auto-save does", () => {
        const { emit, frame, send } = setUp({ pausedUntil: 12 });
        expect(emit(FRAME_CHANNELS.readAutoSave, `${APP}/local`)).toEqual({ pausedUntil: 12 });
        frame.refresh();
        expect(send).toHaveBeenCalledExactlyOnceWith(FRAME_CHANNELS.autoSaveChanged, { pausedUntil: 12 });
    });

    it("says it isn't known before the core is open", () => {
        expect(setUp(null).emit(FRAME_CHANNELS.readAutoSave, `${APP}/local`)).toBeNull();
    });

    it("paints the window in the page's theme", () => {
        const { emit, paint } = setUp();
        emit(FRAME_CHANNELS.theme, `${APP}/login`, false);
        expect(paint).toHaveBeenLastCalledWith({ color: "#FFFFFF", symbolColor: "#0A0A0A" });
        emit(FRAME_CHANNELS.theme, `${APP}/local`, true);
        expect(paint).toHaveBeenLastCalledWith({ color: "#0A0A0A", symbolColor: "#FFFFFF" });
    });

    it("pauses auto-save, and starts it again", () => {
        const { emit, pause } = setUp();
        for (const isPaused of [true, false]) emit(FRAME_CHANNELS.pause, `${APP}/local`, isPaused);
        expect(pause.mock.calls).toEqual([[true], [false]]);
        emit(FRAME_CHANNELS.pause, `${APP}/local`, "no");
        emit(FRAME_CHANNELS.pause, "https://evil.example/", true);
        expect(pause).toHaveBeenCalledTimes(2);
    });

    it("ignores any other page, and what isn't a theme", () => {
        const { emit, paint } = setUp();
        for (const url of ["https://evil.example/", null]) {
            expect(emit(FRAME_CHANNELS.readAutoSave, url)).toBeNull();
            emit(FRAME_CHANNELS.theme, url, true);
        }
        emit(FRAME_CHANNELS.theme, `${APP}/local`, "#FF0000");
        expect(paint).not.toHaveBeenCalled();
    });
});
