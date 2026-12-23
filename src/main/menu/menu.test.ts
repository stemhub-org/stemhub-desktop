// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MENU_CHANNELS, type LastSave, type MenuState } from "../../shared/menu";
import { networkError } from "../api/errors";
import type { PanelWindow } from "../panelWindow";
import type { TeamActivity } from "../teamActivity";
import { serveMenu, type Menu, type MenuOptions } from "./menu";

const APP = "app://stemhub";
const PROJECT = "11111111-1111-4111-8111-111111111111";
const ACTIVITY = [{ projectId: PROJECT }] as unknown as TeamActivity[];
const LAST = { versionId: "a" } as LastSave;

let listeners: Map<string, (event: { senderFrame: { url: string } | null }, ...args: unknown[]) => unknown>;
let windows: { [K in keyof PanelWindow]: ReturnType<typeof vi.fn> }[];
let isSignedIn: boolean;
let pausedUntil: number | null;
let queue: { state: string; problem: string | null }[];
let files: { file: string; state: string; problem: string | null }[];
let menu: Menu;
const activity = vi.fn<() => Promise<TeamActivity[]>>();
const pause = vi.fn((until: number | null) => void (pausedUntil = until));
const login = { isOn: vi.fn(() => false), set: vi.fn() };
const openApp = vi.fn();
const writeMessage = vi.fn();
const quit = vi.fn();
const install = vi.fn();
const ask = (channel: string, ...args: unknown[]) => listeners.get(channel)!({ senderFrame: { url: `${APP}/menu.html` } }, ...args);
const state = () => ask(MENU_CHANNELS.read) as MenuState;

beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    activity.mockReset().mockResolvedValue(ACTIVITY);
    listeners = new Map();
    windows = [];
    isSignedIn = true;
    pausedUntil = null;
    queue = [];
    files = [];
    const register = (channel: string, listener: Parameters<typeof listeners.set>[1]) => listeners.set(channel, listener);
    const core = { activity, queue: { list: () => queue }, autoSave: { list: () => files, pause, get pausedUntil() { return pausedUntil; } } };
    menu = serveMenu({
        ipc: { handle: register, on: register },
        appOrigin: APP,
        openWindow: (onClosed) => {
            const window = { send: vi.fn(), resize: vi.fn(), focus: vi.fn(), blur: vi.fn(), close: vi.fn(onClosed) };
            windows.push(window);
            return window;
        },
        core: core as unknown as MenuOptions["core"],
        isSignedIn: () => isSignedIn,
        lastSave: { get: () => LAST },
        login,
        updates: { get: () => ({ version: "2.0.0", isReady: true }), install },
        openApp,
        writeMessage,
        quit,
    });
});
afterEach(() => void vi.useRealTimers());

describe("the menu", () => {
    it("opens and closes from its icon", async () => {
        menu.toggle();
        expect(windows[0]!.focus).toHaveBeenCalledOnce();
        menu.toggle();
        expect(windows[0]!.close).toHaveBeenCalledOnce();
        // The click that closed it, by going elsewhere, isn't another one.
        menu.toggle();
        expect(windows).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(300);
        menu.toggle();
        expect(windows).toHaveLength(2);
    });

    it("tells what is going on, and again when it changes", async () => {
        queue = [
            { state: "other_account", problem: "Not yours" },
            { state: "waiting", problem: null },
            { state: "sending", problem: "Can't reach StemHub." },
            { state: "failed", problem: "Too big." },
            { state: "needs_approval", problem: null },
        ];
        files = [
            { file: "C:\\Music\\Song.flp", state: "waiting", problem: "Can't be read." },
            { file: "/Music/Fine.flp", state: "waiting", problem: null },
            { file: "/Music/Unsure.flp", state: "unsure", problem: null },
        ];
        expect(state()).toEqual({
            isSignedIn: true,
            pausedUntil: null,
            waiting: { count: 2, problem: "Can't reach StemHub." },
            refused: { count: 2, problem: "Too big." },
            notSaved: [{ fileName: "Song", problem: "Can't be read." }],
            lastSave: LAST,
            activity: null,
            opensAtLogin: false,
            update: { version: "2.0.0", isReady: true },
        });
        menu.refresh();
        menu.toggle();
        await vi.waitFor(() => expect(windows[0]!.send).toHaveBeenCalledWith(MENU_CHANNELS.changed, expect.objectContaining({ activity: ACTIVITY })));
        menu.refresh();
        expect(windows[0]!.send).toHaveBeenCalledTimes(2);
    });

    it("keeps the activity it knows offline, not for another user", async () => {
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const reopen = async () => {
            ask(MENU_CHANNELS.close);
            await vi.advanceTimersByTimeAsync(300);
            menu.toggle();
            await vi.advanceTimersByTimeAsync(0);
        };
        await reopen();
        activity.mockRejectedValueOnce(networkError("cut"));
        await reopen();
        expect(state().activity).toBe(ACTIVITY);
        expect(logged).not.toHaveBeenCalled();
        activity.mockRejectedValueOnce(new Error("bug"));
        await reopen();
        expect(logged).toHaveBeenCalledOnce();
        const late = Promise.withResolvers<TeamActivity[]>();
        activity.mockReturnValueOnce(late.promise);
        await reopen();
        isSignedIn = false;
        menu.forget();
        late.resolve(ACTIVITY);
        await vi.advanceTimersByTimeAsync(0);
        expect(state().activity).toBeNull();
        activity.mockClear();
        await reopen();
        expect(activity).not.toHaveBeenCalled();
        logged.mockRestore();
    });

    it("pauses for an hour, and goes on", () => {
        ask(MENU_CHANNELS.pause, true);
        expect(state().pausedUntil).toBe(Date.now() + 3_600_000);
        ask(MENU_CHANNELS.pause, false);
        expect(state().pausedUntil).toBeNull();
    });

    it("chooses whether the app opens with the computer", () => {
        menu.toggle();
        ask(MENU_CHANNELS.openAtLogin, true);
        ask(MENU_CHANNELS.openAtLogin, "yes");
        expect(login.set.mock.calls).toEqual([[true], [false]]);
        expect(windows[0]!.send).toHaveBeenCalledTimes(2);
    });

    it.each([
        ["the message to write", MENU_CHANNELS.writeMessage, undefined, writeMessage],
        ["the app", MENU_CHANNELS.open, { page: "home" }, openApp],
        ["a project", MENU_CHANNELS.open, { page: "project", projectId: PROJECT }, openApp],
        ["a version to restore", MENU_CHANNELS.open, { page: "restore", projectId: PROJECT, versionId: PROJECT }, openApp],
        ["the end", MENU_CHANNELS.quit, undefined, quit],
    ])("closes, then goes to %s", (_name, channel, value, action) => {
        menu.toggle();
        ask(channel, value);
        expect(windows[0]!.close).toHaveBeenCalledOnce();
        expect(action).toHaveBeenCalledExactlyOnceWith(...(value ? [value] : []));
    });

    it("takes its height from its page, within reason, and refuses unknown places", () => {
        menu.toggle();
        for (const height of [420.2, 99_999, 0, "90"]) ask(MENU_CHANNELS.resize, height);
        expect(windows[0]!.resize.mock.calls).toEqual([[421], [1000]]);
        for (const target of [null, { page: "admin" }, { page: "project", projectId: "../login" }, { page: "restore", projectId: PROJECT, versionId: "x&y" }]) ask(MENU_CHANNELS.open, target);
        expect(openApp).not.toHaveBeenCalled();
    });

    it("installs the app's new version", () => {
        menu.toggle();
        ask(MENU_CHANNELS.installUpdate);
        expect(windows[0]!.close).toHaveBeenCalledOnce();
        expect(install).toHaveBeenCalledOnce();
    });

    it("listens to no other page", () => {
        menu.toggle();
        for (const senderFrame of [null, { url: "https://evil.example/menu.html" }]) {
            const values: Record<string, unknown> = { [MENU_CHANNELS.open]: { page: "home" }, [MENU_CHANNELS.resize]: 100 };
            for (const [channel, listener] of listeners) expect(listener({ senderFrame }, values[channel] ?? true) ?? null).toBeNull();
        }
        for (const action of [openApp, install, quit, writeMessage, pause, login.set, windows[0]!.close, windows[0]!.resize]) expect(action).not.toHaveBeenCalled();
    });
});
