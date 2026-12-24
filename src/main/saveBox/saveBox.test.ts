// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { serveSaveBox, type SaveBox, type SaveBoxOptions } from "./saveBox";
import { networkError } from "../api/errors";
import type { PanelWindow } from "../panelWindow";
import type { Save, Sent } from "../saves";
import { SAVE_BOX_CHANNELS } from "../../shared/saveBox";
import type { AfterSave } from "../../shared/settings";
import type { VersionName } from "../versionNames";

const APP = "app://stemhub";
const PAGE = `${APP}/save-box.html`;
const saveOf = (version_id: string, own_branch: Save["own_branch"] = null) =>
    ({ version: { version_id, message: null }, branch_id: own_branch?.id ?? "main", project_file: "C:\\Music\\Night Drive.flp", own_branch }) as Save;
const saved = (id: string, savedAt = Date.now()) => ({ save: saveOf(id), savedAt });

let listeners: Map<string, (event: { senderFrame: { url: string } | null }, ...args: unknown[]) => unknown>;
let core: { nameOf: ReturnType<typeof vi.fn<(save: Save) => Promise<VersionName>>>; setMessage: ReturnType<typeof vi.fn<(id: string, message: string | null) => Promise<void>>> };
let opened: { window: { [K in keyof PanelWindow]: ReturnType<typeof vi.fn> } }[];
let box: SaveBox;
let afterSave: AfterSave;
let isFirst: boolean;
const ask = (channel: string, ...args: unknown[]) => listeners.get(channel)!({ senderFrame: { url: PAGE } }, ...args);
const shown = () => ask(SAVE_BOX_CHANNELS.read);

beforeEach(() => {
    listeners = new Map();
    opened = [];
    core = { nameOf: vi.fn(async () => ({ projectName: "Night Drive", number: 16 })), setMessage: vi.fn(async () => undefined) };
    const register = (channel: string, listener: Parameters<typeof listeners.set>[1]) => listeners.set(channel, listener);
    const openWindow: SaveBoxOptions["openWindow"] = (onClosed) => {
        const window = { send: vi.fn(), resize: vi.fn(), focus: vi.fn(), blur: vi.fn(), close: vi.fn(onClosed) };
        opened.push({ window });
        return window;
    };
    box = serveSaveBox({ ipc: { handle: register, on: register }, appOrigin: APP, openWindow, core, afterSave: () => afterSave, isFirst: () => isFirst });
    afterSave = "box";
    isFirst = false;
});
afterEach(() => vi.restoreAllMocks());

describe("the corner box", () => {
    it("opens on a save, with the version's name as soon as it is known", async () => {
        core.nameOf.mockResolvedValue({ projectName: "Night Drive (final)", number: 16 });
        box.saved(saved("a"));
        expect(shown()).toEqual({ versionId: "a", projectName: "Night Drive", number: null, ownBranch: null, message: null, asked: null });
        await vi.waitFor(() => expect(shown()).toMatchObject({ projectName: "Night Drive (final)", number: 16 }));
        expect(opened[0]!.window.send).toHaveBeenLastCalledWith(SAVE_BOX_CHANNELS.show, shown());
    });

    it("tells which DAW keeps the keyboard, the first time only", async () => {
        const save = { ...saveOf("a"), version: { ...saveOf("a").version, manifest: { daw: { name: "Some DAW" } } } } as Save;
        isFirst = true;
        box.saved({ save, savedAt: Date.now() });
        await vi.waitFor(() => expect(shown()).toMatchObject({ number: 16, keptBy: "Some DAW" }));
        isFirst = false;
        box.saved(saved("b"));
        expect(shown()).not.toHaveProperty("keptBy");
    });

    it("shows the newest save, in the same window", async () => {
        const late = Promise.withResolvers<VersionName>();
        core.nameOf.mockReturnValueOnce(late.promise);
        box.saved(saved("a"));
        box.saved(saved("b"));
        late.resolve({ projectName: "Old", number: 1 });
        await vi.waitFor(() => expect(shown()).toMatchObject({ versionId: "b", number: 16 }));
        expect(opened).toHaveLength(1);
        ask(SAVE_BOX_CHANNELS.close, "a");
        expect(opened[0]!.window.close).not.toHaveBeenCalled();
        ask(SAVE_BOX_CHANNELS.close, "b");
        expect(shown()).toBeNull();
        box.saved(saved("c"));
        expect(opened).toHaveLength(2);
    });

    it("opens with the keyboard on a version whose message the user asked to write", async () => {
        const asked = { versionId: "a", projectName: "Night Drive", number: 16, message: "808" };
        box.ask(asked);
        expect(shown()).toEqual({ ...asked, ownBranch: null, asked: 1 });
        expect(opened[0]!.window.focus).toHaveBeenCalledOnce();
        expect(await ask(SAVE_BOX_CHANNELS.addMessage, "a", "808 slide")).toBeNull();
        box.saved(saved("b"));
        expect(opened).toHaveLength(1);
        expect(shown()).toMatchObject({ versionId: "b", asked: null });
        box.ask(asked);
        // Another time, for the box to know it.
        expect(shown()).toMatchObject({ versionId: "a", asked: 2 });
        expect(opened[0]!.window.focus).toHaveBeenCalledTimes(2);
    });

    it("stays away for a save made long ago", () => {
        box.saved(saved("a", Date.now() - 120_000));
        expect(opened).toEqual([]);
    });

    it("tells that a save went on a new branch, even once closed, but not over another save", () => {
        const sent = (id: string, branch: string | null) => box.sent({ save: saveOf(id, branch === null ? null : { name: branch, id: "x", from: "main" }) } as Sent);
        sent("a", null);
        expect(opened).toEqual([]);
        sent("a", "main-2");
        expect(shown()).toMatchObject({ versionId: "a", ownBranch: { name: "main-2", from: "main" } });
        box.saved(saved("b"));
        sent("a", "main-3");
        expect(shown()).toMatchObject({ versionId: "b", ownBranch: null });
        sent("elsewhere", null);
        // It moved there too.
        const follower = { ...saveOf("b"), branch_id: "x" };
        box.sent({ save: follower } as Sent);
        expect(shown()).toMatchObject({ versionId: "b", ownBranch: { name: "main-3", from: "main" } });
        ask(SAVE_BOX_CHANNELS.close, "b");
        box.sent({ save: follower } as Sent);
        expect(shown()).toBeNull();
    });

    it("takes the keyboard after each save when the user chose it, also once it went on a new branch", () => {
        afterSave = "ask";
        box.saved(saved("a"));
        expect(shown()).toMatchObject({ versionId: "a", asked: 1 });
        expect(opened[0]!.window.focus).toHaveBeenCalledOnce();
        box.sent({ save: saveOf("a", { name: "main-2", id: "x", from: null }) } as Sent);
        // The user is writing in it: it stays as it is, and isn't given the keyboard twice.
        expect(shown()).toMatchObject({ versionId: "a", asked: 1, ownBranch: { name: "main-2", from: null } });
        expect(opened[0]!.window.focus).toHaveBeenCalledOnce();
        box.saved(saved("b"));
        expect(shown()).toMatchObject({ versionId: "b", asked: 2 });
    });

    it("goes with the user who leaves", () => {
        afterSave = "ask";
        box.saved(saved("a"));
        box.forget();
        expect(opened[0]!.window.close).toHaveBeenCalledOnce();
        expect(shown()).toBeNull();
        expect(ask(SAVE_BOX_CHANNELS.addMessage, "a", "808")).resolves.toMatch(/n’est plus/);
    });

    it("stays away when the user chose nothing, except for a version on a new branch", () => {
        afterSave = "nothing";
        box.saved(saved("a"));
        expect(opened).toEqual([]);
        box.sent({ save: saveOf("a", { name: "main-2", id: "x", from: "main" }) } as Sent);
        expect(shown()).toMatchObject({ versionId: "a", ownBranch: { name: "main-2", from: "main" }, asked: null });
        expect(opened[0]!.window.focus).not.toHaveBeenCalled();
    });

    it("adds a message to the version shown, or says why it couldn't", async () => {
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        expect(await ask(SAVE_BOX_CHANNELS.addMessage, undefined, "hi")).toMatch(/n’est plus/);
        box.saved(saved("a"));
        expect(await ask(SAVE_BOX_CHANNELS.addMessage, "a", "808 slide")).toBeNull();
        expect(core.setMessage).toHaveBeenCalledExactlyOnceWith("a", "808 slide");
        expect(opened[0]!.window.blur).toHaveBeenCalledOnce();
        expect(await ask(SAVE_BOX_CHANNELS.addMessage, "b", "hi")).toMatch(/n’est plus/);
        expect(await ask(SAVE_BOX_CHANNELS.addMessage, "a", "x".repeat(501))).toMatch(/ne peut pas/);
        expect(await ask(SAVE_BOX_CHANNELS.addMessage, "a", { a: 1 })).toMatch(/ne peut pas/);
        expect(core.setMessage).toHaveBeenCalledOnce();
        core.setMessage.mockRejectedValueOnce(networkError("cut")).mockRejectedValueOnce(new Error("secret path"));
        expect(await ask(SAVE_BOX_CHANNELS.addMessage, "a", "hi")).toBe(networkError("cut").message);
        expect(await ask(SAVE_BOX_CHANNELS.addMessage, "a", "hi")).toMatch(/Réessaie/);
        expect(logged).toHaveBeenCalledOnce();
    });

    describe("while the version is being made", () => {
        const saving = (versionId: string) => box.saving({ versionId, file: "C:\\Music\\Night Drive.flp", dawName: "Some DAW" });

        it("is there already, then shows the version", async () => {
            isFirst = true;
            saving("a");
            expect(shown()).toEqual({ versionId: "a", projectName: "Night Drive", number: null, ownBranch: null, message: null, asked: null, isSaving: true, keptBy: "Some DAW" });
            box.saved(saved("a"));
            expect(shown()).not.toHaveProperty("isSaving");
            await vi.waitFor(() => expect(shown()).toMatchObject({ versionId: "a", number: 16, keptBy: "Some DAW" }));
            expect(opened).toHaveLength(1);
        });

        it("takes the keyboard once when the user chose it, and stays away when they chose nothing", () => {
            afterSave = "nothing";
            saving("a");
            box.saved(saved("a"));
            expect(opened).toEqual([]);
            afterSave = "ask";
            saving("b");
            box.saved(saved("b"));
            expect(shown()).toMatchObject({ versionId: "b", asked: 1 });
            expect(opened[0]!.window.focus).toHaveBeenCalledOnce();
        });

        it("gives the keyboard back at once, and the message to the version once it is there", async () => {
            saving("a");
            const adding = ask(SAVE_BOX_CHANNELS.addMessage, "a", "808 slide");
            expect(opened[0]!.window.blur).toHaveBeenCalledOnce();
            // Saved again meanwhile.
            saving("b");
            expect(core.setMessage).not.toHaveBeenCalled();
            box.saved(saved("a"));
            expect(await adding).toBeNull();
            expect(core.setMessage).toHaveBeenCalledExactlyOnceWith("a", "808 slide");
            expect(opened[0]!.window.blur).toHaveBeenCalledOnce();
            expect(shown()).toMatchObject({ versionId: "b", isSaving: true });
        });

        it("doesn't come back once closed", () => {
            saving("a");
            ask(SAVE_BOX_CHANNELS.close, "a");
            box.saved(saved("a"));
            expect(shown()).toBeNull();
            expect(opened).toHaveLength(1);
        });

        it("goes when there is nothing to save, unless another version was just made", () => {
            saving("a");
            box.notSaved("a", null);
            expect(shown()).toBeNull();
            saving("b");
            saving("c");
            box.saved(saved("b"));
            box.notSaved("c", null);
            expect(shown()).toMatchObject({ versionId: "b" });
            box.notSaved("unknown", null);
            expect(shown()).toMatchObject({ versionId: "b" });
        });

        it("goes back to the version it showed when there is nothing more to save", async () => {
            box.saved(saved("a"));
            await vi.waitFor(() => expect(shown()).toMatchObject({ versionId: "a", number: 16 }));
            saving("b");
            saving("c");
            box.notSaved("b", null);
            expect(shown()).toMatchObject({ versionId: "c", isSaving: true });
            box.notSaved("c", null);
            expect(shown()).toMatchObject({ versionId: "a", number: 16 });
            expect(shown()).not.toHaveProperty("isSaving");
            expect(opened[0]!.window.close).not.toHaveBeenCalled();
            // Not once the user closed it.
            ask(SAVE_BOX_CHANNELS.close, "a");
            saving("d");
            box.notSaved("d", null);
            expect(shown()).toBeNull();
        });

        it("isn't taken over by another project's older save", async () => {
            saving("b");
            box.saved(saved("other"));
            expect(shown()).toMatchObject({ versionId: "b", isSaving: true });
            box.saved(saved("b"));
            expect(shown()).toMatchObject({ versionId: "b" });
            saving("c");
            box.saved(saved("other"));
            box.notSaved("c", null);
            await vi.waitFor(() => expect(shown()).toMatchObject({ versionId: "other", number: 16 }));
        });

        it("tells why there is no version, also to who writes its message", async () => {
            saving("a");
            const adding = ask(SAVE_BOX_CHANNELS.addMessage, "a", "808 slide");
            box.notSaved("a", "Night Drive.flp est illisible.");
            expect(await adding).toBe("Night Drive.flp est illisible.");
            expect(shown()).toMatchObject({ versionId: "a", isSaving: false, problem: "Night Drive.flp est illisible." });
            expect(await ask(SAVE_BOX_CHANNELS.addMessage, "a", "808 slide")).toBe("Night Drive.flp est illisible.");
            expect(core.setMessage).not.toHaveBeenCalled();
        });

        it("goes with the user who leaves, with the message being written", async () => {
            saving("a");
            const adding = ask(SAVE_BOX_CHANNELS.addMessage, "a", "808 slide");
            box.forget();
            expect(await adding).toMatch(/n’est plus/);
            expect(shown()).toBeNull();
        });
    });

    it("takes its height from its page, within reason", () => {
        ask(SAVE_BOX_CHANNELS.resize, 100);
        box.saved(saved("a"));
        for (const height of [120.4, 99_999, 0, -5, Number.NaN, "90"]) ask(SAVE_BOX_CHANNELS.resize, height);
        expect(opened[0]!.window.resize.mock.calls).toEqual([[121], [400]]);
    });

    it("listens to no other page", async () => {
        box.saved(saved("a"));
        for (const senderFrame of [null, { url: "https://evil.example/save-box.html" }, { url: `${APP}.evil.example/` }]) {
            const from = (channel: string, ...args: unknown[]) => listeners.get(channel)!({ senderFrame }, ...args);
            expect(from(SAVE_BOX_CHANNELS.read)).toBeNull();
            expect(await from(SAVE_BOX_CHANNELS.addMessage, "a", "theirs")).toMatch(/ne peut pas/);
            from(SAVE_BOX_CHANNELS.resize, 100);
            from(SAVE_BOX_CHANNELS.close, "a");
        }
        expect(core.setMessage).not.toHaveBeenCalled();
        expect(opened[0]!.window.resize).not.toHaveBeenCalled();
        expect(opened[0]!.window.close).not.toHaveBeenCalled();
    });
});
