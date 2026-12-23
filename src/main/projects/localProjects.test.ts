// @vitest-environment node
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectAction } from "../../shared/projects";
import { ApiError, networkError } from "../api/errors";
import { RestoreError, type Restored } from "../restores";
import type { QueuedSave, Sent } from "../saves";
import { fakeServer, MAIN, ME, PROJECT } from "../saves/testServer";
import { WorkingCopies, type WorkingCopy } from "../workingCopies";
import { LocalProjects, type LocalProjectsOptions } from "./localProjects";
import { WatchedFolders } from "./watchedFolders";

const MAYA = randomUUID();
let root: string;
let server: ReturnType<typeof fakeServer>;
let copies: WorkingCopies;
let folders: WatchedFolders;
let projects: LocalProjects;
let account: string | null;
let queued: QueuedSave[];
const queue = { list: () => queued, approve: vi.fn(async () => undefined), retry: vi.fn(async () => undefined), discard: vi.fn(async () => undefined) };
const autoSave = { list: vi.fn(() => []), answer: vi.fn(async () => undefined), saved: vi.fn() };
const names = { knownNumber: vi.fn<(branch: string, version: string) => number | null>(), numberOf: vi.fn<() => Promise<number | null>>() };
const restore = vi.fn<LocalProjectsOptions["restore"]>();
const watch = vi.fn();
const onChange = vi.fn();
const dialogs = { chooseFolder: vi.fn<() => Promise<string | null>>(), chooseFile: vi.fn<(options: object) => Promise<string | null>>() };
const openPath = vi.fn(async () => "");

const write = (path: string) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, path);
    return file;
};
const link = async (path: string, more: Partial<WorkingCopy> = {}) => {
    const copy = { file: join(root, path), account: ME, project_id: PROJECT, branch_id: MAIN, version_id: server.headOf(MAIN), sha256: "x", approved_outside: [], ...more };
    await copies.set(copy);
    return copy.file;
};
const act = (action: ProjectAction) => projects.act(action, dialogs, openPath);
const read = async () => {
    await projects.refresh();
    return projects.read();
};
const first = async () => (await read()).cards[0]!;

beforeEach(async () => {
    vi.resetAllMocks();
    autoSave.list.mockReturnValue([]);
    names.knownNumber.mockReturnValue(7);
    openPath.mockResolvedValue("");
    root = realpathSync.native(mkdtempSync(join(tmpdir(), "stemhub-local-")));
    server = fakeServer();
    account = ME;
    queued = [];
    copies = await WorkingCopies.open(join(root, "app", "copies.json"));
    folders = await WatchedFolders.open(join(root, "app", "folders.json"), { home: root, usual: [join(root, "Projects")] });
    const signedIn = async () => ({ account: account!, api: server });
    projects = new LocalProjects({ workingCopies: copies, queue, autoSave, names, folders, signedIn, knownAccount: () => account, restore, watch, home: root, onChange });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("the projects of this computer", () => {
    it("are the user's own, and those only on StemHub apart", async () => {
        server.push(MAIN, { by: ME, at: "2026-12-01T10:00:00Z" });
        server.push(MAIN, { by: ME, at: "2026-12-02T10:00:00Z" });
        write("Projects/Song.flp");
        await link("Projects/Song.flp");
        await link("Projects/Theirs.flp", { account: MAYA });
        await server.createProject("Old Beat");
        await server.createProject("Club Edit");
        const pending = (name: string, askedFor: string | null = null) => ({ file: join(root, "Projects", name), state: askedFor ? "unsure" : "waiting", candidates: [], problem: null, askedFor });
        // Neither another user's file, nor the question asked to them.
        autoSave.list.mockReturnValue([pending("New.flp"), pending("Theirs.flp"), pending("Asked.flp", MAYA)] as never);
        const shown = await read();
        expect(shown.cards.map(({ name }) => name)).toEqual(["New", "Night Drive"]);
        expect(shown.cards.slice(1)).toEqual([expect.objectContaining({ name: "Night Drive", state: { kind: "up_to_date" }, version: { number: 7, savedAt: "2026-12-02T10:00:00Z" } })]);
        expect(shown.cards[0]).not.toHaveProperty("branchId");
        expect(shown.elsewhere.map(({ name }) => name)).toEqual(["Club Edit", "Old Beat"]);
        expect(shown).toMatchObject({ isChecked: true, problem: null });
    });

    it("say who saved a newer version, asking for the name once", async () => {
        write("Projects/Song.flp");
        await link("Projects/Song.flp");
        server.push(MAIN, { by: MAYA });
        expect((await first()).state).toEqual({ kind: "newer", author: "Maya", isMine: false });
        await projects.refresh();
        expect(server.listActivity).toHaveBeenCalledOnce();
        server.push(MAIN, { by: MAYA });
        server.listActivity.mockRejectedValueOnce(new ApiError("server", "down"));
        expect((await first()).state).toMatchObject({ kind: "newer", author: null });
    });

    it("stay as last known offline", async () => {
        server.push(MAIN, { by: ME });
        server.push(MAIN, { by: ME });
        write("Projects/Song.flp");
        await link("Projects/Song.flp");
        expect((await projects.read()).isChecked).toBe(false);
        server.listProjects.mockRejectedValueOnce(networkError("cut"));
        expect(await read()).toMatchObject({ isChecked: true, problem: "Can't reach the StemHub server.", cards: [{ name: "Song", state: { kind: "unchecked" } }] });
        await projects.refresh();
        server.listVersions.mockRejectedValueOnce(networkError("cut"));
        expect(await read()).toMatchObject({ problem: "Can't reach the StemHub server.", cards: [{ name: "Night Drive", state: { kind: "up_to_date" } }] });
        server.listVersions.mockRejectedValueOnce(new ApiError("server", "down", { status: 500 }));
        expect(await read()).toMatchObject({ problem: null, cards: [{ state: { kind: "up_to_date" } }] });
        server.listVersions.mockRejectedValueOnce(new ApiError("refused", "Branch not found", { status: 404 }));
        expect(await read()).toMatchObject({ problem: null, cards: [{ state: { kind: "branch_gone" } }] });
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        server.listProjects.mockRejectedValueOnce(new TypeError("a bug"));
        expect((await read()).problem).toMatch(/went wrong/);
        expect(logged).toHaveBeenCalledOnce();
        logged.mockRestore();
    });

    it("follow a version just sent, without asking again", async () => {
        write("Projects/Song.flp");
        await projects.refresh();
        // Linked since: its branch was never asked about.
        await link("Projects/Song.flp", { version_id: null });
        expect((await projects.read()).cards[0]!.state).toEqual({ kind: "unchecked" });
        expect((await first()).state).toEqual({ kind: "empty" });
        const id = randomUUID();
        await copies.update((copy) => ({ ...copy, version_id: id }));
        const references = [{ id: "s1", name: "kick.wav", path: null }];
        const manifest_json = { manifest_version: 3, daw: { name: "FL Studio", version: null }, main_path: "Song.flp", project_files: [{ path: "Song.flp", sha256: "a".repeat(64), size_bytes: 1 }], assets: [], references };
        projects.sent({ version: { id, branch_id: MAIN, created_by: ME, parent_version_id: null, created_at: new Date().toISOString(), manifest_json } } as unknown as Sent);
        expect((await projects.read()).cards[0]).toMatchObject({ state: { kind: "new_project" }, missingSamples: ["kick.wav"] });
        expect(server.listVersions).toHaveBeenCalledOnce();
    });

    it("aren't taken back by an older answer when a version is sent meanwhile", async () => {
        write("Projects/Song.flp");
        await link("Projects/Song.flp");
        let answer: () => void = () => undefined;
        server.listVersions.mockImplementationOnce(async () => {
            await new Promise<void>((resolve) => (answer = resolve));
            return [];
        });
        const asking = projects.refresh();
        await vi.waitFor(() => expect(server.listVersions).toHaveBeenCalledOnce());
        const id = server.push(MAIN, { by: ME });
        await copies.update((copy) => ({ ...copy, version_id: id }));
        projects.sent({ version: (await server.listVersions(MAIN, { limit: 1 }))[0]! } as unknown as Sent);
        answer();
        await asking;
        expect((await projects.read()).cards[0]!.state.kind).toBe("new_project");
    });

    it("are all there when asked twice at once", async () => {
        write("Projects/Song.flp");
        await link("Projects/Song.flp");
        const both = await Promise.all([projects.read(), projects.read()]);
        for (const { cards, folders: shown } of both) {
            expect(cards[0]!.state.kind).toBe("unchecked");
            expect(shown).toHaveLength(1);
        }
    });

    it("count the first one's versions in the background", async () => {
        server.push(MAIN, { by: ME });
        write("Projects/Song.flp");
        await link("Projects/Song.flp");
        names.knownNumber.mockReturnValue(null);
        let end: (number: number | null) => void = () => undefined;
        names.numberOf.mockImplementation(() => new Promise((resolve) => (end = resolve)));
        expect((await first()).version).toMatchObject({ number: null });
        await projects.read();
        expect(names.numberOf).toHaveBeenCalledOnce();
        const before = onChange.mock.calls.length;
        end(3);
        await vi.waitFor(() => expect(onChange.mock.calls.length).toBe(before + 1));
        // Not known: nothing to show, but asked again next time.
        await projects.read();
        end(null);
        await projects.read();
        expect(onChange.mock.calls.length).toBe(before + 1);
    });

    it("are none for nobody", async () => {
        await link("Projects/Song.flp");
        account = null;
        expect(await projects.read()).toEqual({ cards: [], elsewhere: [], folders: [], isChecked: false, problem: null });
        expect(await act({ type: "stop", projectId: PROJECT })).toMatch(/signed out/);
    });
});

describe("what the user can do", () => {
    it("opens a project of theirs in its DAW, and nothing else", async () => {
        const file = await link("Projects/Song.flp");
        expect(await act({ type: "open", file })).toBeNull();
        expect(openPath).toHaveBeenCalledExactlyOnceWith(file);
        openPath.mockResolvedValueOnce("no app");
        expect(await act({ type: "open", file })).toMatch(/FL Studio didn't open/);
        const theirs = await link("Projects/Theirs.flp", { account: MAYA });
        for (const other of [theirs, write("Projects/Unknown.flp")]) expect(await act({ type: "open", file: other })).toMatch(/doesn't know/);
        expect(openPath).toHaveBeenCalledTimes(2);
    });

    it("stops versioning a project, then goes on with what was saved meanwhile", async () => {
        write("Projects/Song.flp");
        const file = await link("Projects/Song.flp");
        await link("Projects/Gone.flp");
        const other = await link("Projects/Other.flp", { project_id: randomUUID() });
        write("Projects/Discarded.flp");
        await link("Projects/Discarded.flp", { sha256: null });
        await act({ type: "stop", projectId: PROJECT });
        expect((await projects.read()).cards.find(({ projectId }) => projectId === PROJECT)?.state).toEqual({ kind: "stopped" });
        expect(copies.find(other)?.stopped).toBeUndefined();
        expect(autoSave.saved).not.toHaveBeenCalled();
        await act({ type: "resume", projectId: PROJECT });
        expect(copies.find(file)?.stopped).toBe(false);
        expect(autoSave.saved).toHaveBeenCalledExactlyOnceWith(file, expect.any(Number));
    });

    it("decides about their own versions not sent", async () => {
        const [mine, theirs] = [randomUUID(), randomUUID()];
        queued = [[mine, ME], [theirs, MAYA]].map(([version_id, owner]) => ({ save: { account: owner, version: { version_id } } }) as QueuedSave);
        for (const type of ["approve", "retry", "discard"] as const) {
            await act({ type, versionId: theirs });
            await act({ type, versionId: mine });
            expect(queue[type]).toHaveBeenCalledExactlyOnceWith(mine);
        }
        await act({ type: "answer", file: "/a.flp", projectId: null });
        expect(autoSave.answer).toHaveBeenCalledExactlyOnceWith("/a.flp", null);
    });

    it("finds a file they moved", async () => {
        const file = await link("Projects/Song.flp");
        dialogs.chooseFile.mockResolvedValueOnce(null);
        expect(await act({ type: "locate", file })).toBeNull();
        dialogs.chooseFile.mockResolvedValueOnce(write("Notes.txt"));
        expect(await act({ type: "locate", file })).toBe("Choose a .flp file.");
        const other = write("Projects/Other.flp");
        await link("Projects/Other.flp", { project_id: randomUUID() });
        dialogs.chooseFile.mockResolvedValueOnce(other);
        expect(await act({ type: "locate", file })).toMatch(/Other.flp already belongs/);
        dialogs.chooseFile.mockResolvedValueOnce(await link("Projects/Theirs.flp", { account: MAYA }));
        expect(await act({ type: "locate", file })).toMatch(/Theirs.flp already belongs/);
        const moved = write("Music/Song.FLP");
        dialogs.chooseFile.mockResolvedValueOnce(moved);
        expect(await act({ type: "locate", file })).toBeNull();
        expect(dialogs.chooseFile).toHaveBeenLastCalledWith({ extensions: ["flp"], dawName: "FL Studio" });
        expect(copies.find(file)).toBeNull();
        expect(copies.find(moved)).toMatchObject({ project_id: PROJECT, sha256: "x" });
        expect(autoSave.saved).toHaveBeenCalledExactlyOnceWith(moved, expect.any(Number));
        expect(watch).toHaveBeenCalledOnce();
    });

    it("chooses the folders to follow", async () => {
        const beats = join(root, "Beats");
        mkdirSync(beats);
        dialogs.chooseFolder.mockResolvedValueOnce(null).mockResolvedValueOnce(beats).mockResolvedValueOnce(beats);
        expect(await act({ type: "add_folder" })).toBeNull();
        expect(await act({ type: "add_folder" })).toBeNull();
        expect(await act({ type: "add_folder" })).toMatch(/already/);
        // The usual one isn't there yet.
        const label = process.platform === "win32" ? "Beats" : "~/Beats";
        expect((await projects.read()).folders).toEqual([{ path: beats, isAdded: true, label }]);
        mkdirSync(join(root, "Projects"));
        await act({ type: "remove_folder", path: beats });
        expect((await projects.read()).folders).toMatchObject([{ path: join(root, "Projects"), isAdded: false }]);
        expect(watch).toHaveBeenCalledTimes(3);
    });
});

describe("restoring a project", () => {
    const answer = (file: string, more: Partial<Restored> = {}) => ({ projectFile: file, missing: [], uncorrected: [], unread: null, ...more }) as unknown as Restored;

    it("brings its last version to the first folder, telling how far it is", async () => {
        const version = server.push(MAIN, { by: MAYA });
        let progress: ((done: number, total: number) => void) | undefined;
        let end: () => void = () => undefined;
        restore.mockImplementation(async (_request, { onProgress } = {}) => {
            progress = onProgress;
            await new Promise<void>((resolve) => (end = resolve));
            write("Projects/Song-1/Song.flp");
            return answer(await link("Projects/Song-1/Song.flp"), { missing: ["kick.wav"], uncorrected: ["snare.wav"] });
        });
        const restoring = act({ type: "restore", projectId: PROJECT });
        await vi.waitFor(() => expect(progress).toBeDefined());
        progress!(1, 4);
        expect((await read()).elsewhere).toEqual([{ projectId: PROJECT, name: "Night Drive", restoring: { done: 1, total: 4 } }]);
        // Asked twice, done once.
        expect(await act({ type: "restore", projectId: PROJECT })).toBeNull();
        end();
        expect(await restoring).toBeNull();
        expect(restore).toHaveBeenCalledExactlyOnceWith({ projectId: PROJECT, versionId: version, parentFolder: join(root, "Projects"), reuseFrom: [] }, expect.anything());
        expect(await projects.read()).toMatchObject({ elsewhere: [], cards: [{ state: { kind: "up_to_date" }, missingSamples: ["kick.wav", "snare.wav"] }] });
    });

    it("says when the samples couldn't be checked", async () => {
        server.push(MAIN);
        restore.mockResolvedValue(answer("/Song.flp", { unread: "The file is damaged." }));
        expect(await act({ type: "restore", projectId: PROJECT })).toBe("The project is restored, but its samples couldn't be checked: The file is damaged.");
    });

    it("puts it with the project's other files, on their branch", async () => {
        mkdirSync(join(root, "Beats"));
        await folders.add(join(root, "Beats"));
        const { id } = await server.createBranch(PROJECT, "ideas", null);
        const version = server.push(id, { by: MAYA });
        server.push(MAIN, { by: MAYA });
        const file = await link("Beats/Song/Song.flp", { branch_id: id });
        restore.mockResolvedValue(answer(file));
        await act({ type: "restore", projectId: PROJECT });
        expect(restore.mock.calls[0]![0]).toEqual({ projectId: PROJECT, versionId: version, parentFolder: join(root, "Beats"), reuseFrom: [dirname(file)] });
    });

    it("can be cancelled, and says why it failed", async () => {
        expect(await act({ type: "restore", projectId: PROJECT })).toBe("This project has no version yet.");
        server.push(MAIN);
        restore.mockImplementation((_request, { signal } = {}) => new Promise((_resolve, reject) => signal!.addEventListener("abort", () => reject(signal!.reason))));
        for (const stop of [() => act({ type: "cancel_restore", projectId: PROJECT }), async () => projects.cancelRestores()]) {
            const calls = restore.mock.calls.length;
            const restoring = act({ type: "restore", projectId: PROJECT });
            await vi.waitFor(() => expect(restore.mock.calls.length).toBe(calls + 1));
            await stop();
            expect(await restoring).toBeNull();
        }
        restore.mockRejectedValueOnce(new RestoreError("disk_full", "The disk is full."));
        expect(await act({ type: "restore", projectId: PROJECT })).toBe("The disk is full.");
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        restore.mockRejectedValueOnce(new TypeError("a bug"));
        expect(await act({ type: "restore", projectId: PROJECT })).toMatch(/went wrong/);
        expect(logged).toHaveBeenCalledOnce();
        logged.mockRestore();
        expect(existsSync(join(root, "Projects"))).toBe(false);
    });
});

it("knows a file is back", async () => {
    const file = write("Projects/Song.flp");
    await link("Projects/Song.flp");
    renameSync(file, `${file}.away`);
    expect((await first()).state).toMatchObject({ kind: "missing", drive: null });
    renameSync(`${file}.away`, file);
    expect((await first()).state.kind).not.toBe("missing");
});
