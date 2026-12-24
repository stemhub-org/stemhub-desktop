// @vitest-environment node
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, parse, posix, win32 } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { folderLabel, WatchedFolders } from "./watchedFolders";

let home: string;
let usual: string;
const open = () => WatchedFolders.open(join(home, "app", "folders.json"), { home, usual: [{ path: usual, dawName: "Some DAW" }] });
const folder = (name: string) => {
    const path = join(home, name);
    mkdirSync(path, { recursive: true });
    return path;
};
beforeEach(() => {
    home = realpathSync.native(mkdtempSync(join(tmpdir(), "stemhub-folders-")));
    usual = join(home, "Documents", "DAW", "Projects");
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe("WatchedFolders", () => {
    it("adds the user's to the DAWs' usual ones, after a restart too", async () => {
        const folders = await open();
        expect(folders.list()).toEqual([{ path: usual, dawName: "Some DAW", isOn: true }]);
        await folders.add(folder("Music"));
        await folders.add(folder("Beats"));
        await folders.remove(join(home, "music"));
        expect((await open()).list()).toEqual([{ path: usual, dawName: "Some DAW", isOn: true }, { path: join(home, "Beats"), dawName: null, isOn: true }]);
    });

    it("leaves a usual one out until the user adds it again", async () => {
        const folders = await open();
        await folders.remove(usual);
        await folders.remove(usual);
        const again = await open();
        expect(again.list()).toEqual([{ path: usual, dawName: "Some DAW", isOn: false }]);
        expect(again.paths()).toEqual([]);
        await again.turnOn(folder("Elsewhere"));
        expect(again.paths()).toEqual([]);
        await again.turnOn(usual);
        expect((await open()).paths()).toEqual([usual]);
        await again.remove(usual);
        await again.add(folder("Documents/DAW/Projects"));
        expect((await open()).list()).toEqual([{ path: usual, dawName: "Some DAW", isOn: true }]);
    });

    it("never says it leaves out a usual one that another folder holds", async () => {
        const folders = await open();
        await folders.remove(usual);
        await folders.add(folder("Documents"));
        expect(folders.list()[0]).toMatchObject({ path: usual, isOn: true });
        await expect(folders.remove(usual)).rejects.toThrow("Documents");
        await folders.remove(join(home, "Documents"));
        await folders.remove(usual);
        expect(folders.paths()).toEqual([]);
    });

    it("refuses what isn't a folder for projects, or is followed already", async () => {
        const folders = await open();
        await folders.add(folder("Music"));
        await expect(folders.add(join(home, "nowhere"))).rejects.toThrow("ne peut pas ouvrir");
        for (const wide of [home, dirname(home), parse(home).root, ...(process.platform === "darwin" ? ["/Volumes"] : [])]) await expect(folders.add(wide)).rejects.toThrow("trop de choses");
        for (const known of [folder("Music"), folder("Music/Old"), folder("Documents/DAW/Projects/Song")]) await expect(folders.add(known)).rejects.toThrow("déjà");
        // One around it is fine.
        await folders.add(folder("Documents"));
        expect(folders.paths()).toContain(join(home, "Documents"));
    });

    it("has a limit", async () => {
        const folders = await open();
        for (let count = 0; count < 50; count += 1) await folders.add(folder(`f${count}`));
        await expect(folders.add(folder("one more"))).rejects.toThrow("50");
    });

    it("goes on without a record it can't read or write", async () => {
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        writeFileSync(join(home, "app"), "a file");
        const folders = await open();
        await folders.add(folder("Music"));
        expect(folders.paths()).toEqual([usual, join(home, "Music")]);
        expect(logged).toHaveBeenCalled();
    });
});

it.each([
    ["/Users/me/Music/Projects", "/Users/me", posix, "~/Music/Projects"],
    ["/Volumes/SSD/Beats", "/Users/me", posix, "/Volumes/SSD/Beats"],
    ["C:\\Users\\me\\Music\\Projects", "C:\\Users\\me", win32, "Music\\Projects"],
    ["D:\\Beats", "C:\\Users\\me", win32, "D:\\Beats"],
])("shows %s shortened", (path, from, rules, label) => expect(folderLabel(path, from, rules)).toBe(label));
