// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PROJECTS_CHANNELS } from "../../shared/projects";
import { serveProjects, type ServedProjects } from "./serveProjects";

const APP = "app://stemhub";
const ID = "11111111-1111-4111-8111-111111111111";
type Listener = (event: { senderFrame: { url: string } | null }, ...args: unknown[]) => unknown;
let listeners: Map<string, Listener>;
let isOpen: boolean;
let served: ServedProjects;
const core = { read: vi.fn(async () => "projects"), refresh: vi.fn(async () => undefined), act: vi.fn(async () => null) };
const send = vi.fn();
const dialogs = { chooseFolder: vi.fn(), chooseFile: vi.fn() };
const openPath = vi.fn();
const ask = (channel: string, value?: unknown, url = `${APP}/index.html`) => listeners.get(channel)!({ senderFrame: { url } }, value);

beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    listeners = new Map();
    isOpen = true;
    const register = (channel: string, listener: Listener) => listeners.set(channel, listener);
    served = serveProjects({ ipc: { handle: register, on: register }, appOrigin: APP, send, projects: () => (isOpen ? (core as never) : null), dialogs, openPath });
});
afterEach(() => void vi.useRealTimers());

it("answers the app's own pages only", async () => {
    expect(await ask(PROJECTS_CHANNELS.read)).toBe("projects");
    expect(ask(PROJECTS_CHANNELS.read, undefined, "https://elsewhere.test/")).toBeNull();
    ask(PROJECTS_CHANNELS.refresh);
    ask(PROJECTS_CHANNELS.refresh, undefined, "https://elsewhere.test/");
    expect(core.refresh).toHaveBeenCalledOnce();
    expect(ask(PROJECTS_CHANNELS.act, { type: "add_folder" }, "https://elsewhere.test/")).toMatch(/can't/);
    expect(listeners.get(PROJECTS_CHANNELS.read)!({ senderFrame: null })).toBeNull();
    expect(core.act).not.toHaveBeenCalled();
});

it("does what is asked, once the core is open", async () => {
    const actions = [{ type: "open", file: "/a.flp" }, { type: "restore", projectId: ID }, { type: "discard", versionId: ID }, { type: "answer", file: "/a.flp", projectId: null }, { type: "remove_folder", path: "/Music" }, { type: "open_version", projectId: ID, versionId: ID }, { type: "set_message", versionId: ID, message: null }, { type: "set_message", versionId: ID, message: "x".repeat(500) }];
    for (const action of actions) {
        expect(await ask(PROJECTS_CHANNELS.act, action)).toBeNull();
        expect(core.act).toHaveBeenLastCalledWith(action, dialogs, openPath);
    }
    const calls = core.act.mock.calls.length;
    for (const wrong of [null, { type: "delete" }, { type: "restore", projectId: "../x" }, { type: "open", file: 3 }, { type: "answer", file: "/a.flp" }, { type: "open_version", projectId: ID }, { type: "set_message", versionId: ID, message: "x".repeat(501) }]) expect(ask(PROJECTS_CHANNELS.act, wrong)).toMatch(/can't/);
    isOpen = false;
    expect(ask(PROJECTS_CHANNELS.act, actions[0])).toMatch(/can't/);
    expect(ask(PROJECTS_CHANNELS.read)).toBeNull();
    expect(core.act).toHaveBeenCalledTimes(calls);
});

it("tells of many changes at once", async () => {
    for (let times = 0; times < 5; times += 1) served.changed();
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(send).toHaveBeenCalledExactlyOnceWith(PROJECTS_CHANNELS.changed);
    served.changed();
    await vi.advanceTimersByTimeAsync(100);
    expect(send).toHaveBeenCalledTimes(2);
});
