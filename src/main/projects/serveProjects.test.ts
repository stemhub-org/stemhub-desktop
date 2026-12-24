// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MAX_FOUND, PROJECTS_CHANNELS } from "../../shared/projects";
import { serveProjects, type ServedProjects } from "./serveProjects";

const APP = "app://stemhub";
const ID = "11111111-1111-4111-8111-111111111111";
type Listener = (event: { senderFrame: { url: string } | null }, ...args: unknown[]) => unknown;
let listeners: Map<string, Listener>;
let isOpen: boolean;
let served: ServedProjects;
const core = { read: vi.fn(async () => "projects"), refresh: vi.fn(async () => undefined), act: vi.fn(async () => null), planRestore: vi.fn(async () => "plan"), found: vi.fn(async () => "found") };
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
    expect(ask(PROJECTS_CHANNELS.act, { type: "add_folder" }, "https://elsewhere.test/")).toMatch(/ne peut pas/);
    expect(listeners.get(PROJECTS_CHANNELS.read)!({ senderFrame: null })).toBeNull();
    expect(core.act).not.toHaveBeenCalled();
});

it("does what is asked, once the core is open", async () => {
    const actions = [{ type: "open", file: "/a.flp" }, { type: "new_branch", file: "/a.flp", versionId: ID, name: "drop ideas" }, { type: "replace_main", projectId: ID, branchId: ID, versionId: ID, mainId: ID, mainVersionId: null }, { type: "delete_branch", projectId: ID, branchId: ID }, { type: "remove_project", projectId: ID, unsent: 0 }, { type: "remove_file", file: "/a.flp" }, { type: "restore", projectId: ID }, { type: "discard", versionId: ID }, { type: "answer", file: "/a.flp", projectId: null }, { type: "remove_folder", path: "/Music" }, { type: "follow_folder", path: "/Music" }, { type: "dismiss", file: "/a.flp" }, { type: "send_files", files: ["/a.flp"] }, { type: "choose_restore_folder", projectId: ID }, ...[{ kind: "continue", branchId: ID }, { kind: "new_branch", name: "drop ideas" }].flatMap((then) => [null, "/a.flp"].map((file) => ({ type: "restore_version", projectId: ID, versionId: ID, number: 11, then, file, isOpened: true }))), { type: "set_message", versionId: ID, message: null }, { type: "set_message", versionId: ID, message: "x".repeat(500) }];
    for (const action of actions) {
        expect(await ask(PROJECTS_CHANNELS.act, action)).toBeNull();
        expect(core.act).toHaveBeenLastCalledWith(action, dialogs, openPath);
    }
    ask(PROJECTS_CHANNELS.act, { type: "new_branch", file: "/a.flp", versionId: ID, name: " drop\u200b ide\u0301es\u202e\n" });
    expect(core.act).toHaveBeenLastCalledWith({ type: "new_branch", file: "/a.flp", versionId: ID, name: "drop id\u00e9es" }, expect.anything(), expect.anything());
    const calls = core.act.mock.calls.length;
    for (const wrong of [null, { type: "delete" }, { type: "delete_branch", projectId: ID }, { type: "remove_project", projectId: ID }, { type: "new_branch", file: "/a.flp", versionId: ID, name: " \u200b" }, { type: "replace_main", projectId: ID, branchId: ID, versionId: ID, mainId: ID }, { type: "restore", projectId: "../x" }, { type: "open", file: 3 }, { type: "new_project", file: "/a.flp" }, { type: "new_project", file: "/a.flp", unsent: -1 }, { type: "seen_own_branch", projectId: "../x" }, { type: "answer", file: "/a.flp" }, { type: "dismiss" }, { type: "send_files", files: "/a.flp" }, { type: "send_files", files: Array.from({ length: MAX_FOUND + 1 }, () => "/a.flp") }, { type: "choose_restore_folder" }, ...[{ kind: "continue" }, { kind: "new_branch", name: " " }, { kind: "new_branch", name: "x".repeat(256) }, { kind: "listen" }, undefined].map((then) => ({ type: "restore_version", projectId: ID, versionId: ID, number: null, then, file: null, isOpened: false })), { type: "restore_version", projectId: ID, versionId: ID, number: 0, then: { kind: "continue", branchId: ID }, file: null, isOpened: false }, { type: "restore_version", projectId: ID, versionId: ID, number: 1, then: { kind: "continue", branchId: ID }, isOpened: false }, { type: "set_message", versionId: ID, message: "x".repeat(501) }]) expect(ask(PROJECTS_CHANNELS.act, wrong)).toMatch(/ne peut pas/);
    isOpen = false;
    expect(ask(PROJECTS_CHANNELS.act, actions[0])).toMatch(/ne peut pas/);
    expect(ask(PROJECTS_CHANNELS.read)).toBeNull();
    expect(core.act).toHaveBeenCalledTimes(calls);
});

it("tells what restoring a version would do", async () => {
    const version = { projectId: ID, versionId: ID, number: 3 };
    expect(await ask(PROJECTS_CHANNELS.planRestore, version)).toBe("plan");
    expect(core.planRestore).toHaveBeenCalledExactlyOnceWith(version);
    expect(ask(PROJECTS_CHANNELS.planRestore, version, "https://elsewhere.test/")).toHaveProperty("problem");
    expect(ask(PROJECTS_CHANNELS.planRestore, { ...version, versionId: "../x" })).toHaveProperty("problem");
    isOpen = false;
    expect(ask(PROJECTS_CHANNELS.planRestore, version)).toHaveProperty("problem");
    expect(core.planRestore).toHaveBeenCalledOnce();
});

it("tells which project files are in the folders", async () => {
    expect(await ask(PROJECTS_CHANNELS.found)).toBe("found");
    expect(ask(PROJECTS_CHANNELS.found, undefined, "https://elsewhere.test/")).toBeNull();
    isOpen = false;
    expect(ask(PROJECTS_CHANNELS.found)).toBeNull();
    expect(core.found).toHaveBeenCalledOnce();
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
