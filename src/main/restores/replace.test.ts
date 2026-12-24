import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canReplace, readVersionFiles, replaceFile, type ReplaceOptions } from ".";
import type { Version } from "../api/schemas";
import { dawFor } from "../daws";
import { samplePathsIn } from "../daws/flStudio/samplePaths";
import { projectWith } from "../daws/flStudio/testProject";
import { planSamples } from "./placeSamples";
import { serverWith, sha, VERSION_ID } from "./testVersion";

const disk = vi.hoisted(() => ({ free: Infinity, renameFailures: 0, code: "EPERM", only: "" }));
vi.mock("node:fs/promises", async (original) => {
    const real = await original<typeof import("node:fs/promises")>();
    const statfs = async () => ({ bavail: disk.free, bsize: 1 });
    const rename: typeof real.rename = async (from, to) => {
        if (String(to).endsWith(disk.only) && disk.renameFailures-- > 0) throw Object.assign(new Error("refused"), { code: disk.code });
        return real.rename(from, to);
    };
    return { ...real, statfs, rename, default: { ...real, statfs, rename } };
});

let root: string;
let file: string;
const add = (path: string, content: string | Uint8Array) => {
    const added = join(root, path);
    mkdirSync(dirname(added), { recursive: true });
    writeFileSync(added, content);
    return added;
};
const text = (...path: string[]) => readFileSync(join(root, "Song", ...path), "utf8");
/** Everything in the project's folder. */
const all = () => readdirSync(join(root, "Song"), { recursive: true }).map((path) => String(path).replaceAll("\\", "/")).toSorted();
const samplesOf = () => samplePathsIn(readFileSync(file)).map(({ path }) => path);
const put = vi.fn<ReplaceOptions["replace"]>();
const replace = (api: ReturnType<typeof serverWith>, more: Partial<ReplaceOptions> = {}) =>
    replaceFile({ projectId: "p", versionId: VERSION_ID, file }, { api, documents: join(root, "Documents"), retryDelays: [0], replace: put, ...more });
const uses = (...paths: (string | null)[]) => paths.map((path, index) => ({ id: `s${index}`, name: "kick.wav", path }));

beforeEach(() => {
    root = realpathSync.native(mkdtempSync(join(tmpdir(), "stemhub-replace-")));
    file = add("Song/Song_2.flp", "V12");
    put.mockReset().mockImplementation((go) => go(async () => undefined));
});
afterEach(() => {
    Object.assign(disk, { free: Infinity, renameFailures: 0, code: "EPERM", only: "" });
    rmSync(root, { recursive: true, force: true });
});

describe("replaceFile", () => {
    it("makes the project's file the version, and adds nothing", async () => {
        chmodSync(file, 0o600);
        const onProgress = vi.fn();
        const restored = await replace(serverWith("V7", {}, []), { onProgress });
        expect(text("Song_2.flp")).toBe("V7");
        expect(all()).toEqual(["Song_2.flp"]);
        expect(restored).toMatchObject({ folder: null, projectFile: file, projectSha256: sha("V7") });
        expect(put).toHaveBeenCalledExactlyOnceWith(expect.any(Function), restored);
        expect(onProgress.mock.calls).toEqual([[0, 1], [1, 1]]);
        if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
    });

    it("only changes the file once everything is ready", async () => {
        put.mockImplementation(async (go) => {
            expect(text("Song_2.flp")).toBe("V12");
            expect(text("Drums", "kick.wav")).toBe("kick");
            await go(async () => undefined);
        });
        await replace(serverWith(projectWith("/gone/kick.wav"), { "Drums/kick.wav": "kick" }, uses("Drums/kick.wav")));
        expect(all()).toEqual(["Drums", "Drums/kick.wav", "Song_2.flp"]);
    });

    it("leaves everything as it was when it can't be done", async () => {
        const api = () => serverWith(projectWith("/gone/kick.wav"), { "New/Drums/kick.wav": "kick" }, uses("New/Drums/kick.wav"));
        put.mockRejectedValueOnce(new Error("not on StemHub"));
        await expect(replace(api())).rejects.toThrow("not on StemHub");
        const cancel = new AbortController();
        await expect(replace(api(), { signal: cancel.signal, onProgress: (done) => done === 2 && cancel.abort() })).rejects.toThrow("aborted");
        const damaged = api();
        damaged.files.set(sha("kick"), Buffer.from("kicx"));
        await expect(replace(damaged)).rejects.toMatchObject({ kind: "damaged_file" });
        disk.free = 1;
        await expect(replace(api())).rejects.toMatchObject({ kind: "disk_full" });
        disk.free = Infinity;
        Object.assign(disk, { renameFailures: Infinity, only: "Song_2.flp" });
        await expect(replace(api())).rejects.toMatchObject({ kind: "file_in_use", message: expect.stringContaining("n’a pas changé") });
        expect(text("Song_2.flp")).toBe("V12");
        expect(all()).toEqual(["Song_2.flp"]);
    }, 15_000);

    it("waits for a program that is reading the file, and checks again before each try", async () => {
        Object.assign(disk, { renameFailures: 2, only: "Song_2.flp" });
        const check = vi.fn(async () => undefined);
        put.mockImplementation((go) => go(check));
        await replace(serverWith("V7", {}, []));
        expect(text("Song_2.flp")).toBe("V7");
        expect(check).toHaveBeenCalledTimes(3);
    });

    it("can be cancelled until the file changes", async () => {
        const cancel = new AbortController();
        put.mockImplementation((go) => go(async () => cancel.abort()));
        await expect(replace(serverWith("V7", {}, []), { signal: cancel.signal })).rejects.toThrow("aborted");
        expect(text("Song_2.flp")).toBe("V12");
    });

    it.skipIf(process.platform === "win32")("follows a link to the file", async () => {
        const real = add("Elsewhere/Song.flp", "V12");
        file = join(root, "Song", "Link.flp");
        symlinkSync(real, file);
        await replace(serverWith("V7", {}, []));
        expect(lstatSync(file).isSymbolicLink()).toBe(true);
        expect(readFileSync(real, "utf8")).toBe("V7");
        expect(readdirSync(dirname(real))).toEqual(["Song.flp"]);
    });

    it("isn't for a project that is a folder, or of another DAW", async () => {
        const api = serverWith("V7", {}, []);
        const { manifest_json } = await api.getVersion();
        const of = (more: object) => readVersionFiles({ ...(manifest_json as object), ...more });
        expect(canReplace(of({}), "/a/Any.FLP")).toBe(true);
        expect(canReplace(of({}), "/a/Any.als")).toBe(false);
        expect(canReplace(of({ main_path: "Song.logicx", project_files: [{ sha256: sha("a"), size_bytes: 1, path: "Song.logicx/ProjectData" }] }), "/a/Song.logicx")).toBe(false);
        file = add("Song/Song.als", "V12");
        await expect(replace(api)).rejects.toMatchObject({ kind: "no_files" });
        expect(readFileSync(file, "utf8")).toBe("V12");
    });
});

describe("the samples of a version put in the project's file", () => {
    it("aren't brought when the project finds them", async () => {
        const mine = add("Packs/kick.wav", "kick");
        const api = serverWith(projectWith(mine, "/gone/hat.wav"), { "Samples/Collected/kick.wav": "kick", "hat.wav": "hat", "unused.wav": "unused" }, [...uses("Samples/Collected/kick.wav"), { id: "s1", name: "hat.wav", path: "hat.wav" }]);
        add("Song/Drums/hat.wav", "hat");
        expect(await replace(api)).toMatchObject({ missing: [], uncorrected: [] });
        expect(all()).toEqual(["Drums", "Drums/hat.wav", "Song_2.flp"]);
        expect(samplesOf()).toEqual([mine, "/gone/hat.wav"]);
        expect(api.downloadFile).toHaveBeenCalledOnce();
    });

    it("never replace the user's: a changed one stays, and the project opens the version's", async () => {
        const mine = add("Song/kick.wav", "changed since");
        add("Song/kick 2.wav", "another");
        const api = () => serverWith(projectWith(mine), { "kick.wav": "kick" }, uses("kick.wav"));
        for (let times = 0; times < 2; times += 1) {
            expect(await replace(api())).toMatchObject({ missing: [], uncorrected: [] });
            expect([text("kick.wav"), text("kick 2.wav"), text("kick 3.wav")]).toEqual(["changed since", "another", "kick"]);
            expect(samplesOf()).toEqual([join(root, "Song", "kick 3.wav")]);
        }
        // Restored again, it is there already.
        expect(all()).toEqual(["Song_2.flp", "kick 2.wav", "kick 3.wav", "kick.wav"]);
    });

    it("are taken from this computer, and used twice brought once", async () => {
        add("Song/Old/renamed.wav", "kick");
        const api = serverWith(projectWith("/gone/a/kick.wav", "/gone/b/kick.wav"), { "kick.wav": "kick" }, uses("kick.wav", "kick.wav"));
        await replace(api);
        expect(api.downloadFile).toHaveBeenCalledOnce();
        expect(all()).toEqual(["Old", "Old/renamed.wav", "Song_2.flp", "kick.wav"]);
    });

    it("are only samples, whoever made the version", async () => {
        const names = [".zshenv", ".hidden/kick.wav", "run.command"];
        const api = serverWith(projectWith("/gone/kick.wav", "/gone/kick.wav", "/gone/kick.wav"), Object.fromEntries(names.map((name) => [name, name])), uses(...names));
        expect(await replace(api)).toMatchObject({ uncorrected: ["kick.wav"] });
        expect(all()).toEqual(["Song_2.flp"]);
        // Whatever the DAW says it uses. A format only the DAW knows is fine.
        const plan = async (name: string) => {
            const { manifest_json } = await serverWith("V7", { [name]: name }, []).getVersion();
            const contents = { dawVersion: null, samples: [{ id: "s0", name, inPlugin: false, state: "missing" as const }] };
            return planSamples({ folder: join(root, "Song"), daw: dawFor(file), files: readVersionFiles(manifest_json), contents, kept: new Map([["s0", name]]) });
        };
        for (const name of ["evil.dll", "other.flp", "autorun.inf"]) expect(await plan(name)).toMatchObject({ samples: [], unsure: [name] });
        expect(await plan("loop.rx2")).toMatchObject({ samples: [{ path: "loop.rx2" }], unsure: [] });
        const unread = serverWith("from the future", { ".zshenv": "a", "run.command": "b", "kick.wav": "kick" }, []);
        await replace(unread);
        expect(all()).toEqual(["Song_2.flp", "kick.wav"]);
    });

    it("are brought beside a project the app can't read, except where another file is", async () => {
        add("Song/snare.wav", "changed since");
        add("Song/hat.wav", "hat");
        const api = serverWith("from the future", { "Drums/kick.wav": "kick", "snare.wav": "snare", "hat.wav": "hat" }, []);
        expect(await replace(api)).toMatchObject({ uncorrected: ["snare.wav"], unread: expect.any(String) });
        expect([text("Drums", "kick.wav"), text("snare.wav"), text("hat.wav")]).toEqual(["kick", "changed since", "hat"]);
        expect(text("Song_2.flp")).toBe("from the future");
        expect(all()).toHaveLength(5);
    });

    it("go through a folder that is on another disk", async () => {
        Object.assign(disk, { renameFailures: 1, code: "EXDEV", only: "kick.wav" });
        await replace(serverWith(projectWith("/gone/kick.wav"), { "kick.wav": "kick" }, uses("kick.wav")));
        expect(text("kick.wav")).toBe("kick");
    });

    it("never replace one that appears meanwhile", async () => {
        const api = serverWith(projectWith("/gone/kick.wav"), { "kick.wav": "kick" }, uses("kick.wav"));
        await expect(replace(api, { onProgress: (done) => done === 2 && add("Song/kick.wav", "just saved") })).rejects.toMatchObject({ code: "EEXIST" });
        expect([text("kick.wav"), text("Song_2.flp")]).toEqual(["just saved", "V12"]);
    });

    it("are told when missing", async () => {
        expect(await replace(serverWith(projectWith("/gone/kick.wav"), {}, uses(null)))).toMatchObject({ missing: ["kick.wav"] });
        expect(existsSync(join(root, "Song", "kick.wav"))).toBe(false);
    });

    it("are those of the plugin's versions too", async () => {
        const api = serverWith(projectWith("/gone/kick.wav"), { "Drums/kick.wav": "kick" });
        api.getVersion.mockResolvedValue({ id: VERSION_ID, manifest_json: (await api.getVersion()).manifest_json } as Version);
        await replace(api);
        expect(text("Drums", "kick.wav")).toBe("kick");
    });
});
