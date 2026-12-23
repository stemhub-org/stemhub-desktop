// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { FRAME_CHANNELS, OPEN_PAGE_CHANNEL, SESSION_CHANNELS, type StemhubBridge } from "../shared/bridge";

const electron = vi.hoisted(() => ({
    contextBridge: { exposeInMainWorld: vi.fn() },
    ipcRenderer: { sendSync: vi.fn(), send: vi.fn(), on: vi.fn(), off: vi.fn(), invoke: vi.fn() },
}));
vi.mock("electron", () => electron);

let session: StemhubBridge["session"];
let onOpenPage: StemhubBridge["onOpenPage"];
let frame: StemhubBridge["frame"];
beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
    electron.ipcRenderer.sendSync.mockReturnValue("tok");
    await import("./index");
    const [name, bridge] = electron.contextBridge.exposeInMainWorld.mock.calls[0] as [string, StemhubBridge];
    expect(name).toBe("stemhub");
    ({ session, onOpenPage, frame } = bridge);
});

it("knows the session before the page runs", () => {
    expect(electron.ipcRenderer.sendSync).toHaveBeenCalledExactlyOnceWith(SESSION_CHANNELS.read);
    expect(session.token()).toBe("tok");
});

it("tells the app core about a sign-in or a sign-out, and uses it at once", () => {
    session.save("new", true);
    expect(session.token()).toBe("new");
    expect(electron.ipcRenderer.send).toHaveBeenLastCalledWith(SESSION_CHANNELS.save, "new", true);
    session.clear();
    expect(session.token()).toBeNull();
    expect(electron.ipcRenderer.send).toHaveBeenLastCalledWith(SESSION_CHANNELS.clear);
});

it("follows the changes made elsewhere in the app", () => {
    const [channel, listener] = electron.ipcRenderer.on.mock.calls[0] as [string, (event: unknown, token: string | null) => void];
    expect(channel).toBe(SESSION_CHANNELS.changed);
    listener({}, null);
    expect(session.token()).toBeNull();
});

it("tells the page where the menu leads", () => {
    const listener = vi.fn();
    onOpenPage(listener);
    const [channel, forward] = electron.ipcRenderer.on.mock.calls.at(-1) as [string, (event: unknown, path: string) => void];
    expect(channel).toBe(OPEN_PAGE_CHANNEL);
    forward({}, "/dashboard/settings");
    expect(listener).toHaveBeenCalledExactlyOnceWith("/dashboard/settings");
});

it("tells the window frame what auto-save does, until it stops listening", async () => {
    electron.ipcRenderer.invoke.mockResolvedValue({ pausedUntil: 12 });
    expect(await frame.autoSave()).toEqual({ pausedUntil: 12 });
    expect(electron.ipcRenderer.invoke).toHaveBeenCalledExactlyOnceWith(FRAME_CHANNELS.readAutoSave);
    const listener = vi.fn();
    const stop = frame.onAutoSave(listener);
    const [channel, forward] = electron.ipcRenderer.on.mock.calls.at(-1) as [string, (event: unknown, status: unknown) => void];
    expect(channel).toBe(FRAME_CHANNELS.autoSaveChanged);
    forward({}, { pausedUntil: null });
    expect(listener).toHaveBeenCalledExactlyOnceWith({ pausedUntil: null });
    stop();
    expect(electron.ipcRenderer.off).toHaveBeenCalledExactlyOnceWith(FRAME_CHANNELS.autoSaveChanged, forward);
});

it("tells the window the page's theme", () => {
    frame.showTheme(true);
    expect(electron.ipcRenderer.send).toHaveBeenLastCalledWith(FRAME_CHANNELS.theme, true);
});
