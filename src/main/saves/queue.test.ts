import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SaveQueue, SaveStore, type QueueOptions } from ".";
import { ApiError, networkError, signedOutError } from "../api/errors";
import type { Branch, NewVersion, Version } from "../api/schemas";
import { projectWith } from "../daws/flStudio/testProject";
import { WorkingCopies } from "../workingCopies";
import { fakeServer, MAIN, ME, PROJECT } from "./testServer";

let root: string;
let server: ReturnType<typeof fakeServer>;
let copies: WorkingCopies;
let queue: SaveQueue;
let account: () => Promise<string>;
let knownAccount: string | null;
const onSent = vi.fn();
const add = (path: string, content: string | Uint8Array) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    return file;
};
const open = async (more: Partial<QueueOptions> = {}) => {
    copies = await WorkingCopies.open(join(root, "working-copies.json"));
    queue = await SaveQueue.open({
        store: new SaveStore(join(root, "saves")),
        workingCopies: copies,
        signedIn: async () => ({ account: await account(), api: server }),
        knownAccount: () => knownAccount,
        documents: join(root, "Documents"),
        retryDelays: [1],
        onSent,
        ...more,
    });
};
/** Another run of the app, after a crash or not. */
const reopen = async (more: Partial<QueueOptions> = {}) => {
    await queue.close();
    await open(more);
};

let file: string;
/** Changes the project, as the DAW does, and saves a version of it. */
const save = async (message: string, content: string | Uint8Array = `project ${message}`) => {
    writeFileSync(file, content);
    return (await queue.save({ projectFile: file, message })).save.version.version_id;
};
const states = () => queue.list().map(({ save: { version }, state }) => [version.message, state]);
const allSent = () => vi.waitFor(() => expect(queue.list()).toEqual([]));
const offline = () => server.checkMissing.mockRejectedValue(networkError("offline"));
const online = () => {
    server.checkMissing.mockImplementation(async (_project, sha256s) => sha256s.filter((sha256) => !server.files.has(sha256)));
    queue.wake();
};

beforeEach(async () => {
    root = realpathSync.native(mkdtempSync(join(tmpdir(), "stemhub-queue-")));
    server = fakeServer();
    account = async () => ME;
    knownAccount = ME;
    onSent.mockReset();
    file = add("Song/Song.flp", "new");
    await open();
    await copies.set({ file, account: ME, project_id: PROJECT, branch_id: MAIN, version_id: null, sha256: null, approved_outside: [] });
});
afterEach(async () => {
    await queue.close();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
});

describe("SaveQueue", () => {
    it("sends each save after the one it builds on, and tells", async () => {
        const first = await save("one");
        const second = await save("two");
        await allSent();
        expect(server.messagesOf(MAIN)).toEqual(["one", "two"]);
        expect(server.versions.get(second)).toMatchObject({ parent_version_id: first, expected_head_version_id: first });
        expect(copies.find(file)).toMatchObject({ version_id: second, branch_id: MAIN });
        expect(onSent.mock.calls.map(([{ save: sent }]) => sent.own_branch)).toEqual([null, null]);
        expect(readdirSync(join(root, "saves", "files"))).toEqual([]);
    });

    it("refuses a file it doesn't know, or one that didn't change", async () => {
        await expect(queue.save({ projectFile: add("Other/Other.flp", ""), message: null })).rejects.toMatchObject({ kind: "not_linked" });
        await save("one");
        await expect(queue.save({ projectFile: file, message: null })).rejects.toMatchObject({ kind: "unchanged" });
        rmSync(file);
        await expect(queue.save({ projectFile: file, message: null })).rejects.toMatchObject({ kind: "project_unreadable" });
        await save("two");
        await allSent();
        expect(server.messagesOf(MAIN)).toEqual(["one", "two"]);
    });

    it("forgets the samples missing since a restore: the new version tells its own", async () => {
        await copies.update((copy) => ({ ...copy, missing_samples: ["kick.wav"] }));
        await save("one");
        expect(copies.find(file)).not.toHaveProperty("missing_samples");
    });

    it("moves a file to a new branch, after the save going on", async () => {
        const first = await save("one");
        await allSent();
        const branch = (await server.createBranch(PROJECT, "drop ideas", first)).id;
        writeFileSync(file, "project two");
        const saving = queue.save({ projectFile: file, message: "two" });
        // It holds another version by then.
        expect(await queue.moveToBranch(file, first, branch)).toBe(false);
        const second = (await saving).save.version.version_id;
        expect(copies.find(file)).toMatchObject({ branch_id: MAIN, version_id: second });
        await allSent();
        const next = (await server.createBranch(PROJECT, "louder", second)).id;
        expect(await queue.moveToBranch(file, second, next)).toBe(true);
        await save("three");
        await allSent();
        expect([MAIN, next].map(server.messagesOf)).toEqual([["one", "two"], ["three"]]);
        expect(await queue.moveToBranch(join(root, "other.flp"), second, next)).toBe(false);
        // main replaced with it: the same contents, as another version.
        const third = copies.find(file)!.version_id!;
        const same = server.push(MAIN);
        expect(await queue.moveToBranch(file, third, MAIN, same)).toBe(true);
        await save("four");
        await allSent();
        expect(server.messagesOf(MAIN)).toEqual(["one", "two", "theirs", "four"]);
    });

    describe("before a file is replaced", () => {
        const held = { branch_id: MAIN, version_id: "11111111-1111-4111-8111-111111111111", sha256: "a" };

        it("makes sure that what it holds is on StemHub, making a version if needed", async () => {
            await queue.secure(file);
            expect(server.messagesOf(MAIN)).toEqual([null]);
            expect(queue.list()).toEqual([]);
            // Already there.
            await queue.secure(file);
            expect(server.versions.size).toBe(1);
            // StemHub no longer has it.
            await queue.secure(file, { isGone: true });
            expect(server.versions.size).toBe(2);
        });

        it("says why it can't be, and keeps the version to send", async () => {
            offline();
            const first = await save("one");
            await vi.waitFor(() => expect(queue.list()[0]!.problem).not.toBeNull());
            await expect(queue.secure(file)).rejects.toMatchObject({ kind: "unsent", message: expect.stringMatching(/^Ce que contient Song\.flp n’est pas encore sur StemHub.*ne répond pas/) });
            expect(await queue.replace(file, held, async () => writeFileSync(file, "replaced"))).toBe(false);
            expect(copies.find(file)!.version_id).toBe(first);
            // Tried at once when asked again.
            server.checkMissing.mockResolvedValue([]);
            await queue.secure(file);
            expect(server.messagesOf(MAIN)).toEqual(["one"]);
            await copies.update((copy) => ({ ...copy, stopped: true }));
            await queue.secure(file);
            writeFileSync(file, "changed");
            await expect(queue.secure(file)).rejects.toThrow("Son suivi est arrêté");
            rmSync(file);
            await copies.update(({ stopped: _stopped, ...copy }) => copy);
            await expect(queue.secure(file)).rejects.toMatchObject({ kind: "project_unreadable" });
            await expect(queue.secure(join(root, "Other.flp"))).rejects.toMatchObject({ kind: "not_linked" });
        });

        it("waits for the samples the user hasn't agreed to send, and for the right account", async () => {
            await save("one", projectWith(add("Packs/kick.wav", "kick")));
            await expect(queue.secure(file)).rejects.toThrow("attend ton accord");
            await queue.approve(copies.find(file)!.version_id!);
            await queue.secure(file);
            account = async () => "someone else";
            await save("two");
            await expect(queue.secure(file)).rejects.toThrow("d’un autre compte");
        });

        it("can be cancelled while it is sent", async () => {
            server.checkMissing.mockImplementation(() => new Promise(() => undefined));
            const cancel = new AbortController();
            const securing = queue.secure(file, { signal: cancel.signal });
            await vi.waitFor(() => expect(queue.list()[0]?.state).toBe("sending"));
            cancel.abort();
            await expect(securing).rejects.toThrow("aborted");
        });

        it("makes a version of contents that are on none, though they haven't changed", async () => {
            // As the other files of a project deleted from StemHub.
            const sha256 = createHash("sha256").update(readFileSync(file)).digest("hex");
            await copies.update((copy) => ({ ...copy, sha256 }));
            const put = vi.fn(async () => undefined);
            expect(await queue.replace(file, held, put)).toBe(false);
            expect(put).not.toHaveBeenCalled();
            await queue.secure(file);
            expect(server.versions.size).toBe(1);
        });

        it("waits for its last version even when the file was moved since", async () => {
            offline();
            await save("one");
            const moved = join(root, "Moved.flp");
            renameSync(file, moved);
            await copies.move(file, moved);
            const put = vi.fn(async () => undefined);
            expect(await queue.replace(moved, held, put)).toBe(false);
            await expect(queue.secure(moved)).rejects.toMatchObject({ kind: "unsent" });
            expect(put).not.toHaveBeenCalled();
        });

        it("never replaces what the DAW saves while another program holds the file", async () => {
            await queue.secure(file);
            const before = copies.find(file);
            const put = async (check: () => Promise<void>) => {
                await check();
                writeFileSync(file, "saved in the DAW");
                await check();
                writeFileSync(file, "replaced");
            };
            expect(await queue.replace(file, held, put)).toBe(false);
            expect(readFileSync(file, "utf8")).toBe("saved in the DAW");
            expect(copies.find(file)).toEqual(before);
        });

        it("knows after a crash whether it was replaced", async () => {
            await queue.secure(file);
            const before = copies.find(file)!;
            const { version_id } = before;
            const replacing = { ...held, sha256: createHash("sha256").update("replaced").digest("hex") };
            // The app stops during the replacement: what is on the disk is all that is left.
            await queue.replace(file, replacing, async () => void expect(copies.find(file)).toMatchObject({ version_id, replacing }));
            await copies.set({ ...before, replacing });
            await reopen();
            expect(copies.find(file)).toEqual(before);
            await copies.set({ ...copies.find(file)!, replacing });
            writeFileSync(file, "replaced");
            await expect(queue.save({ projectFile: file, message: null })).rejects.toMatchObject({ kind: "unchanged" });
            expect(copies.find(file)).toMatchObject(replacing);
            expect(copies.find(file)).not.toHaveProperty("replacing");
        });

        it("builds on the version put in it when the DAW saved between a crash and the next start", async () => {
            const first = await save("one");
            await allSent();
            const second = await save("two");
            await allSent();
            await copies.set({ ...copies.find(file)!, replacing: { branch_id: MAIN, version_id: first, sha256: "of one" } });
            writeFileSync(file, "one, changed in the DAW");
            await reopen();
            const { save: next } = await queue.save({ projectFile: file, message: null });
            await allSent();
            expect(server.versions.get(next.version.version_id)!.parent_version_id).toBe(first);
            expect(server.headOf(MAIN)).toBe(second);
        });

        it("replaces it and its record together, once nothing is left to save", async () => {
            const put = vi.fn(async () => writeFileSync(file, "replaced"));
            // Never saved.
            expect(await queue.replace(file, held, put)).toBe(false);
            await copies.update((copy) => ({ ...copy, approved_outside: ["/kick.wav"], missing_samples: ["a.wav"], split_from: { branch_id: MAIN, branch_name: "main", name: "x" } }));
            await queue.secure(file);
            writeFileSync(file, "saved in the DAW meanwhile");
            expect(await queue.replace(file, held, put)).toBe(false);
            expect(put).not.toHaveBeenCalled();
            await queue.secure(file);
            expect(await queue.replace(file, held, put)).toBe(true);
            expect(copies.find(file)).toEqual({ file, account: ME, project_id: PROJECT, approved_outside: ["/kick.wav"], ...held });
            // It isn't there any more, or can't be replaced: the record stays.
            await copies.update((copy) => ({ ...copy, sha256: createHash("sha256").update("replaced").digest("hex") }));
            await expect(queue.replace(file, { ...held, branch_id: PROJECT }, async () => Promise.reject(new Error("in use")))).rejects.toThrow("in use");
            expect(copies.find(file)!.branch_id).toBe(MAIN);
            await expect(queue.replace(join(root, "Other.flp"), held, put)).rejects.toMatchObject({ kind: "not_linked" });
        });
    });

    it("leaves a file stopped when that is asked while it is copied", async () => {
        writeFileSync(file, "project one");
        const saving = queue.save({ projectFile: file, message: null, onProgress: () => void copies.update((copy) => ({ ...copy, stopped: true })) });
        await saving;
        expect(copies.find(file)).toMatchObject({ stopped: true, version_id: expect.any(String) });
    });

    it("keeps saving offline, through a restart, and sends in order once back", async () => {
        offline();
        await save("one");
        await save("two");
        await vi.waitFor(() => expect(queue.list()[0]?.problem).toMatch(/ne répond pas/));
        await reopen();
        await save("three");
        expect(states().map(([message]) => message)).toEqual(["one", "two", "three"]);
        expect(server.versions.size).toBe(0);
        online();
        await allSent();
        expect(server.messagesOf(MAIN)).toEqual(["one", "two", "three"]);
    });

    it("changes the message of a save that waits, even after a restart", async () => {
        offline();
        const first = await save("one");
        await reopen();
        expect(await queue.describe(first, "  808 slide  ")).toBe(true);
        await reopen();
        expect(states()).toMatchObject([["808 slide", expect.anything()]]);
        await queue.describe(first, " ");
        expect(states()).toMatchObject([[null, expect.anything()]]);
        await queue.describe(first, "x".repeat(600));
        online();
        await allSent();
        expect(server.messagesOf(MAIN)).toEqual(["x".repeat(500)]);
        expect(await queue.describe(first, "too late")).toBe(false);
    });

    it("keeps a message given while the save is being sent, even if the network is cut", async () => {
        const create = server.createVersion.getMockImplementation()!;
        let described: Promise<boolean> | undefined;
        server.createVersion.mockImplementationOnce(async (branch, version) => {
            const made = await create(branch, version);
            described = queue.describe(version.version_id, "in time");
            return made;
        });
        server.updateMessage.mockRejectedValueOnce(networkError("cut"));
        await save("one");
        await allSent();
        expect(await described).toBe(true);
        expect(server.messagesOf(MAIN)).toEqual(["in time"]);
        expect(server.updateMessage).toHaveBeenCalledTimes(2);
        expect(onSent).toHaveBeenCalledOnce();
        expect(onSent.mock.calls[0]![0].version.message).toBe("in time");
        expect(readdirSync(join(root, "saves")).filter((name) => name.endsWith(".json"))).toEqual([]);
    });

    it("leaves alone a message changed on the server, when a finished save is sent again", async () => {
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        vi.spyOn(SaveStore.prototype, "remove").mockRejectedValueOnce(new Error("EBUSY"));
        const id = await save("one");
        await allSent();
        await server.updateMessage(id, "from the website");
        await reopen();
        await allSent();
        expect(server.messagesOf(MAIN)).toEqual(["from the website"]);
        logged.mockRestore();
    });

    it("lets the other saves be changed while a message is being sent, and drops one the server refuses", async () => {
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const create = server.createVersion.getMockImplementation()!;
        const patch = Promise.withResolvers<Version>();
        server.createVersion.mockImplementationOnce(async (branch, version) => {
            const made = await create(branch, version);
            void queue.describe(version.version_id, "in time");
            return made;
        });
        server.updateMessage.mockReturnValueOnce(patch.promise);
        await save("one");
        await vi.waitFor(() => expect(server.updateMessage).toHaveBeenCalledOnce());
        const second = await save("two");
        expect(await queue.describe(second, "two, described")).toBe(true);
        patch.reject(new ApiError("refused", "Version not found", { status: 404 }));
        await allSent();
        expect(server.messagesOf(MAIN)).toEqual(["one", "two, described"]);
        expect(logged).toHaveBeenCalledOnce();
    });

    it("has sent the version even if the copy can't be deleted", async () => {
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        vi.spyOn(SaveStore.prototype, "remove").mockRejectedValueOnce(new Error("EBUSY"));
        await save("one");
        await allSent();
        expect(onSent).toHaveBeenCalledOnce();
        expect(logged).toHaveBeenCalledOnce();
    });

    it("keeps the message given while the save moves to another branch", async () => {
        const make = server.createBranch.getMockImplementation()!;
        server.push(MAIN);
        server.createBranch.mockImplementationOnce(async (project, name, start) => {
            await queue.describe(queue.list()[0]!.save.version.version_id, "mine");
            return make(project, name, start);
        });
        await save("one");
        await allSent();
        expect(server.messagesOf(MAIN)).toEqual(["theirs"]);
        expect([...server.versions.values()].map(({ message }) => message)).toEqual(["theirs", "mine"]);
    });

    it("tries again by itself", async () => {
        server.uploadFile.mockRejectedValueOnce(networkError("cut"));
        server.createVersion.mockRejectedValueOnce(new ApiError("server", "down", { status: 500, retryable: true }));
        await save("one");
        await allSent();
        expect(server.messagesOf(MAIN)).toEqual(["one"]);
    });

    it("finds what the file holds after a crash between a save and its record", async () => {
        offline();
        const before = copies.find(file)!;
        const first = await save("one");
        await copies.set(before);
        await reopen();
        expect(copies.find(file)).toMatchObject({ version_id: first });
        online();
        await save("two");
        await allSent();
        expect(server.messagesOf(MAIN)).toEqual(["one", "two"]);
    });

    it("never sends a save with another user's sign-in", async () => {
        knownAccount = randomUUID();
        await expect(save("not mine")).rejects.toMatchObject({ kind: "other_account" });
        knownAccount = null;
        account = async () => randomUUID();
        await save("one");
        await vi.waitFor(() => expect(states()).toEqual([["one", "other_account"]]));
        expect(server.checkMissing).not.toHaveBeenCalled();
        account = async () => Promise.reject(signedOutError());
        queue.wake();
        await vi.waitFor(() => expect(queue.list()[0]).toMatchObject({ state: "waiting", problem: expect.stringMatching(/session est terminée/) }));
        account = async () => ME;
        queue.wake();
        await allSent();
        expect(server.messagesOf(MAIN)).toEqual(["one"]);
    });

    it("waits for the user to see the samples from outside the project's folder, once", async () => {
        const kick = add("Packs/kick.wav", "kick");
        const project = projectWith(kick);
        const first = await save("one", project);
        await save("two", projectWith(kick, kick));
        await reopen();
        expect(states()).toEqual([["one", "needs_approval"], ["two", "needs_approval"]]);
        expect(server.files.size).toBe(0);
        await queue.approve(first);
        await allSent();
        await save("three", project);
        await allSent();
        expect(server.messagesOf(MAIN)).toEqual(["one", "two", "three"]);
        await queue.approve(first);
    });

    it("keeps a refused save until the user decides, without making a branch", async () => {
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        server.uploadFile.mockRejectedValueOnce(new ApiError("refused", "Wrong contents", { status: 400 }));
        const first = await save("one");
        await vi.waitFor(() => expect(states()).toEqual([["one", "failed"]]));
        expect(queue.list()[0]?.problem).toBe("Wrong contents");
        expect(server.branches.size).toBe(1);
        server.createVersion.mockRejectedValueOnce(new Error("bug"));
        await queue.retry(first);
        await vi.waitFor(() => expect(queue.list()[0]?.problem).toMatch(/problème est survenu/));
        expect(logged).toHaveBeenCalledOnce();
        await queue.retry(first);
        await allSent();
    });

    it("forgets a save, even while sending it: the next one builds on the version before", async () => {
        const first = await save("one");
        await allSent();
        server.uploadFile.mockImplementationOnce((_project, _sha256, _path, signal) => new Promise((_, reject) => signal!.addEventListener("abort", () => reject(signal!.reason))));
        const second = await save("two");
        const third = await save("three");
        await vi.waitFor(() => expect(server.uploadFile).toHaveBeenCalledTimes(2));
        expect(await queue.discard(second)).toBe(true);
        await allSent();
        expect(server.versions.get(third)).toMatchObject({ parent_version_id: first, message: "three" });
        expect(await queue.discard(third)).toBe(false);
        expect(server.messagesOf(MAIN)).toEqual(["one", "three"]);
    });

    it("doesn't forget a save the server may have, whether it answered or not", async () => {
        let answer: () => void = () => undefined;
        const create = server.createVersion.getMockImplementation()!;
        server.createVersion.mockImplementationOnce(async (...version) => {
            await create(...version);
            await new Promise<void>((resolve) => (answer = resolve));
            throw networkError("cut");
        });
        const first = await save("one");
        await vi.waitFor(() => expect(server.versions.has(first)).toBe(true));
        expect(await queue.discard(first)).toBe(false);
        offline();
        answer();
        await vi.waitFor(() => expect(queue.list()[0]?.problem).toMatch(/ne répond pas/));
        expect(await queue.discard(first)).toBe(false);
        expect(copies.find(file)).toMatchObject({ version_id: first });
        online();
        await allSent();
        expect(server.messagesOf(MAIN)).toEqual(["one"]);
    });

    it("forgets a save the server refused", async () => {
        server.createVersion.mockRejectedValueOnce(new ApiError("refused", "Too big", { status: 413 }));
        const first = await save("one");
        await vi.waitFor(() => expect(states()).toEqual([["one", "failed"]]));
        expect(await queue.discard(first)).toBe(true);
        expect(queue.list()).toEqual([]);
    });

    it("never sends a save being forgotten, even waiting for its turn", async () => {
        offline();
        const first = await save("one");
        await vi.waitFor(() => expect(queue.list()[0]?.problem).toMatch(/ne répond pas/));
        writeFileSync(file, "two");
        const saving = queue.save({ projectFile: file, message: "two" });
        const forgetting = queue.discard(first);
        online();
        await Promise.all([saving, forgetting]);
        await allSent();
        expect(server.messagesOf(MAIN)).toEqual(["two"]);
        expect(server.versions.has(first)).toBe(false);
    });

    it("goes on sending a save it couldn't forget", async () => {
        offline();
        const first = await save("one");
        const failing = vi.spyOn(SaveStore.prototype, "remove").mockRejectedValueOnce(new Error("disk"));
        await expect(queue.discard(first)).rejects.toThrow("disk");
        failing.mockRestore();
        online();
        await allSent();
        expect(server.messagesOf(MAIN)).toEqual(["one"]);
    });

    it("lets the last save forgotten be made again", async () => {
        const first = await save("one");
        await allSent();
        offline();
        const second = await save("two");
        await queue.discard(second);
        expect(copies.find(file)).toMatchObject({ version_id: first, sha256: null });
        await save("again", "project two");
        online();
        await allSent();
        expect(server.messagesOf(MAIN)).toEqual(["one", "again"]);
    });
});

describe("a project that is gone", () => {
    const [NEW, NEW_MAIN] = [randomUUID(), randomUUID()];
    const move = (unsent: number) => queue.moveToProject({ account: ME, goneId: PROJECT, projectId: NEW, branchId: NEW_MAIN, file, unsent });
    const refuse = () => server.checkMissing.mockRejectedValue(new ApiError("refused", "Project not found", { status: 404 }));

    it("leaves its files to a new one, without the versions it couldn't take", async () => {
        await save("one");
        await allSent();
        const older = add("Old.flp", "old");
        const theirs = add("Theirs.flp", "theirs");
        const split_from = { branch_id: MAIN, branch_name: "main", name: "x" };
        await copies.set({ ...copies.find(file)!, file: older, sha256: "y", split_from });
        await copies.set({ ...copies.find(file)!, file: theirs, account: randomUUID() });
        refuse();
        await save("two");
        await save("three");
        await vi.waitFor(() => expect(states()[0]).toEqual(["two", "failed"]));
        expect(await move(1)).toBe(false);
        expect(states()).toHaveLength(2);
        expect(await move(2)).toBe(true);
        expect(states()).toEqual([]);
        const now = { project_id: NEW, branch_id: NEW_MAIN, version_id: null };
        expect(copies.find(file)).toMatchObject({ ...now, sha256: null });
        expect(copies.find(older)).toMatchObject({ ...now, sha256: "y" });
        expect(copies.find(older)?.split_from).toBeUndefined();
        expect(copies.find(theirs)?.project_id).toBe(PROJECT);
        // The same contents: they are its first version.
        const { save: first } = await queue.save({ projectFile: file, message: null });
        expect(first).toMatchObject({ project_id: NEW, branch_id: NEW_MAIN, version: { parent_version_id: null } });
    });

    it("isn't brought back by a save being copied, or sent", async () => {
        await save("one");
        await allSent();
        server.checkMissing.mockImplementation((_project, _sha256s, signal?: AbortSignal) => new Promise((_resolve, reject) => signal?.addEventListener("abort", () => reject(signal.reason as Error))));
        const saving = save("two");
        const moving = move(1);
        await saving;
        expect(await moving).toBe(true);
        expect(copies.find(file)).toMatchObject({ project_id: NEW, version_id: null });
        expect(states()).toEqual([]);
        expect(await move(0)).toBe(false);
    });
});

describe("a project taken off the list", () => {
    const remove = (unsent: number) => queue.removeProject({ account: ME, projectId: PROJECT, unsent });

    it("goes with the versions it couldn't send, if the user knows of them all", async () => {
        const theirs = add("Theirs.flp", "theirs");
        await copies.set({ ...copies.find(file)!, file: theirs, account: randomUUID() });
        server.checkMissing.mockRejectedValue(new ApiError("refused", "Project not found", { status: 404 }));
        await save("one");
        await vi.waitFor(() => expect(states()).toEqual([["one", "failed"]]));
        expect(await remove(0)).toBe(false);
        expect(copies.find(file)).not.toBeNull();
        expect(await remove(1)).toBe(true);
        expect(states()).toEqual([]);
        expect(copies.list().map((copy) => copy.file)).toEqual([theirs]);
    });

    it("isn't brought back by a save being copied", async () => {
        const saving = save("one");
        const removing = remove(1);
        await saving;
        expect(await removing).toBe(true);
        expect(copies.find(file)).toBeNull();
    });
});

describe("a save on an outdated version", () => {
    const NAME = /^variante \d{4}-\d\d-\d\d \d\d\.\d\d$/;
    const ownBranch = () => [...server.branches.entries()].find(([id]) => id !== MAIN)!;

    it("goes on a new branch, with those that follow", async () => {
        const first = await save("one");
        await allSent();
        offline();
        await save("two");
        await save("three");
        server.push(MAIN);
        online();
        await allSent();
        const [id, { name, start }] = ownBranch();
        expect(name).toMatch(NAME);
        expect(start).toBe(first);
        expect(server.messagesOf(id)).toEqual(["two", "three"]);
        expect(server.messagesOf(MAIN)).toEqual(["one", "theirs"]);
        expect(copies.find(file)).toMatchObject({ branch_id: id, version_id: server.headOf(id), split_from: { branch_id: MAIN, branch_name: "main", name } });
        expect(onSent.mock.calls[1]![0].save.own_branch).toEqual({ name, id, from: "main" });
        await save("four");
        await allSent();
        expect(server.messagesOf(id)).toEqual(["two", "three", "four"]);
        expect(server.branches.size).toBe(2);
    });

    it("makes one branch only, whenever the network or the app is cut", async () => {
        await save("one");
        await allSent();
        server.push(MAIN);
        const create = server.createBranch.getMockImplementation()!;
        server.createBranch.mockImplementationOnce(async (...args) => {
            await create(...args);
            throw networkError("cut after it was made");
        });
        // No second try before the restart.
        await reopen({ retryDelays: [60_000] });
        await save("two");
        await vi.waitFor(() => expect(queue.list()[0]?.problem).toMatch(/ne répond pas/));
        await reopen();
        await allSent();
        expect(server.branches.size).toBe(2);
        expect(server.messagesOf(ownBranch()[0])).toEqual(["two"]);
    });

    it("goes on a new one too when its branch or its version is gone", async () => {
        const first = await save("one");
        await allSent();
        server.versions.delete(first);
        server.branches.delete(MAIN);
        await save("two");
        await allSent();
        const [id, { name, start }] = ownBranch();
        expect(name).toMatch(/^Sauvegarde /);
        expect(start).toBeNull();
        expect(copies.find(file)?.split_from).toBeUndefined();
        expect(server.messagesOf(id)).toEqual(["two"]);
    });

    it("never goes on someone else's branch of the same name", async () => {
        const first = await save("one");
        await allSent();
        const theirs = server.push(MAIN);
        const other = randomUUID();
        server.createBranch.mockImplementationOnce(async (_project, name) => {
            server.branches.set(other, { name, start: theirs, by: randomUUID() });
            throw networkError("cut");
        });
        await save("two");
        await allSent();
        expect(server.messagesOf(other)).toEqual([]);
        const own = [...server.branches].find(([id]) => id !== MAIN && id !== other)!;
        expect(own[1]).toMatchObject({ start: first, name: expect.stringMatching(/\(\d\)$/) });
        expect(server.messagesOf(own[0])).toEqual(["two"]);
    });

    it("goes on another new branch when the user tries again, if the first was taken too", async () => {
        await save("one");
        await allSent();
        server.push(MAIN);
        const create = server.createBranch.getMockImplementation()!;
        server.createBranch.mockImplementationOnce(async (...args) => {
            const branch = await create(...args);
            server.push(branch.id);
            return branch;
        });
        const second = await save("two");
        await vi.waitFor(() => expect(states()).toEqual([["two", "failed"]]));
        await queue.retry(second);
        await allSent();
        const [, , last] = [...server.branches.entries()];
        expect(server.messagesOf(last![0])).toEqual(["two"]);
        expect(onSent.mock.calls[1]![0].save.own_branch.id).toBe(last![0]);
    });

    it("isn't moved twice by itself", async () => {
        server.push(MAIN);
        server.createVersion.mockImplementation(async () => Promise.reject(new ApiError("outdated_save", "Someone saved", { status: 409 })));
        await save("one");
        await vi.waitFor(() => expect(states()).toEqual([["one", "failed"]]));
        expect(server.branches.size).toBe(2);
    });
});
