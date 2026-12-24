// @vitest-environment node
import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { serveUpdates, UPDATE_CHECK_MS, type Updater, type UpdatesOptions } from "./updates";
import { UPDATES_CHANNELS } from "../shared/updates";

const APP = "app://stemhub";
class FakeUpdater extends EventEmitter {
    autoDownload = true;
    autoInstallOnAppQuit = false;
    checkForUpdates = vi.fn(async (): ReturnType<Updater["checkForUpdates"]> => ({ isUpdateAvailable: false }));
    quitAndInstall = vi.fn();
}

let updater: FakeUpdater;
let listeners: Map<string, (event: { senderFrame: { url: string } | null }) => unknown>;
const send = vi.fn();
const onChange = vi.fn();
const close = vi.fn(async () => undefined);
const relaunch = vi.fn();
const openDownload = vi.fn();
const ask = (channel: string, url = `${APP}/index.html`) => listeners.get(channel)!({ senderFrame: { url } });
const serve = (more: Partial<UpdatesOptions> = {}) => {
    const register = (channel: string, listener: Parameters<typeof listeners.set>[1]) => listeners.set(channel, listener);
    return serveUpdates({ ipc: { handle: register, on: register }, appOrigin: APP, send, updater: updater as unknown as Updater, system: null, installsItself: true, onChange, close, relaunch, openDownload, ...more });
};

beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockReturnValue();
    updater = new FakeUpdater();
    listeners = new Map();
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    for (const mock of [send, onChange, close, relaunch, openDownload]) mock.mockClear();
});

describe("the updates of the app", () => {
    it("are looked for at the start, then regularly", async () => {
        serve();
        expect(updater.checkForUpdates).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(UPDATE_CHECK_MS);
        expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
        expect(ask(UPDATES_CHANNELS.read)).toBeNull();
    });

    it("are told once downloaded, and install when the app quits, or at once after the saves", async () => {
        const updates = serve();
        expect(updater).toMatchObject({ autoDownload: true, autoInstallOnAppQuit: true });
        updater.emit("update-available", { version: "2.0.0" });
        expect(updates.get()).toBeNull();
        ask(UPDATES_CHANNELS.install);
        expect(close).not.toHaveBeenCalled();
        updater.emit("update-downloaded", { version: "2.0.0" });
        expect(send).toHaveBeenCalledExactlyOnceWith(UPDATES_CHANNELS.changed, { version: "2.0.0", isReady: true });
        expect(onChange).toHaveBeenCalledOnce();
        let closed = () => undefined as void;
        close.mockReturnValueOnce(new Promise((resolve) => (closed = () => resolve(undefined))));
        ask(UPDATES_CHANNELS.install);
        ask(UPDATES_CHANNELS.install);
        await vi.advanceTimersByTimeAsync(0);
        expect(updater.quitAndInstall).not.toHaveBeenCalled();
        closed();
        await vi.advanceTimersByTimeAsync(0);
        expect(updater.quitAndInstall).toHaveBeenCalledExactlyOnceWith(true, true);
        expect(close).toHaveBeenCalledOnce();
    });

    it("leave the one that is ready alone: looking for another would delete it", async () => {
        serve();
        updater.emit("update-downloaded", { version: "2.0.0" });
        await vi.advanceTimersByTimeAsync(3 * UPDATE_CHECK_MS);
        expect(updater.checkForUpdates).toHaveBeenCalledOnce();
    });

    it("are ready on macOS only once the system took them", () => {
        const system = new EventEmitter();
        const updates = serve({ system });
        updater.emit("update-downloaded", { version: "2.0.0" });
        updater.emit("error", new Error("wrong signature"));
        expect(updates.get()).toBeNull();
        updates.install();
        expect(close).not.toHaveBeenCalled();
        system.emit("update-downloaded");
        expect(updates.get()).toEqual({ version: "2.0.0", isReady: true });
    });

    it("open the app again if one can't be installed: its saves are closed", async () => {
        const updates = serve();
        updater.emit("error", new Error("offline"));
        updater.emit("update-downloaded", { version: "2.0.0" });
        updates.install();
        // Of an earlier check: it changes nothing.
        updater.emit("error", new Error("late"));
        await vi.advanceTimersByTimeAsync(0);
        expect(relaunch).not.toHaveBeenCalled();
        updater.emit("error", new Error("no installer"));
        expect(relaunch).toHaveBeenCalledOnce();
    });

    it("are only offered where the app can't install them", async () => {
        serve({ installsItself: false });
        expect(updater).toMatchObject({ autoDownload: false, autoInstallOnAppQuit: false });
        updater.emit("update-available", { version: "2.0.0" });
        expect(ask(UPDATES_CHANNELS.read)).toEqual({ version: "2.0.0", isReady: false });
        ask(UPDATES_CHANNELS.install);
        expect(openDownload).toHaveBeenCalledOnce();
        expect(updater.quitAndInstall).not.toHaveBeenCalled();
    });

    it("say what was found when the user asks", async () => {
        serve();
        expect(await ask(UPDATES_CHANNELS.check)).toBe("StemHub est à jour.");
        const failed = Promise.reject(new Error("cut"));
        updater.checkForUpdates.mockResolvedValueOnce({ isUpdateAvailable: true, updateInfo: { version: "2.0.0" }, downloadPromise: failed });
        expect(await ask(UPDATES_CHANNELS.check)).toBe("StemHub 2.0.0 se télécharge. Il s’affichera ici une fois prêt.");
        updater.checkForUpdates.mockRejectedValueOnce(new Error("offline"));
        expect(await ask(UPDATES_CHANNELS.check)).toMatch(/Impossible de chercher/);
        // Not an installed app.
        updater.checkForUpdates.mockResolvedValueOnce(null);
        expect(await ask(UPDATES_CHANNELS.check)).toMatch(/app installée/);
        updater.emit("update-downloaded", { version: "2.0.0" });
        expect(await ask(UPDATES_CHANNELS.check)).toBeNull();
    });

    it("aren't for other pages", async () => {
        serve();
        updater.emit("update-downloaded", { version: "2.0.0" });
        const evil = "https://evil.test/";
        expect(ask(UPDATES_CHANNELS.read, evil)).toBeNull();
        expect(await ask(UPDATES_CHANNELS.check, evil)).toBeNull();
        ask(UPDATES_CHANNELS.install, evil);
        expect(updater.checkForUpdates).toHaveBeenCalledOnce();
        expect(close).not.toHaveBeenCalled();
    });
});
