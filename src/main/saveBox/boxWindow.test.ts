// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openBoxWindow } from "./boxWindow";

const electron = vi.hoisted(() => {
    const screens = [
        { id: 1, workArea: { x: 0, y: 25, width: 1440, height: 800 } },
        // Another screen, on the left and higher.
        { id: 2, workArea: { x: -1920, y: -200, width: 1920, height: 1040 } },
    ];
    const windows: any[] = [];
    class BrowserWindow {
        on = vi.fn();
        destroy = vi.fn();
        blur = vi.fn();
        setAlwaysOnTop = vi.fn();
        setVisibleOnAllWorkspaces = vi.fn();
        setBounds = vi.fn();
        showInactive = vi.fn(() => this.isVisible.mockReturnValue(true));
        isVisible = vi.fn(() => false);
        loadURL = vi.fn(async () => undefined);
        webContents = { on: vi.fn(), send: vi.fn(), setWindowOpenHandler: vi.fn() };
        constructor(readonly options: Record<string, unknown>) {
            windows.push(this);
        }
    }
    const screen = { getCursorScreenPoint: vi.fn(), getDisplayNearestPoint: vi.fn(() => screens[1]), getAllDisplays: vi.fn(() => screens), getPrimaryDisplay: () => screens[0] };
    return { BrowserWindow, screen, windows, screens };
});
vi.mock("electron", () => electron);

const { platform } = process;
const on = (value: string) => Object.defineProperty(process, "platform", { value });
beforeEach(() => {
    electron.windows.length = 0;
});
afterEach(() => on(platform));

it("shows once it knows its height, in the corner of the screen in use, without taking the keyboard", () => {
    const box = openBoxWindow("app://stemhub/save-box.html", vi.fn());
    const [window] = electron.windows;
    expect(window.options).toMatchObject({ show: false, skipTaskbar: true });
    expect(window.showInactive).not.toHaveBeenCalled();
    box.resize(126);
    expect(window.setBounds).toHaveBeenLastCalledWith({ x: -384, y: 695, width: 365, height: 126 });
    box.resize(100);
    expect(window.showInactive).toHaveBeenCalledOnce();
    // That screen was unplugged.
    electron.screen.getAllDisplays.mockReturnValueOnce([electron.screens[0]!]);
    box.resize(100);
    expect(window.setBounds).toHaveBeenLastCalledWith({ x: 1056, y: 706, width: 365, height: 100 });
});

it("goes over a DAW in full screen, as each system allows", () => {
    on("darwin");
    openBoxWindow("app://stemhub/save-box.html", vi.fn());
    on("win32");
    openBoxWindow("app://stemhub/save-box.html", vi.fn());
    const [mac, windows] = electron.windows;
    expect(mac.options.type).toBe("panel");
    expect(mac.setVisibleOnAllWorkspaces).toHaveBeenCalledOnce();
    expect(windows.options).not.toHaveProperty("type");
    expect(windows.setVisibleOnAllWorkspaces).not.toHaveBeenCalled();
    for (const window of [mac, windows]) expect(window.setAlwaysOnTop).toHaveBeenCalledWith(true, "screen-saver");
});

it("closes when its page is gone, and leads nowhere else", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const onClosed = vi.fn();
    const box = openBoxWindow("app://stemhub/save-box.html", onClosed);
    const [window] = electron.windows;
    const listenerOf = (event: string) => window.webContents.on.mock.calls.find(([name]: [string]) => name === event)[1];
    listenerOf("render-process-gone")();
    listenerOf("did-fail-load")();
    box.close();
    expect(window.destroy).toHaveBeenCalledTimes(3);
    expect(window.on).toHaveBeenCalledWith("closed", onClosed);
    const event = { preventDefault: vi.fn() };
    listenerOf("will-navigate")(event);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(window.webContents.setWindowOpenHandler.mock.calls[0][0]()).toEqual({ action: "deny" });
    box.blur();
    expect(window.blur).toHaveBeenCalledOnce();
    box.send("show", { versionId: "a", projectName: "Song", number: 1, ownBranch: null });
    expect(window.webContents.send).toHaveBeenCalledWith("show", expect.objectContaining({ versionId: "a" }));
    logged.mockRestore();
});
