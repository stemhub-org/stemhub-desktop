import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prepareSave, SaveStore, sendSave, type SaveRequest } from ".";
import { ApiError, networkError } from "../api/errors";
import type { NewVersion, Version } from "../api/schemas";
import { flp, pluginEvent, projectWith, versionEvent } from "../daws/flStudio/testProject";
import { manifestSchema } from "../files/manifest";

const failCopy = vi.hoisted(() => ({ of: null as string | null }));
vi.mock("node:fs/promises", async (original) => {
    const real = await original<typeof import("node:fs/promises")>();
    const copyFile: typeof real.copyFile = async (source, ...rest) => {
        if (failCopy.of && String(source).endsWith(failCopy.of)) throw Object.assign(new Error("full"), { code: "ENOSPC" });
        return real.copyFile(source, ...rest);
    };
    return { ...real, copyFile, default: { ...real, copyFile } };
});

let root: string;
let store: SaveStore;
const add = (path: string, content: string | Uint8Array) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    return file;
};
const storedFiles = () => readdirSync(join(root, "saves", "files"));
const request = (projectFile: string): SaveRequest => ({
    projectFile,
    account: randomUUID(),
    projectId: randomUUID(),
    branchId: randomUUID(),
    headVersionId: null,
    parentVersionId: null,
    message: "  Louder kick ",
});
const prepare = (projectFile: string, more = {}) => prepareSave(request(projectFile), { store, documents: join(root, "Documents"), ...more });

/** A server that keeps what it is sent. */
function fakeServer() {
    const files = new Map<string, string>();
    const versions = new Map<string, NewVersion>();
    return {
        files,
        versions,
        checkMissing: vi.fn(async (_project: string, sha256s: readonly string[]) => sha256s.filter((sha256) => !files.has(sha256))),
        uploadFile: vi.fn(async (_project: string, sha256: string, path: string) => void files.set(sha256, readFileSync(path, "latin1"))),
        createVersion: vi.fn(async (_branch: string, version: NewVersion) => {
            versions.set(version.version_id, version);
            return { id: version.version_id } as Version;
        }),
    };
}

beforeEach(() => {
    root = realpathSync.native(mkdtempSync(join(tmpdir(), "stemhub-saves-")));
    store = new SaveStore(join(root, "saves"));
});
afterEach(() => {
    failCopy.of = null;
    rmSync(root, { recursive: true, force: true });
});

/** A project using a sample of its folder, one from elsewhere and one that is gone. */
function song() {
    const inside = add("Song/Samples/hat.wav", "hat");
    const outside = add("Packs/kick.wav", "kick");
    add("Song/copy of hat.wav", "hat");
    const project = projectWith(inside, outside, join(root, "gone.wav"));
    return { project, file: add("Song/Song.flp", project) };
}

describe("prepareSave", () => {
    it("copies the project and says what is in the version", async () => {
        const { file, project } = song();
        const { save, wholeFolder, unread } = await prepare(file);
        const { manifest } = save.version;
        expect(manifestSchema.safeParse(manifest).error).toBeUndefined();
        expect({ wholeFolder, unread, message: save.version.message }).toEqual({ wholeFolder: true, unread: null, message: "Louder kick" });
        expect(manifest).toMatchObject({ daw: { name: "FL Studio", version: "26.1.7.5421" }, main_path: "Song.flp" });
        expect(manifest.assets.map(({ path, size_bytes }) => [path, size_bytes])).toEqual([
            ["Samples/hat.wav", 3],
            ["copy of hat.wav", 3],
            ["Samples/Collected/kick.wav", 4],
        ]);
        expect(manifest.references.map(({ name, path }) => [name, path])).toEqual([
            ["hat.wav", "Samples/hat.wav"],
            ["kick.wav", "Samples/Collected/kick.wav"],
            ["gone.wav", null],
        ]);
        expect(save).toMatchObject({ outside: [{ path: "Samples/Collected/kick.wav", source: join(root, "Packs/kick.wav") }], unsaved: [{ name: "gone.wav", reason: "missing" }] });
        // The two hats are one file.
        expect(storedFiles()).toHaveLength(3);
        expect(readFileSync(store.fileOf(manifest.project_files[0]!.sha256)).equals(project)).toBe(true);
        expect((await store.list()).saves).toEqual([save]);
    });

    it("takes a sample from elsewhere for the same file of the folder, the one of its name first", async () => {
        // As in a restored copy, when the DAW opens the original rather than what came with the project.
        const original = add("Original/kick.wav", "kick");
        const renamed = add("Original/b/snare.wav", "snare");
        add("Song/A copy.wav", "kick");
        add("Song/Drums/KICK.wav", "kick");
        add("Song/Samples/Collected/snare 2.wav", "snare");
        const { save } = await prepare(add("Song/Song.flp", projectWith(original, renamed)));
        expect(save).toMatchObject({ outside: [], approved: true });
        expect(save.version.manifest.references.map(({ path }) => path)).toEqual(["Drums/KICK.wav", "Samples/Collected/snare 2.wav"]);
        expect(save.version.manifest.assets.map(({ path }) => path).sort()).toEqual(["A copy.wav", "Drums/KICK.wav", "Samples/Collected/snare 2.wav"]);
    });

    it("keeps the name of a sample used by a plugin, whose path can't be corrected", async () => {
        const [renamed, same] = [add("Original/pad.wav", "pad"), add("Original/loop.wav", "loop")];
        add("Song/pad copy.wav", "pad");
        add("Song/Loops/loop.wav", "loop");
        const { save } = await prepare(add("Song/Song.flp", flp([versionEvent(), pluginEvent(`${renamed}\0`, `${same}\0`)])));
        expect(save.outside).toEqual([{ path: "Samples/Collected/pad.wav", source: renamed }]);
        expect(save.version.manifest.references.map(({ path }) => path)).toEqual(["Samples/Collected/pad.wav", "Loops/loop.wav"]);
    });

    it("compares the names on this computer, not those the version gives", async () => {
        const originals = [add("A/kick.wav", "a"), add("B/kick.wav", "b")];
        add("Song/Another.wav", "b");
        add("Song/Drums/kick.wav", "b");
        const { save } = await prepare(add("Song/Song.flp", projectWith(...originals)));
        expect(save.version.manifest.references.map(({ path }) => path)).toEqual(["Samples/Collected/kick.wav", "Drums/kick.wav"]);
    });

    it("saves a project it can't read, and says why", async () => {
        const { save, unread } = await prepare(add("Song/Song.flp", "from the future"));
        expect(unread).toEqual(expect.any(String));
        expect(save.version.manifest).toMatchObject({ daw: { name: "FL Studio", version: null }, references: [] });
    });

    it("cuts a long message between characters", async () => {
        const projectFile = add("Song/Song.flp", projectWith());
        const long = { ...request(projectFile), message: `${"a".repeat(499)}\u{1F941}!` };
        const { save } = await prepareSave(long, { store, documents: join(root, "Documents") });
        expect(save.version.message).toBe(`${"a".repeat(499)}\u{1F941}`);
        const { save: silent } = await prepareSave({ ...long, message: "  " }, { store, documents: join(root, "Documents") });
        expect(silent.version.message).toBeNull();
    });

    it("saves nothing when the disk is full, whichever file it is at", async () => {
        const { file } = song();
        for (const name of ["Song.flp", "kick.wav"]) {
            failCopy.of = name;
            await expect(prepare(file)).rejects.toMatchObject({ kind: "disk_full" });
        }
        expect((await store.list()).saves).toEqual([]);
        expect(storedFiles()).toEqual([]);
    });

    it("refuses what isn't a project, or is gone", async () => {
        await expect(prepare(add("Song/a.wav", "a"))).rejects.toMatchObject({ kind: "not_a_project" });
        await expect(prepare(join(root, "gone.flp"))).rejects.toMatchObject({ kind: "project_unreadable" });
    });

    it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("goes on without a sample it can't read, and says so", async () => {
        const { file } = song();
        chmodSync(join(root, "Packs/kick.wav"), 0);
        const { save } = await prepare(file);
        expect(save.unsaved).toEqual([{ name: "gone.wav", reason: "missing" }, { name: "kick.wav", reason: "unreadable" }]);
        expect(save.outside).toEqual([]);
        expect(save.version.manifest.references.map(({ path }) => path)).toEqual(["Samples/hat.wav", null, null]);
    });

    it("tells how far it got, and leaves nothing when cancelled", async () => {
        const { file } = song();
        const onProgress = vi.fn();
        await prepare(file, { onProgress });
        expect(onProgress.mock.calls).toEqual([[0, 3], [1, 3], [2, 3], [3, 3]]);
        await store.remove((await store.list()).saves[0]!.version.version_id);

        const cancel = new AbortController();
        await expect(prepare(file, { signal: cancel.signal, onProgress: () => cancel.abort() })).rejects.toThrow("aborted");
        expect((await store.list()).saves).toEqual([]);
        expect(storedFiles()).toEqual([]);
    });
});

describe("sendSave", () => {
    it("uploads what is missing, once each, and creates the version", async () => {
        const { file, project } = song();
        const { save } = await prepare(file);
        // Changed since: the version is still the project that was saved.
        writeFileSync(file, "changed");
        rmSync(join(root, "Packs"), { recursive: true });
        const server = fakeServer();
        const onProgress = vi.fn();
        expect((await sendSave(save, { api: server, store, onProgress })).id).toBe(save.version.version_id);
        expect([...server.files.values()].toSorted()).toEqual(["hat", "kick", project.toString("latin1")].toSorted());
        expect(server.createVersion).toHaveBeenCalledExactlyOnceWith(save.branch_id, save.version);
        expect(onProgress.mock.calls).toEqual([[0, 3], [1, 3], [2, 3], [3, 3]]);

        // The next save only sends what changed.
        add("Song/lead.wav", "lead");
        add("Song/Song.flp", project);
        await sendSave((await prepare(file)).save, { api: server, store });
        expect(server.uploadFile).toHaveBeenCalledTimes(4);
    });

    it("keeps the save when it fails, and goes on from there", async () => {
        const { save } = await prepare(song().file);
        const server = fakeServer();
        const works = server.uploadFile.getMockImplementation()!;
        server.uploadFile.mockImplementationOnce(works).mockRejectedValueOnce(networkError(null));
        await expect(sendSave(save, { api: server, store })).rejects.toMatchObject({ kind: "network" });
        expect(server.createVersion).not.toHaveBeenCalled();

        const reopened = new SaveStore(join(root, "saves"));
        const [kept] = (await reopened.list()).saves;
        await sendSave(kept!, { api: server, store: reopened });
        expect(server.uploadFile).toHaveBeenCalledTimes(4);
        expect([...server.versions.keys()]).toEqual([save.version.version_id]);
    });

    it("uploads again what the server dropped, but no other file", async () => {
        const { save } = await prepare(song().file);
        const server = fakeServer();
        const dropped = save.version.manifest.assets[0]!.sha256;
        server.createVersion.mockRejectedValueOnce(new ApiError("missing_files", "", { missing: [dropped, "f".repeat(64)] }));
        await sendSave(save, { api: server, store });
        expect(server.uploadFile.mock.calls.at(-1)?.[1]).toBe(dropped);
        expect(server.uploadFile).toHaveBeenCalledTimes(4);
        expect(server.createVersion).toHaveBeenCalledTimes(2);
    });

    it("keeps a save refused as outdated, or cancelled", async () => {
        const { save } = await prepare(song().file);
        const server = fakeServer();
        server.createVersion.mockRejectedValueOnce(new ApiError("outdated_save", "", {}));
        await expect(sendSave(save, { api: server, store })).rejects.toMatchObject({ name: "BranchRefused", cause: { kind: "outdated_save" } });
        await expect(sendSave(save, { api: server, store, signal: AbortSignal.abort() })).rejects.toThrow("aborted");
        expect((await store.list()).saves).toHaveLength(1);
        expect(existsSync(store.fileOf(save.version.manifest.assets[0]!.sha256))).toBe(true);
    });
});
