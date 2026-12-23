// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openPanelWindow, type PanelOptions } from "./panelWindow";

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
        focus = vi.fn();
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
    const screen = { getDisplayNearestPoint: vi.fn(() => screens[1]), getAllDisplays: vi.fn(() => screens), getPrimaryDisplay: () => screens[0] };
    return { BrowserWindow, screen, windows, screens };
});
vi.mock("electron", () => electron);

const { platform } = process;
const on = (value: string) => Object.defineProperty(process, "platform", { value });
beforeEach(() => {
    electron.windows.length = 0;
});
afterEach(() => on(platform));

const open = (more: Partial<PanelOptions> = {}) =>
    openPanelWindow({
        url: "app://stemhub/panel.html",
        preload: "/preload/panel.js",
        width: 365,
        place: ({ x, y }, height) => ({ x: x + 10, y, width: 365, height }),
        near: { x: -5, y: 0 },
        hasShadow: false,
        isMenu: false,
        onClosed: vi.fn(),
        ...more,
    });

it("shows once it knows its height, on the screen in use, without taking the keyboard", () => {
    const box = open();
    const [window] = electron.windows;
    expect(window.options).toMatchObject({ show: false, skipTaskbar: true });
    expect(window.showInactive).not.toHaveBeenCalled();
    box.resize(126);
    expect(window.setBounds).toHaveBeenLastCalledWith({ x: -1910, y: -200, width: 365, height: 126 });
    box.resize(100);
    expect(window.showInactive).toHaveBeenCalledOnce();
    expect(window.focus).not.toHaveBeenCalled();
    // That screen was unplugged.
    electron.screen.getAllDisplays.mockReturnValueOnce([electron.screens[0]!]);
    box.resize(100);
    expect(window.setBounds).toHaveBeenLastCalledWith({ x: 10, y: 25, width: 365, height: 100 });
});

it("goes over a DAW in full screen, as each system allows", () => {
    on("darwin");
    open();
    on("win32");
    open();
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
    const box = open({ onClosed });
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

it("takes the keyboard when asked, at once or as soon as it shows", () => {
    const panel = open();
    const [window] = electron.windows;
    panel.focus();
    expect(window.focus).not.toHaveBeenCalled();
    panel.resize(100);
    expect(window.focus).toHaveBeenCalledOnce();
    panel.focus();
    expect(window.focus).toHaveBeenCalledTimes(2);
});

it("closes once the user goes elsewhere, only if it is a menu", () => {
    open();
    open({ isMenu: true });
    const [box, menu] = electron.windows;
    const blurOf = (window: any) => window.on.mock.calls.find(([name]: [string]) => name === "blur")?.[1];
    expect(blurOf(box)).toBeUndefined();
    blurOf(menu)();
    expect(menu.destroy).toHaveBeenCalledOnce();
});
