import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, sep } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { DAWS, dawFor, openProject, projectExtensions } from ".";

const MAIN = join(__dirname, "..");
const BACKEND_DAWS = join(__dirname, "../../../stemhub/backend/src/stemhub/daws");

describe("the DAWs", () => {
    it("are told apart by their project files", () => {
        expect(dawFor("/a/Song.flp")?.name).toBe("FL Studio");
        expect(dawFor("C:\\a\\SONG.FLP")?.name).toBe("FL Studio");
        expect(dawFor("/a/Song.als")?.name).toBe("Ableton Live");
        for (const other of ["/a/Song.wav", "/a/flp", "/a/.flp", "/a/._Song.flp"]) expect(dawFor(other)).toBeNull();
        expect(projectExtensions()).toEqual([".flp", ".als"]);
    });

    it("have the backend's names", () => {
        const backend = ["fl_studio/__init__.py", "ableton_live.py"].map((file) => readFileSync(join(BACKEND_DAWS, file), "utf8")).join();
        for (const { name } of DAWS) expect(backend).toContain(`name="${name}"`);
    });

    it("say where projects usually are, and which folders they fill by themselves", () => {
        const flStudio = dawFor("Song.flp")!;
        expect(flStudio.defaultFolders("/me/Documents")).toEqual([join("/me/Documents", "Image-Line", "FL Studio", "Projects")]);
        expect(flStudio.backupFolders).toEqual(["backup"]);
        expect(dawFor("Song.als")!.samples).toBeNull();
    });

    it("are named nowhere else in the app core", () => {
        const files = readdirSync(MAIN, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !basename(file).startsWith("test") && !file.startsWith(`daws${sep}`));
        expect(files.length).toBeGreaterThan(5);
        const naming = files.filter((file) => /fl.?studio|ableton|\.flp|\.als\b|image-line/i.test(readFileSync(join(MAIN, file), "utf8")));
        expect(naming.map((file) => relative(".", file))).toEqual([]);
    });
});

describe("openProject", () => {
    it("opens a project file in its DAW", async () => {
        const openPath = vi.fn(async () => "");
        await openProject("/a/Song.flp", openPath);
        expect(openPath).toHaveBeenCalledWith("/a/Song.flp");
    });

    it("says what to do when the DAW doesn't open", async () => {
        await expect(openProject("/a/Song.flp", async () => "No application")).rejects.toThrow(/FL Studio.*installé/);
    });

    it("opens nothing else", async () => {
        const openPath = vi.fn(async () => "");
        await expect(openProject("/a/setup.command", openPath)).rejects.toThrow("ne peut pas ouvrir ce fichier");
        const folder = join(mkdtempSync(join(tmpdir(), "stemhub-daws-")), "Song.flp");
        mkdirSync(folder);
        await expect(openProject(folder, openPath)).rejects.toThrow("ne peut pas ouvrir ce fichier");
        rmSync(dirname(folder), { recursive: true });
        expect(openPath).not.toHaveBeenCalled();
    });
});

describe("the names of new versions", () => {
    it.each([
        ["MyProj_2", { base: "MyProj", number: 2 }],
        ["My_Proj_13", { base: "My_Proj", number: 13 }],
        ["MyProj", null],
        ["MyProj_02", null],
        ["_2", null],
        ["Beat_140", null],
    ])("reads the name FL Studio gives a new version: %s", (name, expected) => expect(dawFor("Song.flp")!.newVersionName!(name)).toEqual(expected));
});
