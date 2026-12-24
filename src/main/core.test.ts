// @vitest-environment node
import { randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RestoreThen } from "../shared/projects";
import { openCore, type Core } from "./core";
import { Session } from "./session";
import { WorkingCopies } from "./workingCopies";

const ids = { user: randomUUID(), project: randomUUID(), branch: randomUUID(), version: randomUUID(), newBranch: randomUUID(), started: randomUUID() };
const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const manifest = {
    manifest_version: 3,
    daw: { name: "Some DAW", version: null },
    main_path: "Song.daw",
    project_files: [{ path: "Song.daw", sha256: EMPTY_SHA256, size_bytes: 0 }],
    assets: [],
    references: [],
};
const version = {
    id: ids.version,
    branch_id: ids.branch,
    created_by: null,
    message: null,
    parent_version_id: null,
    merged_version_id: null,
    source_daw: null,
    source_project_filename: null,
    manifest_json: manifest,
    created_at: "2026-12-22T10:00:00Z",
};

const OTHER = randomUUID();
let root: string;
let session: Session;
let core: Core;
let isSetUp: boolean;
const requests = vi.fn();
const checks = vi.fn();
const onCreateBranch = vi.fn();
const onMe = vi.fn();
const onProjects = vi.fn();
/** The versions of the branch without any. */
const onStarted = vi.fn((): unknown[] => []);
const onAutoSaved = vi.fn();
const onDescribed = vi.fn();
const open = () =>
    openCore({ session, isSetUp: () => isSetUp, apiUrl: "http://stemhub.test", appVersion: "1.0.0", appData: join(root, "app"), documents: join(root, "Documents"), home: root, applications: [], pluginRecord: join(root, "plugin.json"), importRetryMs: 5, onAutoSaved, onDescribed, sharedFolders: () => [join(root, "Desktop")] });

beforeEach(async () => {
    isSetUp = true;
    root = realpathSync.native(mkdtempSync(join(tmpdir(), "stemhub-core-")));
    session = new Session({ file: join(root, "session"), cipher: { isAvailable: () => false, encrypt: () => Buffer.from(""), decrypt: () => "" } });
    vi.stubGlobal("fetch", async (url: string, { headers, method, body }: { headers: Headers; method?: string; body?: string }) => {
        const path = new URL(url).pathname;
        requests(path);
        const token = headers.get("Authorization");
        if (path === "/auth/me") await onMe();
        if (token === "Bearer other" && path === "/auth/me") return Response.json({ id: OTHER, username: "other", email: "other@example.com" });
        if (token === "Bearer other" && path === "/projects/") return Response.json([]);
        if (path.endsWith("/check-missing")) checks(token);
        if (token !== "Bearer good") return Response.json({ detail: "no" }, { status: 401 });
        if (path === "/auth/me") return Response.json({ id: ids.user, username: "me", email: "me@example.com" });
        if (path === "/projects/") return onProjects();
        if (path === `/projects/${ids.project}/branches/` && method === "POST") {
            onCreateBranch(JSON.parse(body!));
            return Response.json({ id: ids.newBranch, project_id: ids.project, name: "drop ideas", created_at: "2026-12-22T10:00:00Z", start_version_id: ids.version, created_by: ids.user });
        }
        if (path === `/projects/${ids.project}/branches/`) {
            const main = { id: ids.branch, project_id: ids.project, name: "main", created_at: "2026-12-22T10:00:00Z", start_version_id: null, created_by: null };
            return Response.json([main, { ...main, id: ids.started, name: "started", start_version_id: ids.version }]);
        }
        if (path.startsWith(`/branches/${ids.started}/versions`)) return Response.json(onStarted());
        if (path === `/projects/${OTHER}/branches/`) return Response.json([]);
        if (path === `/versions/${ids.version}`) return Response.json(version);
        if (path.endsWith(`/blobs/${EMPTY_SHA256}`)) return new Response("");
        return Response.json({ detail: "Not found" }, { status: 404 });
    });
    core = await open();
});
afterEach(async () => {
    await core.close();
    vi.unstubAllGlobals();
    for (const mock of [requests, checks, onCreateBranch, onMe, onProjects, onAutoSaved, onDescribed]) mock.mockReset();
    rmSync(root, { recursive: true, force: true });
});

describe("the app core", () => {
    it("restores a version only into its own project", async () => {
        session.save("good", { remember: false });
        await expect(core.restore({ projectId: OTHER, versionId: ids.version, parentFolder: join(root, "Restored") })).rejects.toThrow("Cette version n’est pas dans ce projet.");
        expect(core.workingCopies.list()).toEqual([]);
    });

    it("records what a restored project holds, for the saves that follow", async () => {
        session.save("good", { remember: false });
        const request = { projectId: ids.project, versionId: ids.version, parentFolder: join(root, "Restored") };
        const { projectFile } = await core.restore(request);
        await core.restore(request);
        expect(requests.mock.calls.filter(([path]) => path === "/auth/me")).toHaveLength(1);
        const reopened = await WorkingCopies.open(join(root, "app", "working-copies.json"));
        expect(reopened.find(projectFile)).toEqual({
            file: projectFile,
            account: ids.user,
            project_id: ids.project,
            branch_id: ids.branch,
            version_id: ids.version,
            sha256: EMPTY_SHA256,
            approved_outside: [],
        });
        await expect(core.queue.save({ projectFile, message: null })).rejects.toMatchObject({ kind: "unchanged" });
    });

    it("makes no version of a restored copy of a project the user stopped", async () => {
        session.save("good", { remember: false });
        const stopped = { account: ids.user, project_id: ids.project, branch_id: ids.branch, version_id: null, sha256: null, approved_outside: [], stopped: true };
        await core.workingCopies.set({ ...stopped, file: join(root, "Lost.flp") });
        const { projectFile } = await core.restore({ projectId: ids.project, versionId: ids.version, parentFolder: join(root, "Restored") });
        expect(core.workingCopies.find(projectFile)?.stopped).toBe(true);
    });

    it("goes on with a restored version as the user chose", async () => {
        session.save("good", { remember: false });
        const stopped = { account: ids.user, project_id: ids.project, branch_id: ids.branch, version_id: null, sha256: null, approved_outside: [], stopped: true };
        await core.workingCopies.set({ ...stopped, file: join(root, "Song.flp") });
        const restore = async (then: RestoreThen) => core.workingCopies.find((await core.restore({ projectId: ids.project, versionId: ids.version, parentFolder: join(root, "Restored"), then })).projectFile);
        expect(await restore({ kind: "listen" })).toMatchObject({ branch_id: ids.branch, listen_only: true });
        const onBranch = await restore({ kind: "new_branch", name: "drop ideas" });
        expect(onBranch).toMatchObject({ branch_id: ids.newBranch, version_id: ids.version });
        expect(onBranch).not.toHaveProperty("stopped");
        expect(onCreateBranch).toHaveBeenCalledExactlyOnceWith({ name: "drop ideas", start_version_id: ids.version });
        const goingOn = await restore({ kind: "continue", branchId: ids.branch });
        expect(goingOn).toMatchObject({ branch_id: ids.branch });
        expect(goingOn).not.toHaveProperty("stopped");
        // Without a version of its own, a branch goes on from the one it starts from.
        expect(await restore({ kind: "continue", branchId: ids.started })).toMatchObject({ branch_id: ids.started, version_id: ids.version });
        expect(core.workingCopies.find((await core.restore({ projectId: ids.project, versionId: ids.version, branchId: ids.started, parentFolder: join(root, "Restored") })).projectFile)).toMatchObject({ branch_id: ids.started, version_id: ids.version });
        onStarted.mockReturnValueOnce([{ ...version, id: randomUUID(), branch_id: ids.started }]);
        await expect(restore({ kind: "continue", branchId: ids.started })).rejects.toThrow("enregistrée sur cette variante entre-temps");
        await expect(restore({ kind: "continue", branchId: ids.newBranch })).rejects.toThrow("pas sur cette variante");
        await expect(restore({ kind: "new_branch", name: "MAIN" })).rejects.toThrow("Ce projet a déjà une variante qui s’appelle MAIN.");
        expect(readdirSync(join(root, "Restored")).toSorted()).toEqual(["Song", "Song (2)", "Song (3)", "Song (4)", "Song (5)"]);
    });

    it("sends what waits as soon as the user signs in, and forgets a refused session", async () => {
        mkdirSync(join(root, "Song"));
        const file = join(root, "Song", "Song.flp");
        writeFileSync(file, "project");
        await core.workingCopies.set({ file, account: ids.user, project_id: ids.project, branch_id: ids.branch, version_id: null, sha256: null, approved_outside: [] });
        await core.queue.save({ projectFile: file, message: null });
        await vi.waitFor(() => expect(core.queue.list()[0]?.problem).toMatch(/session est terminée/));
        expect(requests).not.toHaveBeenCalled();
        session.save("old", { remember: false });
        await vi.waitFor(() => expect(requests).toHaveBeenCalledOnce());
        await vi.waitFor(() => expect(session.token).toBeNull());
        session.save("good", { remember: false });
        await vi.waitFor(() => expect(core.queue.list()[0]?.problem).toBe("Introuvable."));
        expect(requests).toHaveBeenLastCalledWith(`/projects/${ids.project}/blobs/check-missing`);
    });

    it("never sends a save as the user who signs in meanwhile", async () => {
        const file = join(root, "Song.flp");
        writeFileSync(file, "project");
        await core.workingCopies.set({ file, account: ids.user, project_id: ids.project, branch_id: ids.branch, version_id: null, sha256: null, approved_outside: [] });
        // While the first user is being recognised.
        onMe.mockImplementationOnce(async () => session.save("other", { remember: false }));
        session.save("good", { remember: false });
        await core.queue.save({ projectFile: file, message: null });
        await vi.waitFor(() => expect(core.queue.list()[0]?.state).toBe("other_account"));
        expect(checks).not.toHaveBeenCalled();
        writeFileSync(file, "changed");
        await expect(core.queue.save({ projectFile: file, message: null })).rejects.toMatchObject({ kind: "other_account" });
        session.save("good", { remember: false });
        await vi.waitFor(() => expect(checks).toHaveBeenCalledExactlyOnceWith("Bearer good"));
    });

    it("knows the projects saved with the plugin once the user signs in, even if the server is away at first", async () => {
        const file = join(root, "Song.flp");
        writeFileSync(file, "saved with the plugin");
        const { size, mtimeMs } = statSync(file);
        const entry = { file, project_id: ids.project, branch_id: ids.branch, version_id: ids.version, size_bytes: size, modified_ms: Math.floor(mtimeMs) };
        writeFileSync(join(root, "plugin.json"), JSON.stringify({ files: [entry] }));
        onProjects.mockResolvedValueOnce(Response.json({ detail: "down" }, { status: 503 })).mockResolvedValue(Response.json([{ id: ids.project, name: "Song", owner_id: ids.user }]));
        session.save("good", { remember: false });
        await vi.waitFor(() => expect(core.workingCopies.find(file)).toMatchObject({ account: ids.user, version_id: ids.version }));
        expect(onProjects.mock.calls.length).toBeGreaterThanOrEqual(2);
        await expect(core.queue.save({ projectFile: file, message: null })).rejects.toMatchObject({ kind: "unchanged" });
    });

    it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("reads the plugin's record a bit later when it is in use", async () => {
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const record = join(root, "plugin.json");
        const file = join(root, "Song.flp");
        const entry = { file, project_id: ids.project, branch_id: ids.branch, version_id: ids.version, size_bytes: 1, modified_ms: 1 };
        writeFileSync(record, JSON.stringify({ files: [entry] }), { mode: 0o000 });
        onProjects.mockImplementation(() => Response.json([{ id: ids.project, name: "Song", owner_id: ids.user }]));
        session.save("good", { remember: false });
        await vi.waitFor(() => expect(logged).toHaveBeenCalled());
        chmodSync(record, 0o600);
        await vi.waitFor(() => expect(core.workingCopies.find(file)).toMatchObject({ version_id: ids.version, sha256: null }));
        logged.mockRestore();
    });

    it("names a version and changes its message, sent or not", async () => {
        const file = join(root, "Song.flp");
        writeFileSync(file, "project");
        await core.workingCopies.set({ file, account: ids.user, project_id: ids.project, branch_id: ids.branch, version_id: null, sha256: null, approved_outside: [] });
        const { save } = await core.queue.save({ projectFile: file, message: null });
        await core.setMessage(save.version.version_id, "808 slide");
        expect(core.queue.list()[0]?.save.version.message).toBe("808 slide");
        // Signed out: only what this computer knows.
        expect(await core.nameOf(save)).toEqual({ projectName: "Song", number: 1 });
        await expect(core.setMessage(ids.version, "hi")).rejects.toMatchObject({ kind: "signed_out" });
        session.save("good", { remember: false });
        await core.setMessage(ids.version, "hi");
        // Another user's, not sent yet: never as this one.
        session.save("other", { remember: false });
        await core.projects.refresh();
        await expect(core.setMessage(save.version.version_id, "mine")).rejects.toMatchObject({ kind: "other_account" });
        expect(core.queue.list()[0]?.save.version.message).toBe("808 slide");
        expect(requests).toHaveBeenCalledWith(`/versions/${ids.version}`);
        expect(onDescribed.mock.calls).toEqual([[save.version.version_id, "808 slide"], [ids.version, "hi"]]);
    });

    it("makes a version of each save in the DAWs' folders, and in those of the projects it knows", async () => {
        const usual = join(root, "Documents", "Image-Line", "FL Studio", "Projects");
        mkdirSync(usual, { recursive: true });
        await core.close();
        core = await open();
        onProjects.mockResolvedValue(Response.json([]));
        session.save("good", { remember: false });
        const { projectFile } = await core.restore({ projectId: ids.project, versionId: ids.version, parentFolder: join(root, "Restored") });
        await core.workingCopies.set({ ...core.workingCopies.find(projectFile)!, file: join(dirname(projectFile), "Song.flp") });
        writeFileSync(join(dirname(projectFile), "Song.flp"), "changed");
        await vi.waitFor(() => expect(onAutoSaved.mock.calls.map(([{ save }]) => basename(save.project_file))).toEqual(["Song.flp"]), 15_000);
        writeFileSync(join(usual, "New.flp"), "new");
        // This server doesn't make projects.
        await vi.waitFor(() => expect(core.autoSave.list()).toMatchObject([{ file: join(usual, "New.flp"), state: "waiting" }]), 15_000);
        await vi.waitFor(() => expect(requests).toHaveBeenCalledWith("/projects/"), 15_000);
    }, 40_000);

    it("sends nothing new before the first launch is over", async () => {
        const usual = join(root, "Documents", "Image-Line", "FL Studio", "Projects");
        mkdirSync(usual, { recursive: true });
        await core.close();
        isSetUp = false;
        core = await open();
        onProjects.mockResolvedValue(Response.json([]));
        session.save("good", { remember: false });
        writeFileSync(join(usual, "New.flp"), "new");
        await vi.waitFor(() => expect(core.autoSave.list()).toMatchObject([{ problem: expect.stringContaining("se prépare encore") }]), 15_000);
        expect(core.queue.list()).toEqual([]);
        isSetUp = true;
        core.wake();
        // This server doesn't make projects: it was asked to.
        await vi.waitFor(() => expect(core.autoSave.list()).toMatchObject([{ problem: expect.not.stringContaining("se prépare encore") }]), 15_000);
    }, 40_000);
});
