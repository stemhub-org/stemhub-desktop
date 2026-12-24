// @vitest-environment node
import { expect, it, vi } from "vitest";
import { MENU_CHANNELS, type MenuBridge } from "../shared/menu";

const electron = vi.hoisted(() => ({
    contextBridge: { exposeInMainWorld: vi.fn() },
    ipcRenderer: { invoke: vi.fn(async () => null), send: vi.fn(), on: vi.fn(), off: vi.fn() },
}));
vi.mock("electron", () => electron);

it("gives the menu's page what it shows and does, not the session", async () => {
    await import("./menu");
    const { ipcRenderer, contextBridge } = electron;
    expect(contextBridge.exposeInMainWorld).toHaveBeenCalledOnce();
    const [name, menu] = contextBridge.exposeInMainWorld.mock.calls[0] as unknown as [string, MenuBridge];
    expect(name).toBe("menu");

    await menu.read();
    expect(ipcRenderer.invoke).toHaveBeenCalledExactlyOnceWith(MENU_CHANNELS.read);
    menu.pause(true);
    menu.openAtLogin(false);
    menu.writeMessage();
    menu.open({ page: "settings" });
    menu.installUpdate();
    menu.quit();
    menu.resize(100);
    menu.close();
    expect(ipcRenderer.send.mock.calls).toEqual([
        [MENU_CHANNELS.pause, true],
        [MENU_CHANNELS.openAtLogin, false],
        [MENU_CHANNELS.writeMessage],
        [MENU_CHANNELS.open, { page: "settings" }],
        [MENU_CHANNELS.installUpdate],
        [MENU_CHANNELS.quit],
        [MENU_CHANNELS.resize, 100],
        [MENU_CHANNELS.close],
    ]);

    const listener = vi.fn();
    const stop = menu.onChange(listener);
    const [channel, forward] = ipcRenderer.on.mock.calls[0] as [string, (event: unknown, state: unknown) => void];
    expect(channel).toBe(MENU_CHANNELS.changed);
    forward({ sender: "never given to the page" }, { isSignedIn: true });
    expect(listener).toHaveBeenCalledExactlyOnceWith({ isSignedIn: true });
    stop();
    expect(ipcRenderer.off).toHaveBeenCalledWith(channel, forward);
});
