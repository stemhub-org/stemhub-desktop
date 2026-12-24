// @vitest-environment node
import { expect, it, vi } from "vitest";
import { SAVE_BOX_CHANNELS, type SaveBoxBridge } from "../shared/saveBox";

const electron = vi.hoisted(() => ({
    contextBridge: { exposeInMainWorld: vi.fn() },
    ipcRenderer: { invoke: vi.fn(async () => null), send: vi.fn(), on: vi.fn(), off: vi.fn() },
}));
vi.mock("electron", () => electron);

it("gives the box's page its version and nothing else, not even the session", async () => {
    await import("./saveBox");
    const { ipcRenderer, contextBridge } = electron;
    expect(contextBridge.exposeInMainWorld).toHaveBeenCalledOnce();
    const [name, box] = contextBridge.exposeInMainWorld.mock.calls[0] as unknown as [string, SaveBoxBridge];
    expect(name).toBe("saveBox");

    await box.read();
    await box.addMessage("a", "hi");
    expect(ipcRenderer.invoke.mock.calls).toEqual([[SAVE_BOX_CHANNELS.read], [SAVE_BOX_CHANNELS.addMessage, "a", "hi"]]);
    box.resize(90);
    box.close("a");
    expect(ipcRenderer.send.mock.calls).toEqual([[SAVE_BOX_CHANNELS.resize, 90], [SAVE_BOX_CHANNELS.close, "a"]]);

    const listener = vi.fn();
    const stop = box.onShow(listener);
    const [channel, forward] = ipcRenderer.on.mock.calls[0] as [string, (event: unknown, version: unknown) => void];
    expect(channel).toBe(SAVE_BOX_CHANNELS.show);
    forward("the event, kept from the page", { versionId: "a" });
    expect(listener).toHaveBeenCalledExactlyOnceWith({ versionId: "a" });
    stop();
    expect(ipcRenderer.off).toHaveBeenCalledWith(channel, forward);
});
