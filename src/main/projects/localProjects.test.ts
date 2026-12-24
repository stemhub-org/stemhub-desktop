// @vitest-environment node
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectAction } from "../../shared/projects";
import { ApiError, networkError } from "../api/errors";
import { RestoreError, type Restored } from "../restores";
import type { QueuedSave, SaveQueue, Sent } from "../saves";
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
const queue = { list: () => queued, approve: vi.fn(async () => undefined), retry: vi.fn(async () => undefined), discard: vi.fn(async () => true), moveToBranch: vi.fn<SaveQueue["moveToBranch"]>(), moveToProject: vi.fn<SaveQueue["moveToProject"]>(), removeProject: vi.fn<SaveQueue["removeProject"]>(), save: vi.fn<SaveQueue["save"]>() };
const autoSave = { list: vi.fn(() => []), answer: vi.fn(async () => undefined), saved: vi.fn(), send: vi.fn(async () => undefined), dismiss: vi.fn(), drop: vi.fn(), isOthers: vi.fn<(file: string) => boolean>(() => false), dropGone: vi.fn(async () => undefined) };
const names = { knownNumber: vi.fn<(branch: string, version: string) => number | null>(), numberOf: vi.fn<() => Promise<number | null>>() };
const restore = vi.fn<LocalProjectsOptions["restore"]>();
const setMessage = vi.fn<LocalProjectsOptions["setMessage"]>();
const watch = vi.fn();
const onChange = vi.fn();
const onBack = vi.fn();
const dialogs = { chooseFolder: vi.fn<(purpose: string) => Promise<string | null>>(), chooseFile: vi.fn<(options: object) => Promise<string | null>>() };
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
    queue.moveToBranch.mockImplementation(async (file, _versionId, branch_id) => {
        await copies.set({ ...copies.find(file)!, branch_id });
        return true;
    });
    root = realpathSync.native(mkdtempSync(join(tmpdir(), "stemhub-local-")));
    server = fakeServer();
    account = ME;
    queued = [];
    copies = await WorkingCopies.open(join(root, "app", "copies.json"));
    folders = await WatchedFolders.open(join(root, "app", "folders.json"), { home: root, usual: [{ path: join(root, "Projects"), dawName: "Some DAW" }] });
    const signedIn = async () => ({ account: account!, api: server });
    projects = new LocalProjects({ workingCopies: copies, queue, autoSave, names, folders, signedIn, knownAccount: () => account, restore, setMessage, watch, home: root, applications: [join(root, "Applications")], onChange, onBack });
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
        expect(await read()).toMatchObject({ isChecked: true, problem: "Le serveur StemHub ne répond pas.", cards: [{ name: "Song", state: { kind: "unchecked" } }] });
        await projects.refresh();
        server.listVersions.mockRejectedValueOnce(networkError("cut"));
        expect(await read()).toMatchObject({ problem: "Le serveur StemHub ne répond pas.", cards: [{ name: "Night Drive", state: { kind: "up_to_date" } }] });
        server.listVersions.mockRejectedValueOnce(new ApiError("server", "down", { status: 500 }));
        expect(await read()).toMatchObject({ problem: null, cards: [{ state: { kind: "up_to_date" } }] });
        server.listVersions.mockRejectedValueOnce(new ApiError("refused", "Branch not found", { status: 404 }));
        expect(await read()).toMatchObject({ problem: null, cards: [{ state: { kind: "branch_gone" } }] });
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        server.listProjects.mockRejectedValueOnce(new TypeError("a bug"));
        expect((await read()).problem).toMatch(/problème est survenu/);
        expect(logged).toHaveBeenCalledOnce();
        logged.mockRestore();
    });

    it("tell when StemHub answers again, for what waits to be tried", async () => {
        await read();
        expect(onBack).not.toHaveBeenCalled();
        server.listProjects.mockRejectedValueOnce(networkError("cut"));
        await read();
        expect(onBack).not.toHaveBeenCalled();
        await read();
        await read();
        expect(onBack).toHaveBeenCalledOnce();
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
        expect(await projects.read()).toEqual({ cards: [], elsewhere: [], files: [], waiting: [], messages: {}, folders: [], isChecked: false, problem: null });
        expect(await act({ type: "stop", projectId: PROJECT })).toMatch(/session est terminée/);
    });
});

describe("what the user can do", () => {
    it("opens a project of theirs in its DAW, and nothing else", async () => {
        const file = await link("Projects/Song.flp");
        expect(await act({ type: "open", file })).toBeNull();
        expect(openPath).toHaveBeenCalledExactlyOnceWith(file);
        openPath.mockResolvedValueOnce("no app");
        expect(await act({ type: "open", file })).toMatch(/FL Studio n’a pas ouvert/);
        const theirs = await link("Projects/Theirs.flp", { account: MAYA });
        for (const other of [theirs, write("Projects/Unknown.flp")]) expect(await act({ type: "open", file: other })).toMatch(/ne connaît plus/);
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
        // Sent while they were deciding.
        queue.discard.mockResolvedValue(false);
        expect(await act({ type: "discard", versionId: mine })).toMatch(/Trop tard.*peut-être déjà sur StemHub/);
        queued = [];
        expect(await act({ type: "discard", versionId: mine })).toMatch(/Trop tard/);
        await act({ type: "answer", file: "/a.flp", projectId: null });
        expect(autoSave.answer).toHaveBeenCalledExactlyOnceWith("/a.flp", null);
    });

    it("finds a file they moved", async () => {
        const file = await link("Projects/Song.flp");
        dialogs.chooseFile.mockResolvedValueOnce(null);
        expect(await act({ type: "locate", file })).toBeNull();
        dialogs.chooseFile.mockResolvedValueOnce(write("Notes.txt"));
        expect(await act({ type: "locate", file })).toBe("Choisis un fichier .flp.");
        const other = write("Projects/Other.flp");
        await link("Projects/Other.flp", { project_id: randomUUID() });
        dialogs.chooseFile.mockResolvedValueOnce(other);
        expect(await act({ type: "locate", file })).toMatch(/Other.flp appartient déjà/);
        dialogs.chooseFile.mockResolvedValueOnce(await link("Projects/Theirs.flp", { account: MAYA }));
        expect(await act({ type: "locate", file })).toMatch(/Theirs.flp appartient déjà/);
        const moved = write("Music/Song.FLP");
        dialogs.chooseFile.mockResolvedValueOnce(moved);
        expect(await act({ type: "locate", file })).toBeNull();
        expect(dialogs.chooseFile).toHaveBeenLastCalledWith({ extensions: ["flp"], dawName: "FL Studio" });
        expect(copies.find(file)).toBeNull();
        expect(copies.find(moved)).toMatchObject({ project_id: PROJECT, sha256: "x" });
        expect(autoSave.saved).toHaveBeenCalledExactlyOnceWith(moved, expect.any(Number));
        expect(watch).toHaveBeenCalledOnce();
    });

    it("have seen that their versions go on a branch of their own", async () => {
        const split_from = { branch_id: MAIN, branch_name: "main", name: "variante 2026-12-22 14.05" };
        const file = await link("Projects/Song.flp", { split_from });
        const theirs = await link("Projects/Theirs.flp", { split_from, account: MAYA });
        await act({ type: "seen_own_branch", projectId: PROJECT });
        expect(copies.find(file)).not.toHaveProperty("split_from");
        expect(copies.find(theirs)?.split_from).toEqual(split_from);
    });

    describe("take off the list", () => {
        beforeEach(() => {
            queue.removeProject.mockImplementation(async ({ projectId }) => {
                await copies.remove(({ project_id }) => project_id === projectId);
                return true;
            });
        });

        it("a project whose file is gone: it is only on StemHub then", async () => {
            await link("Projects/Song.flp");
            expect((await first()).state.kind).toBe("missing");
            expect(await act({ type: "remove_project", projectId: PROJECT, unsent: 0 })).toBeNull();
            expect(queue.removeProject).toHaveBeenCalledExactlyOnceWith({ account: ME, projectId: PROJECT, unsent: 0 });
            expect(await read()).toMatchObject({ cards: [], files: [], elsewhere: [{ projectId: PROJECT }] });
        });

        it("a project deleted on StemHub: nothing is left of it but its file", async () => {
            const file = write("Projects/Song.flp");
            await link("Projects/Song.flp", { version_id: randomUUID() });
            server.projects.delete(PROJECT);
            expect((await first()).state).toEqual({ kind: "gone", unsent: 0, isFollowed: true });
            expect(await act({ type: "remove_project", projectId: PROJECT, unsent: 0 })).toBeNull();
            expect(await read()).toMatchObject({ cards: [], elsewhere: [] });
            expect(existsSync(file)).toBe(true);
            // A save of it that waits would bring the project back.
            expect(autoSave.drop).toHaveBeenCalledExactlyOnceWith([file]);
        });

        it("not a project with versions the user doesn't know they lose", async () => {
            queue.removeProject.mockResolvedValueOnce(false);
            expect(await act({ type: "remove_project", projectId: PROJECT, unsent: 0 })).toMatch(/encore des versions à envoyer/);
            expect(autoSave.drop).not.toHaveBeenCalled();
        });

        it("one file, only while it isn't there and has nothing to send", async () => {
            const [here, away] = [await link("Projects/Song.flp"), await link("Projects/Old/Song.flp")];
            write("Projects/Song.flp");
            expect(await act({ type: "remove_file", file: here })).toMatch(/de nouveau là/);
            queued = [{ save: { project_file: away } } as QueuedSave];
            expect(await act({ type: "remove_file", file: away })).toMatch(/encore des versions à envoyer/);
            queued = [];
            expect(await act({ type: "remove_file", file: away })).toBeNull();
            expect(copies.list().map(({ file }) => file)).toEqual([here]);
            expect(autoSave.drop).toHaveBeenCalledExactlyOnceWith([away]);
            const theirs = await link("Projects/Theirs.flp", { account: MAYA });
            expect(await act({ type: "remove_file", file: theirs })).toMatch(/ne connaît plus/);
        });
    });

    it("delete a branch: a file on it stays, and starts another at its next save", async () => {
        const { id } = await server.createBranch(PROJECT, "ideas", server.push(MAIN));
        write("Projects/Song.flp");
        await link("Projects/Song.flp", { branch_id: id });
        expect(await act({ type: "delete_branch", projectId: PROJECT, branchId: id })).toBeNull();
        expect(server.deleteBranch).toHaveBeenCalledExactlyOnceWith(id);
        expect(copies.list()).toHaveLength(1);
    });

    describe("make a new project from one that is gone", () => {
        const GONE = randomUUID();
        const made = () => [...server.projects.values()].filter(({ id }) => id !== PROJECT);
        const make = (path: string, unsent = 0) => act({ type: "new_project", file: path, unsent });
        let file: string;
        beforeEach(async () => {
            file = write("Projects/Song.flp");
            await link("Projects/Song.flp", { project_id: GONE });
            queue.moveToProject.mockImplementation(async ({ projectId, branchId }) => {
                await copies.set({ ...copies.find(file)!, project_id: projectId, branch_id: branchId });
                return true;
            });
        });

        it("with the file as it is now as its first version, even during a pause", async () => {
            expect(await make(file, 2)).toBeNull();
            const [project] = made();
            expect(project).toMatchObject({ name: "Song" });
            const [branchId] = [...server.branches].find(([, branch]) => branch.project === project!.id)!;
            expect(queue.moveToProject).toHaveBeenCalledExactlyOnceWith({ account: ME, goneId: GONE, projectId: project!.id, branchId, file, unsent: 2 });
            expect(queue.save).toHaveBeenCalledExactlyOnceWith({ projectFile: file, message: null });
        });

        it("only one, when it is asked twice or a first try was cut", async () => {
            server.listBranches.mockRejectedValueOnce(networkError("cut"));
            expect(await make(file)).toMatch(/ne répond pas/);
            expect(queue.moveToProject).not.toHaveBeenCalled();
            expect(await Promise.all([make(file), make(file)])).toEqual([null, null]);
            expect(made()).toHaveLength(1);
            expect(queue.save).toHaveBeenCalledOnce();
        });

        it("not with more lost than the user was told", async () => {
            queue.moveToProject.mockResolvedValueOnce(false);
            expect(await make(file)).toMatch(/sauvegardé entre-temps/);
            expect(queue.save).not.toHaveBeenCalled();
            expect(await make(file, 1)).toBeNull();
            expect(made()).toHaveLength(1);
        });

        it("not when it is back, when its file is missing or has no versions, or for another user", async () => {
            expect(await make(await link("Projects/Old.flp", { project_id: GONE }))).toMatch(/Old.flp est introuvable/);
            for (const more of [{ stopped: true }, { listen_only: true }]) {
                await link("Projects/Song.flp", { project_id: GONE, ...more });
                expect(await make(file)).toMatch(/n’enregistre pas les versions/);
            }
            await link("Projects/Song.flp", { project_id: PROJECT });
            expect(await make(file)).toMatch(/de nouveau/);
            await link("Projects/Song.flp", { project_id: GONE, account: MAYA });
            expect(await make(file)).not.toBeNull();
            expect(made()).toEqual([]);
            expect(queue.moveToProject).not.toHaveBeenCalled();
        });
    });

    it("chooses the folders to follow", async () => {
        const beats = join(root, "Beats");
        mkdirSync(beats);
        dialogs.chooseFolder.mockResolvedValueOnce(null).mockResolvedValueOnce(beats).mockResolvedValueOnce(beats);
        expect(await act({ type: "add_folder" })).toBeNull();
        expect(await act({ type: "add_folder" })).toBeNull();
        expect(await act({ type: "add_folder" })).toMatch(/déjà/);
        // The usual one isn't there yet.
        const label = process.platform === "win32" ? "Beats" : "~/Beats";
        expect((await projects.read()).folders).toEqual([{ path: beats, dawName: null, isOn: true, label, projectCount: 0 }]);
        mkdirSync(join(root, "Projects"));
        await act({ type: "remove_folder", path: beats });
        expect((await projects.read()).folders).toMatchObject([{ path: join(root, "Projects"), dawName: "Some DAW", isOn: true }]);
        await act({ type: "remove_folder", path: join(root, "Projects") });
        expect((await projects.read()).folders).toMatchObject([{ path: join(root, "Projects"), isOn: false }]);
        await act({ type: "follow_folder", path: join(root, "Projects") });
        expect((await projects.read()).folders).toMatchObject([{ path: join(root, "Projects"), isOn: true }]);
        expect(watch).toHaveBeenCalledTimes(5);
    });

    it("leaves a question for later", async () => {
        expect(await act({ type: "dismiss", file: "/a.flp" })).toBeNull();
        expect(autoSave.dismiss).toHaveBeenCalledExactlyOnceWith("/a.flp");
        await projects.refresh();
        expect(autoSave.dropGone).toHaveBeenCalledOnce();
    });
});

it("forgets what went wrong for the one before when the user changes", async () => {
    server.listProjects.mockRejectedValueOnce(new ApiError("signed_out", "You are signed out."));
    expect(await read()).toMatchObject({ problem: "You are signed out.", isChecked: true });
    projects.userChanged();
    expect(await projects.read()).toMatchObject({ problem: null, isChecked: false });
});

describe("the project files found in the folders", () => {
    const saved = (path: string, day: number) => {
        const file = write(path);
        utimesSync(file, new Date(2026, 11, day), new Date(2026, 11, day));
        return file;
    };

    it("are told once each, the last saved first, with the project they are of", async () => {
        saved("Projects/Night Drive.flp", 1);
        saved("Projects/Sub/Old Beat_2.flp", 2);
        saved("Projects/Idea.flp", 3);
        saved("Projects/Theirs.flp", 4);
        saved("Projects/Backup/Idea.flp", 5);
        saved("Projects/notes.txt", 6);
        await link("Projects/Night Drive.flp");
        await link("Projects/Theirs.flp", { account: MAYA });
        await server.createProject("Old Beat");
        await projects.refresh();
        const watchedIn = join(root, "Projects");
        expect(await projects.found()).toEqual([
            { file: join(watchedIn, "Idea.flp"), name: "Idea.flp", watchedIn, kind: "new", projectName: null },
            { file: join(watchedIn, "Sub", "Old Beat_2.flp"), name: "Old Beat_2.flp", watchedIn, kind: "alike", projectName: "Old Beat" },
            { file: join(watchedIn, "Night Drive.flp"), name: "Night Drive.flp", watchedIn, kind: "known", projectName: "Night Drive" },
        ]);
        await folders.remove(watchedIn);
        expect(await projects.found()).toEqual([]);
    });

    it("go to StemHub when the user picks them, the oldest first, and no other file", async () => {
        const [second, first] = [saved("Projects/Song_2.flp", 2), saved("Projects/Song.flp", 1)];
        const known = saved("Projects/Known.flp", 3);
        const outside = saved("Elsewhere/Secret.flp", 1);
        await link("Projects/Known.flp");
        expect(await act({ type: "send_files", files: [second] })).toBeNull();
        expect(autoSave.send).not.toHaveBeenCalled();
        await projects.found();
        await act({ type: "send_files", files: [second, outside, known, first] });
        expect(autoSave.send).toHaveBeenCalledExactlyOnceWith([{ file: first, savedAt: new Date(2026, 11, 1).getTime() }, { file: second, savedAt: new Date(2026, 11, 2).getTime() }]);
    });

    it("are never another user's, nor in a folder left out since", async () => {
        const file = saved("Projects/Song.flp", 1);
        const theirs = saved("Projects/Theirs.flp", 2);
        autoSave.isOthers.mockImplementation((one) => one === theirs);
        expect((await projects.found())!.map((one) => one.file)).toEqual([file]);
        await act({ type: "send_files", files: [theirs] });
        account = MAYA;
        await act({ type: "send_files", files: [file] });
        account = ME;
        await folders.remove(join(root, "Projects"));
        await act({ type: "send_files", files: [file] });
        expect(autoSave.send).not.toHaveBeenCalled();
        // Someone else signs in while they are looked for.
        await folders.turnOn(join(root, "Projects"));
        const looking = projects.found();
        account = MAYA;
        expect(await looking).toBeNull();
    });

    it("can't be told while nobody is signed in", async () => {
        saved("Projects/Song.flp", 1);
        account = null;
        expect(await projects.found()).toBeNull();
    });
});

describe("a project's page", () => {
    const save = (more: { by?: string; id?: string; message?: string | null } = {}) =>
        ({
            save: { account: more.by ?? ME, project_id: PROJECT, branch_id: MAIN, project_file: join(root, "Projects", "Song.flp"), created_at: "2026-12-03T10:00:00.000Z", version: { version_id: more.id ?? randomUUID(), message: more.message ?? null, manifest: { daw: { name: "FL Studio", version: null } } }, unsaved: [], outside: [] },
            state: "waiting",
            problem: null,
            progress: null,
        }) as unknown as QueuedSave;

    it("lists all its files here, and the versions not sent yet", async () => {
        write("Projects/Song.flp");
        write("Projects/Sub/Song_2.flp");
        const version = server.push(MAIN, { by: ME });
        const song = await link("Projects/Song.flp", { stopped: true });
        const second = await link("Projects/Sub/Song_2.flp");
        const gone = await link("Beats/Gone.als", { project_id: randomUUID(), version_id: null });
        await link("Projects/Theirs.flp", { account: MAYA });
        const id = randomUUID();
        queued = [save({ id, message: "808 slide" }), save({ by: MAYA })];
        const { files, waiting, folders: shown } = await read();
        const known = { projectId: PROJECT, branchId: MAIN, versionId: version, isOther: false, dawName: "FL Studio", isThere: true, isListenOnly: false, missingSamples: [] };
        expect(files).toEqual([
            { ...known, file: gone, name: "Gone.als", folder: "Beats", projectId: expect.any(String), versionId: null, dawName: "Ableton Live", isThere: false, isStopped: false },
            { ...known, file: second, name: "Song_2.flp", folder: "Sub", isStopped: false },
            { ...known, file: song, name: "Song.flp", folder: "Projects", isStopped: true },
        ]);
        expect(waiting).toEqual([{ versionId: id, projectId: PROJECT, branchId: MAIN, message: "808 slide", savedAt: "2026-12-03T10:00:00.000Z", dawName: "FL Studio", fileName: "Song.flp" }]);
        // Two files of one project are one project.
        expect(shown).toMatchObject([{ projectCount: 1 }]);
    });

    it("tells the messages changed since the app started, to whom changed them", async () => {
        projects.described("v1", "808 slide");
        projects.described("v2", null);
        expect(onChange).toHaveBeenCalled();
        expect((await read()).messages).toEqual({ v1: "808 slide", v2: null });
        account = MAYA;
        expect((await read()).messages).toEqual({});
        account = null;
        projects.described("v3", "nobody's");
        account = ME;
        expect((await read()).messages).toEqual({ v1: "808 slide", v2: null });
    });

    it("changes a version's message, except another user's not sent yet", async () => {
        const [mine, theirs, sent] = [randomUUID(), randomUUID(), randomUUID()];
        queued = [save({ id: mine }), save({ id: theirs, by: MAYA })];
        expect(await act({ type: "set_message", versionId: mine, message: "808 slide" })).toBeNull();
        expect(await act({ type: "set_message", versionId: sent, message: null })).toBeNull();
        expect(await act({ type: "set_message", versionId: theirs, message: "hi" })).toMatch(/un autre compte/);
        expect(setMessage.mock.calls).toEqual([[mine, "808 slide"], [sent, null]]);
        setMessage.mockRejectedValueOnce(new ApiError("refused", "You can't change this version."));
        expect(await act({ type: "set_message", versionId: sent, message: "hi" })).toBe("You can't change this version.");
    });
});

const answer = (file: string, more: Partial<Restored> = {}) => ({ projectFile: file, daw: { name: "FL Studio", version: null }, missing: [], uncorrected: [], unread: null, ...more }) as unknown as Restored;
const manifest = (version: string | null = null) => ({ manifest_version: 3, daw: { name: "FL Studio", version }, main_path: "Song.flp", project_files: [{ path: "Song.flp", sha256: "a".repeat(64), size_bytes: 1 }], assets: [], references: [] });
/** This computer has FL Studio 2024. */
const install = () => mkdirSync(join(root, "Applications", "FL Studio 2024.app"), { recursive: true });
const waitsForCancel: LocalProjectsOptions["restore"] = (_request, { signal } = {}) => new Promise((_resolve, reject) => signal!.addEventListener("abort", () => reject(signal!.reason)));

describe("a new branch", () => {
    const start = (file: string, versionId: string, name = "drop ideas") => act({ type: "new_branch", file, versionId, name });

    it("starts from the version the file holds, and the file goes on there", async () => {
        const version = server.push(MAIN);
        write("Projects/Song.flp");
        const file = await link("Projects/Song.flp");
        expect(await start(file, version)).toBeNull();
        expect(server.createBranch).toHaveBeenCalledExactlyOnceWith(PROJECT, "drop ideas", version);
        const branch = [...server.branches].find(([, { name }]) => name === "drop ideas")![0];
        expect(queue.moveToBranch).toHaveBeenCalledExactlyOnceWith(file, version, branch);
        const shown = await projects.read();
        expect(shown.files).toMatchObject([{ file, branchId: branch, versionId: version }]);
        expect(shown.cards).toMatchObject([{ state: { kind: "up_to_date" } }]);
    });

    it("isn't made when it can't be, and says why", async () => {
        const version = server.push(MAIN);
        const file = await link("Projects/Song.flp");
        expect(await start(file, randomUUID())).toMatch(/Song\.flp a été sauvegardé depuis/);
        expect(await start(file, version, "MAIN")).toBe("Ce projet a déjà une variante qui s’appelle MAIN.");
        queued = [{ save: { account: ME, version: { version_id: version } } } as QueuedSave];
        expect(await start(file, version)).toMatch(/pas encore sur StemHub/);
        queued = [];
        for (const more of [{ stopped: true }, { listen_only: true }]) {
            await link("Projects/Song.flp", more);
            expect(await start(file, version)).toMatch(/n’enregistre pas les versions de Song\.flp/);
        }
        // What is left of a version the user discarded.
        await link("Projects/Song.flp", { sha256: null });
        expect(await start(file, version)).toMatch(/sauvegardé depuis/);
        expect(await start(await link("Projects/Theirs.flp", { account: MAYA }), version)).toMatch(/ne connaît plus/);
        expect(server.createBranch).not.toHaveBeenCalled();
    });

    it("tells when the file was saved while it was made", async () => {
        const version = server.push(MAIN);
        const file = await link("Projects/Song.flp");
        queue.moveToBranch.mockResolvedValue(false);
        expect(await start(file, version)).toMatch(/est créée, mais Song\.flp a été sauvegardé entre-temps.*Passe sur drop ideas/);
    });
});

it("replaces main with another branch, and shows it", async () => {
    const version = server.push(MAIN);
    const { id: branch } = await server.createBranch(PROJECT, "drop ideas", version);
    const last = server.push(branch);
    write("Projects/Song.flp");
    const file = await link("Projects/Song.flp", { branch_id: branch, version_id: last });
    queue.moveToBranch.mockImplementation(async (moved, _versionId, branch_id, version_id) => {
        await copies.set({ ...copies.find(moved)!, branch_id, version_id: version_id! });
        return true;
    });
    const asked = { type: "replace_main", projectId: PROJECT, branchId: branch, versionId: last, mainId: MAIN, mainVersionId: version } as const;
    expect(await act(asked)).toBeNull();
    const shown = await projects.read();
    expect(shown.files).toMatchObject([{ file, branchId: MAIN, versionId: server.headOf(MAIN) }]);
    expect(shown.cards).toMatchObject([{ state: { kind: "up_to_date" } }]);
    expect(await act({ ...asked, branchId: randomUUID() })).toMatch(/plus dans ce projet/);
});

describe("restoring a version", () => {
    const chosen = (versionId: string, more: Partial<Extract<ProjectAction, { type: "restore_version" }>> = {}) => ({ type: "restore_version", projectId: PROJECT, versionId, number: 11, then: { kind: "continue", branchId: MAIN }, file: null, isOpened: true, ...more }) as const;
    const shownAs = (...parts: string[]) => (process.platform === "win32" ? join(...parts) : join("~", ...parts));

    it("tells where it goes and what opens it first", async () => {
        const version = server.push(MAIN, { manifest: manifest("24.1.1.4285") });
        install();
        const plan = { file: null, folder: shownAs("Projects", "Song (V11)"), dawName: "FL Studio", openingHint: expect.stringContaining("fenêtre d’accueil"), newer: null };
        expect(await projects.planRestore({ projectId: PROJECT, versionId: version, number: 11 })).toEqual(plan);
        mkdirSync(join(root, "Projects", "Song (V11)"), { recursive: true });
        expect(await projects.planRestore({ projectId: PROJECT, versionId: version, number: 11 })).toMatchObject({ folder: shownAs("Projects", "Song (V11) (2)") });
        expect(await projects.planRestore({ projectId: PROJECT, versionId: version, number: null })).toMatchObject({ folder: shownAs("Projects", "Song") });
        const newer = server.push(MAIN, { manifest: manifest("26.1.7.5421") });
        expect(await projects.planRestore({ projectId: PROJECT, versionId: newer, number: 12 })).toMatchObject({ newer: { saved: "FL Studio 2026", here: "FL Studio 2024" } });
    });

    it("goes in the project's file when it is there, the one last saved or restored", async () => {
        const version = server.push(MAIN, { manifest: manifest() });
        write("Projects/Song.flp");
        write("Projects/Song_2.flp");
        const old = await link("Projects/Song.flp");
        const file = await link("Projects/Song_2.flp", { missing_samples: ["kick.wav"] });
        expect(await projects.planRestore({ projectId: PROJECT, versionId: version, number: 11 })).toMatchObject({ file: { path: file, name: "Song_2.flp" }, folder: shownAs("Projects") });
        restore.mockResolvedValue(answer(file, { folder: null }));
        expect(await act(chosen(version, { file }))).toBeNull();
        expect(restore).toHaveBeenLastCalledWith(expect.objectContaining({ versionId: version, file }), expect.anything());
        expect(openPath).toHaveBeenCalledExactlyOnceWith(file);
        expect(await act({ type: "restore", projectId: PROJECT })).toBeNull();
        expect(restore).toHaveBeenLastCalledWith(expect.objectContaining({ versionId: version, branchId: MAIN, file }), expect.anything());
        restore.mockResolvedValue(answer(file, { folder: null, missing: ["a.wav"] }));
        expect(await act(chosen(version, { file }))).toMatch(/^La version est dans Song_2\.flp, mais n’a pas été ouverte/);
        // The user's file is never one the app doesn't know of, nor one of another project.
        restore.mockClear();
        for (const wrong of [join(root, "Projects", "Other.flp"), await link("Projects/Theirs.flp", { project_id: randomUUID() }), await link("Projects/Listened.flp", { listen_only: true })]) expect(await act(chosen(version, { file: wrong }))).toMatch(/ne connaît plus/);
        expect(restore).not.toHaveBeenCalled();
        // Not there any more.
        rmSync(file);
        rmSync(old);
        expect(await projects.planRestore({ projectId: PROJECT, versionId: version, number: 11 })).toMatchObject({ file: null, folder: shownAs("Projects", "Song (V11)") });
    });

    it("says why it can't be", async () => {
        const old = server.push(MAIN, { manifest: null });
        expect(await projects.planRestore({ projectId: PROJECT, versionId: old, number: 1 })).toEqual({ problem: expect.stringMatching(/ne peut pas être restaurée/) });
        expect(await projects.planRestore({ projectId: PROJECT, versionId: randomUUID(), number: 1 })).toEqual({ problem: "Version not found" });
    });

    it("goes in the folder the user chooses for this project, for what they want to do with it", async () => {
        const version = server.push(MAIN, { manifest: manifest() });
        const elsewhere = join(root, "Elsewhere");
        dialogs.chooseFolder.mockResolvedValueOnce(elsewhere).mockResolvedValueOnce(null);
        for (let times = 0; times < 2; times += 1) expect(await act({ type: "choose_restore_folder", projectId: PROJECT })).toBeNull();
        expect(dialogs.chooseFolder).toHaveBeenCalledWith("restore");
        expect(await projects.planRestore({ projectId: PROJECT, versionId: version, number: 11 })).toMatchObject({ folder: shownAs("Elsewhere", "Song (V11)") });
        const old = await link("Projects/Song.flp");
        restore.mockImplementation(async () => answer(await link("Elsewhere/Song (V11)/Song.flp", { version_id: version })));
        const then = { kind: "new_branch", name: "drop ideas" } as const;
        expect(await act(chosen(version, { then }))).toBeNull();
        expect(restore).toHaveBeenCalledExactlyOnceWith({ projectId: PROJECT, versionId: version, label: "V11", then, file: null, parentFolder: elsewhere, reuseFrom: [dirname(old)] }, expect.anything());
        expect(openPath).toHaveBeenCalledExactlyOnceWith(join(elsewhere, "Song (V11)", "Song.flp"));
        expect(await act(chosen(version, { isOpened: false }))).toBeNull();
        expect(openPath).toHaveBeenCalledOnce();
        // The project itself still goes with the others.
        await act({ type: "restore", projectId: PROJECT });
        expect(restore).toHaveBeenLastCalledWith(expect.objectContaining({ parentFolder: join(root, "Projects") }), expect.anything());
    });

    it("isn't opened when samples may be missing: the user is told first", async () => {
        const file = await link("Projects/Song (V1)/Song.flp");
        restore.mockResolvedValue(answer(file, { missing: ["a.wav", "b.wav"], uncorrected: ["c.wav", "d.wav"] }));
        expect(await act(chosen(randomUUID()))).toMatch(/Song \(V1\), mais n’a pas été ouverte.*Il manque peut-être des samples : a\.wav, b\.wav, c\.wav et 1 de plus\./);
        expect(await act(chosen(randomUUID(), { isOpened: false }))).toMatch(/Song \(V1\)\. Il manque peut-être des samples : a\.wav/);
        expect(openPath).not.toHaveBeenCalled();
    });

    it("isn't opened either when its samples couldn't be checked", async () => {
        const file = await link("Projects/Song (V1)/Song.flp");
        restore.mockResolvedValue(answer(file, { missing: ["a.wav"], unread: "The file is damaged." }));
        expect(await act(chosen(randomUUID()))).toMatch(/n’a pas été ouverte.*Il manque peut-être des samples : a\.wav\. Ses samples n’ont pas pu être vérifiés : The file is damaged\./);
        expect(openPath).not.toHaveBeenCalled();
    });

    it("goes in another user's folder never", async () => {
        const version = server.push(MAIN, { manifest: manifest() });
        dialogs.chooseFolder.mockResolvedValueOnce(join(root, "Elsewhere"));
        await act({ type: "choose_restore_folder", projectId: PROJECT });
        account = randomUUID();
        expect(await projects.planRestore({ projectId: PROJECT, versionId: version, number: 1 })).toMatchObject({ folder: shownAs("Projects", "Song (V1)") });
    });

    it("on a new branch stands where that one starts, until its first save", async () => {
        const version = server.push(MAIN, { manifest: manifest() });
        server.push(MAIN);
        const branch = await server.createBranch(PROJECT, "drop ideas", version);
        write("Projects/Song.flp");
        await link("Projects/Song.flp", { branch_id: branch.id, version_id: version });
        await projects.refresh();
        await read();
        await vi.waitFor(async () => expect((await first())).toMatchObject({ state: { kind: "up_to_date" }, version: { number: 7 } }));
        // As it is called on its own branch.
        expect(names.knownNumber).toHaveBeenLastCalledWith(MAIN, version);
        restore.mockResolvedValue(answer("/Song.flp"));
        await act({ type: "restore", projectId: PROJECT });
        expect(restore).toHaveBeenCalledWith(expect.objectContaining({ versionId: version, branchId: branch.id }), expect.anything());
        // Deleted since.
        server.getVersion.mockRejectedValueOnce(new ApiError("refused", "Version not found", { status: 404 }));
        expect((await first()).state).toEqual({ kind: "empty" });
    });

    it("is one at a time, can be cancelled, and is opened", async () => {
        const version = server.push(MAIN);
        restore.mockImplementationOnce(waitsForCancel);
        const restoring = act(chosen(version));
        await vi.waitFor(() => expect(restore).toHaveBeenCalledOnce());
        expect(await act(chosen(version))).toMatch(/déjà en cours de restauration/);
        await act({ type: "cancel_restore", projectId: PROJECT });
        expect(await restoring).toBeNull();
        expect(openPath).not.toHaveBeenCalled();
        const file = await link("Projects/Song-1/Song.flp", { version_id: version });
        restore.mockResolvedValueOnce(answer(file));
        expect(await act(chosen(version))).toBeNull();
        expect(openPath).toHaveBeenCalledExactlyOnceWith(file);
    });

    it("just to listen to it, as an earlier app did, leaves the project as it is", async () => {
        const last = server.push(MAIN, { manifest: manifest() });
        write("Projects/Song.flp");
        write("Projects/Song (V1)/Song.flp");
        await link("Projects/Song.flp");
        const copy = await link("Projects/Song (V1)/Song.flp", { version_id: last, listen_only: true, branch_id: randomUUID(), missing_samples: ["kick.wav"] });
        expect((await read()).files).toMatchObject([{ file: copy, isListenOnly: true, missingSamples: ["kick.wav"] }, { isListenOnly: false, missingSamples: [] }]);
        for (const type of ["stop", "resume"] as const) await act({ type, projectId: PROJECT });
        expect(copies.find(copy)).not.toHaveProperty("stopped");
        // Nor is its branch the one the user was on.
        restore.mockResolvedValue(answer(copy));
        await act({ type: "restore", projectId: PROJECT });
        expect(restore).toHaveBeenCalledWith(expect.objectContaining({ versionId: last }), expect.anything());
    });
});

describe("restoring a project", () => {

    it("brings its last version to the first folder, telling how far it is", async () => {
        const version = server.push(MAIN, { by: MAYA });
        let progress: ((done: number, total: number) => void) | undefined;
        let end: () => void = () => undefined;
        restore.mockImplementation(async (_request, { onProgress } = {}) => {
            progress = onProgress;
            await new Promise<void>((resolve) => (end = resolve));
            write("Projects/Song-1/Song.flp");
            return answer(await link("Projects/Song-1/Song.flp", { missing_samples: ["kick.wav", "snare.wav"] }));
        });
        const restoring = act({ type: "restore", projectId: PROJECT });
        await vi.waitFor(() => expect(progress).toBeDefined());
        progress!(1, 4);
        expect((await read()).elsewhere).toEqual([{ projectId: PROJECT, name: "Night Drive", restoring: { done: 1, total: 4 } }]);
        // Asked twice, done once.
        expect(await act({ type: "restore", projectId: PROJECT })).toBeNull();
        end();
        expect(await restoring).toBeNull();
        expect(restore).toHaveBeenCalledExactlyOnceWith({ projectId: PROJECT, versionId: version, branchId: MAIN, file: null, parentFolder: join(root, "Projects"), reuseFrom: [] }, expect.anything());
        expect(await projects.read()).toMatchObject({ elsewhere: [], cards: [{ state: { kind: "up_to_date" }, missingSamples: ["kick.wav", "snare.wav"] }] });
    });

    it("says when the samples couldn't be checked", async () => {
        server.push(MAIN);
        restore.mockResolvedValue(answer("/Song.flp", { unread: "The file is damaged." }));
        expect(await act({ type: "restore", projectId: PROJECT })).toBe("Le projet est restauré. Ses samples n’ont pas pu être vérifiés : The file is damaged.");
    });

    it("warns of a project saved with a later release than this computer's", async () => {
        server.push(MAIN);
        install();
        restore.mockResolvedValue(answer("/Song.flp", { daw: { name: "FL Studio", version: "26.1.7.5421" }, unread: "Unknown." }));
        expect(await act({ type: "restore", projectId: PROJECT })).toMatch(/enregistré avec FL Studio 2026 : FL Studio 2024, sur cet ordinateur, risque de ne pas l’ouvrir\. Ses samples n’ont pas pu être vérifiés : Unknown\./);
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
        expect(restore.mock.calls[0]![0]).toEqual({ projectId: PROJECT, versionId: version, branchId: id, file: null, parentFolder: join(root, "Beats"), reuseFrom: [dirname(file)] });
    });

    it("can be cancelled, and says why it failed", async () => {
        expect(await act({ type: "restore", projectId: PROJECT })).toBe("Ce projet n’a pas encore de version.");
        server.push(MAIN);
        restore.mockImplementation(waitsForCancel);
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
        expect(await act({ type: "restore", projectId: PROJECT })).toMatch(/problème est survenu/);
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
