// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETTINGS_CHANNELS } from "../shared/settings";
import { Preferences, serveSettings } from "./settings";

const APP = "app://stemhub";
let root: string;
let file: string;
beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "stemhub-settings-"));
    file = join(root, "app", "settings.json");
});
afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
});

describe("what is kept on this computer", () => {
    it("shows the box until the user chooses, then keeps their choice", () => {
        const preferences = new Preferences(file);
        expect(preferences.afterSave).toBe("box");
        preferences.change({ afterSave: "ask" });
        expect(preferences.afterSave).toBe("ask");
        expect(new Preferences(file).afterSave).toBe("ask");
        expect(existsSync(`${file}.part`)).toBe(false);
    });

    it("goes on with the usual ones when the file can't be read, or written", () => {
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        for (const wrong of ["{", JSON.stringify({ format: 1, after_save: "shout" }), JSON.stringify({ format: 2, after_save: "ask" })]) {
            writeFileSync(join(root, "settings.json"), wrong);
            expect(new Preferences(join(root, "settings.json")).afterSave).toBe("box");
        }
        expect(logged).toHaveBeenCalledTimes(3);
        // A file where its folder should be.
        const preferences = new Preferences(join(root, "settings.json", "x.json"));
        preferences.change({ afterSave: "nothing" });
        expect(preferences.afterSave).toBe("nothing");
        expect(readFileSync(join(root, "settings.json"), "utf8")).toContain("format");
    });
});

describe("the first launch", () => {
    it("is over once the user went through it, for good", () => {
        const preferences = new Preferences(file);
        expect(preferences.isSetUp).toBe(false);
        preferences.change({ isSetUp: true });
        preferences.change({ afterSave: "ask" });
        expect(new Preferences(file)).toMatchObject({ isSetUp: true, afterSave: "ask" });
    });

    it("is still to come for a file written before it existed", () => {
        writeFileSync(join(root, "settings.json"), JSON.stringify({ format: 1, after_save: "ask" }));
        expect(new Preferences(join(root, "settings.json"))).toMatchObject({ isSetUp: false, afterSave: "ask" });
    });

    it("has one first box", () => {
        const preferences = new Preferences(file);
        expect([preferences.isFirstBox(), preferences.isFirstBox(), new Preferences(file).isFirstBox()]).toEqual([true, false, false]);
    });
});

describe("the settings opened to the pages", () => {
    let listeners: Map<string, (event: { senderFrame: { url: string } | null }, ...args: unknown[]) => unknown>;
    const send = vi.fn();
    const onSetUp = vi.fn();
    const showLog = vi.fn();
    const login = { isOn: vi.fn<() => boolean | null>(), set: vi.fn() };
    const ask = (channel: string, value?: unknown, url = `${APP}/index.html`) => listeners.get(channel)!({ senderFrame: { url } }, value);
    const serve = () => {
        listeners = new Map();
        const register = (channel: string, listener: Parameters<typeof listeners.set>[1]) => listeners.set(channel, listener);
        return serveSettings({ ipc: { handle: register, on: register }, appOrigin: APP, send, preferences: new Preferences(file), login, appVersion: "1.2.3", onSetUp, showLog });
    };
    beforeEach(() => {
        send.mockReset();
        onSetUp.mockReset();
        login.set.mockReset();
        login.isOn.mockReturnValue(false);
    });

    it("are read, changed, and told again", () => {
        const { refresh } = serve();
        expect(ask(SETTINGS_CHANNELS.read)).toEqual({ afterSave: "box", opensAtLogin: false, isSetUp: false, appVersion: "1.2.3" });
        ask(SETTINGS_CHANNELS.change, { afterSave: "nothing" });
        expect(send).toHaveBeenLastCalledWith(SETTINGS_CHANNELS.changed, { afterSave: "nothing", opensAtLogin: false, isSetUp: false, appVersion: "1.2.3" });
        login.isOn.mockReturnValue(true);
        ask(SETTINGS_CHANNELS.change, { opensAtLogin: true });
        expect(login.set).toHaveBeenCalledExactlyOnceWith(true);
        refresh();
        expect(send).toHaveBeenCalledTimes(3);
        expect(send).toHaveBeenLastCalledWith(SETTINGS_CHANNELS.changed, { afterSave: "nothing", opensAtLogin: true, isSetUp: false, appVersion: "1.2.3" });
    });

    it("tell the app core when the first launch is over", () => {
        serve();
        ask(SETTINGS_CHANNELS.change, { isSetUp: false });
        expect(onSetUp).not.toHaveBeenCalled();
        ask(SETTINGS_CHANNELS.change, { isSetUp: true });
        expect(onSetUp).toHaveBeenCalledOnce();
        expect(ask(SETTINGS_CHANNELS.read)).toMatchObject({ isSetUp: true, afterSave: "box" });
    });

    it("show the log", () => {
        serve();
        ask(SETTINGS_CHANNELS.showLog, undefined, "https://evil.test/");
        expect(showLog).not.toHaveBeenCalled();
        ask(SETTINGS_CHANNELS.showLog);
        expect(showLog).toHaveBeenCalledOnce();
    });

    it("take nothing from other pages, nor anything else", () => {
        serve();
        expect(ask(SETTINGS_CHANNELS.read, undefined, "https://evil.test/")).toBeNull();
        expect(listeners.get(SETTINGS_CHANNELS.read)!({ senderFrame: null })).toBeNull();
        ask(SETTINGS_CHANNELS.change, { afterSave: "nothing" }, "https://evil.test/");
        for (const wrong of [null, "ask", {}, { afterSave: "shout" }, { opensAtLogin: "yes" }, { afterSave: "ask", opensAtLogin: true }]) ask(SETTINGS_CHANNELS.change, wrong);
        expect(send).not.toHaveBeenCalled();
        expect(login.set).not.toHaveBeenCalled();
        expect(ask(SETTINGS_CHANNELS.read)).toMatchObject({ afterSave: "box" });
    });
});
