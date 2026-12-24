// @vitest-environment node
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { networkError } from "./api/errors";
import { projectWith } from "./daws/flStudio/testProject";
import { restorer, type Restore } from "./restorer";
import { SaveQueue, SaveStore } from "./saves";
import { fakeServer, MAIN, ME, PROJECT } from "./saves/testServer";
import { WorkingCopies } from "./workingCopies";

let root: string;
let file: string;
let server: ReturnType<typeof fakeServer>;
let copies: WorkingCopies;
let queue: SaveQueue;
let restoreIt: Restore;
const onRestored = vi.fn();
const content = () => readFileSync(file, "utf8");
const held = () => copies.find(file)!;
/** Saves in the DAW, and the app makes a version of it. */
const save = async (saved: string | Uint8Array, message = String(saved)) => {
    writeFileSync(file, saved);
    const { save: made } = await queue.save({ projectFile: file, message });
    await vi.waitFor(() => expect(queue.list()).toEqual([]));
    return made.version.version_id;
};
const restore = (versionId: string, more: Partial<Parameters<Restore>[0]> = {}, options: Parameters<Restore>[1] = {}) =>
    restoreIt({ projectId: PROJECT, versionId, parentFolder: dirname(file), file, then: { kind: "continue", branchId: MAIN }, ...more }, options);

beforeEach(async () => {
    root = realpathSync.native(mkdtempSync(join(tmpdir(), "stemhub-restorer-")));
    file = join(root, "Song", "Song.flp");
    mkdirSync(dirname(file));
    server = fakeServer();
    copies = await WorkingCopies.open(join(root, "copies.json"));
    const signedIn = async () => ({ account: ME, api: server });
    queue = await SaveQueue.open({ store: new SaveStore(join(root, "saves")), workingCopies: copies, signedIn, knownAccount: () => ME, documents: root, retryDelays: [1] });
    restoreIt = restorer({ signedIn, queue, workingCopies: copies, documents: root, onRestored });
    await copies.set({ file, account: ME, project_id: PROJECT, branch_id: MAIN, version_id: null, sha256: null, approved_outside: [] });
    onRestored.mockReset();
});
afterEach(async () => {
    await queue.close();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
});

describe("restoring in the project's file", () => {
    it("goes back and forth between versions, with one file and no new branch", async () => {
        const [one, , three] = [await save("V1"), await save("V2"), await save("V3")];
        await restore(one!);
        expect(content()).toBe("V1");
        expect(held()).toMatchObject({ version_id: one, branch_id: MAIN });
        // The watcher tells of the change: it isn't a save.
        await expect(queue.save({ projectFile: file, message: null })).rejects.toMatchObject({ kind: "unchanged" });
        await restore(three!);
        expect(content()).toBe("V3");
        expect(readdirSync(dirname(file))).toEqual(["Song.flp"]);
        expect(server.versions.size).toBe(3);
        expect(server.branches.size).toBe(1);
        expect(copies.list()).toHaveLength(1);
        expect(onRestored).toHaveBeenCalledTimes(2);
    });

    it("keeps the later versions when the user saves from an older one", async () => {
        const [one] = [await save("V1"), await save("V2")];
        await restore(one!);
        const next = await save("V1, changed");
        expect(server.messagesOf(MAIN)).toEqual(["V1", "V2"]);
        expect(held().branch_id).not.toBe(MAIN);
        expect(server.versions.get(next)).toMatchObject({ parent_version_id: one, branch: held().branch_id });
    });

    it("makes a version of what the file holds first", async () => {
        const one = await save("V1");
        writeFileSync(file, "not a version yet");
        await restore(one);
        expect(content()).toBe("V1");
        const kept = [...server.versions.values()].at(-1)!;
        await restore(kept.version_id);
        expect(content()).toBe("not a version yet");
    });

    it("changes nothing when that can't be sent", async () => {
        const one = await save("V1");
        writeFileSync(file, "not a version yet");
        server.checkMissing.mockRejectedValue(networkError("offline"));
        await expect(restore(one)).rejects.toMatchObject({ kind: "unsent" });
        expect(content()).toBe("not a version yet");
        expect(queue.list()).toHaveLength(1);
        expect(onRestored).not.toHaveBeenCalled();
    });

    it("makes a version too of what is saved in the DAW meanwhile", async () => {
        const [one] = [await save("V1"), await save("V2")];
        await restore(one!, {}, { onProgress: (done) => done === 1 && writeFileSync(file, "saved meanwhile") });
        expect(content()).toBe("V1");
        const last = [...server.versions.values()].at(-1)!;
        await restore(last.version_id);
        expect(content()).toBe("saved meanwhile");
    });

    it("keeps what is left of a version deleted from StemHub", async () => {
        const one = await save("V1");
        const { id: branchId } = await server.createBranch(PROJECT, "ideas", one);
        await restore(one, { then: { kind: "continue", branchId } });
        const lost = await save("only here");
        server.branches.delete(branchId);
        server.versions.delete(lost);
        await restore(one);
        expect(content()).toBe("V1");
        const kept = [...server.versions.values()].at(-1)!;
        await restore(kept.version_id, { then: { kind: "continue", branchId: kept.branch } });
        expect(content()).toBe("only here");
    });

    it("goes on with a new branch, which isn't left when the file can't be replaced", async () => {
        const [one] = [await save("V1"), await save("V2")];
        const then = { kind: "new_branch", name: "drop ideas" } as const;
        const failing = vi.spyOn(queue, "replace").mockRejectedValueOnce(new Error("in use"));
        await expect(restore(one!, { then })).rejects.toThrow("in use");
        expect([...server.branches.values()].map(({ name }) => name)).toEqual(["main"]);
        failing.mockRestore();
        await copies.update((copy) => ({ ...copy, stopped: true }));
        await restore(one!, { then });
        expect(server.branches.get(held().branch_id)).toMatchObject({ name: "drop ideas", start: one });
        expect(held().stopped).toBeUndefined();
        await save("on it");
        expect(server.messagesOf(held().branch_id)).toEqual(["on it"]);
    });

    it("can be cancelled while its new branch is made, which isn't left", async () => {
        const [one] = [await save("V1"), await save("V2")];
        const cancel = new AbortController();
        const create = server.createBranch.getMockImplementation()!;
        server.createBranch.mockImplementationOnce(async (...asked) => {
            cancel.abort();
            return create(...asked);
        });
        await expect(restore(one!, { then: { kind: "new_branch", name: "drop ideas" } }, { signal: cancel.signal })).rejects.toThrow("aborted");
        expect(content()).toBe("V2");
        expect(server.branches.size).toBe(1);
        expect(held()).toMatchObject({ branch_id: MAIN });
        expect(held()).not.toHaveProperty("replacing");
    });

    it("leaves a project stopped, and says which samples may be missing", async () => {
        const one = await save(projectWith("/gone/kick.wav"), "V1");
        await save("V2");
        await copies.update((copy) => ({ ...copy, stopped: true }));
        await restore(one);
        expect(held()).toMatchObject({ stopped: true, missing_samples: ["kick.wav"] });
        await restore([...server.versions.keys()].at(-1)!);
        expect(held()).not.toHaveProperty("missing_samples");
    });

    it("is only for a file of this project, and this user", async () => {
        const one = await save("V1");
        await expect(restore(one, { file: join(root, "Other.flp") })).rejects.toMatchObject({ kind: "not_linked" });
        await copies.set({ ...held(), account: PROJECT });
        await expect(restore(one)).rejects.toMatchObject({ kind: "not_linked" });
        server.getVersion.mockRejectedValueOnce(networkError("offline"));
        await expect(restore(one)).rejects.toMatchObject({ kind: "network" });
    });
});

it("puts a project that isn't there in a new folder", async () => {
    const one = await save("V1");
    const restored = await restore(one, { file: null, parentFolder: root, label: "V1", then: undefined });
    expect(restored.projectFile).toBe(join(root, "Song (V1)", "Song.flp"));
    expect(content()).toBe("V1");
    expect(copies.find(restored.projectFile)).toMatchObject({ version_id: one, branch_id: MAIN });
});
