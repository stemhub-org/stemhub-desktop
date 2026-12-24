// @vitest-environment node
import { chmodSync, closeSync, mkdirSync, mkdtempSync, openSync, renameSync, rmSync, symlinkSync, truncateSync, utimesSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectWatcher, type WatcherOptions } from "./projectWatcher";

const QUIET = 150;
let root: string;
let projects: string;
let watcher: ProjectWatcher;
const onSaved = vi.fn();
const onSaving = vi.fn();
const onUnsaved = vi.fn();
const write = (path: string, content = "project") => {
    const file = join(projects, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    return file;
};
const start = async (more: Partial<WatcherOptions> = {}) => {
    watcher?.close();
    watcher = new ProjectWatcher({ trees: () => [projects], onSaved, onSaving, onUnsaved, patience: { quietMs: QUIET, pollMs: 20, lockedMs: 400 }, checkMs: 60, settleMs: 100, ...more });
    await watcher.check();
};
const saved = () => onSaved.mock.calls.map(([file]) => file as string);
const expectSaved = (...files: string[]) => vi.waitFor(() => expect(saved()).toEqual(files), 10_000);
/** Long enough for anything still to come. */
const settle = () => sleep(QUIET * 4);

beforeEach(async () => {
    // Under a link on macOS (/var): the paths told must be the ones asked for.
    root = mkdtempSync(join(tmpdir(), "stemhub-watch-"));
    projects = join(root, "Projects");
    mkdirSync(projects);
    for (const mock of [onSaved, onSaving, onUnsaved]) mock.mockReset();
});
afterEach(() => {
    watcher.close();
    rmSync(root, { recursive: true, force: true });
});

// A busy computer can take seconds to signal a change.
describe("ProjectWatcher", { timeout: 30_000 }, () => {
    it("tells each save of a project, once", async () => {
        await start();
        const file = write("Song/Song.flp", "one");
        await expectSaved(file);
        writeFileSync(file, "two");
        await expectSaved(file, file);
        const live = write("Set/Set.als");
        await expectSaved(file, file, live);
        await settle();
        expect(onSaved).toHaveBeenCalledTimes(3);
    });

    it("tells of a save before it is sure to be over, once", async () => {
        await start({ patience: { quietMs: 1_000, pollMs: 20, lockedMs: 400 } });
        const file = write("Song.flp", "one");
        await vi.waitFor(() => expect(onSaving).toHaveBeenCalledExactlyOnceWith(file, expect.any(Number)), 10_000);
        expect(onSaved).not.toHaveBeenCalled();
        // The DAW wasn't done.
        writeFileSync(file, "one, longer");
        await expectSaved(file);
        expect(onSaving).toHaveBeenCalledOnce();
        expect(onUnsaved).not.toHaveBeenCalled();
    });

    it("takes back a save told too early", async () => {
        await start({ patience: { quietMs: 600, pollMs: 20, lockedMs: 400 } });
        const file = write("Song.flp", "one");
        await vi.waitFor(() => expect(onSaving).toHaveBeenCalled(), 10_000);
        rmSync(file);
        await vi.waitFor(() => expect(onUnsaved).toHaveBeenCalledExactlyOnceWith(file), 10_000);
        expect(onSaved).not.toHaveBeenCalled();
    });

    it("waits for a slow save to end", async () => {
        await start();
        const file = join(projects, "Song.flp");
        const handle = openSync(file, "w");
        // Short pauses: a busy computer makes them longer.
        for (let part = 0; part < 20; part += 1) {
            writeSync(handle, "part");
            await sleep(QUIET / 5);
            expect(onSaved).not.toHaveBeenCalled();
        }
        closeSync(handle);
        await expectSaved(file);
        await settle();
        expect(onSaved).toHaveBeenCalledOnce();
    });

    it("sees a project replaced by another file, or emptied first, as one save", async () => {
        const file = write("Song.flp");
        await start({ since: Date.now() + 2_500 });
        const later = new Date(Date.now() + 10_000);
        const partial = write("Song.tmp", "new");
        utimesSync(partial, later, later);
        rmSync(file);
        await sleep(QUIET / 3);
        renameSync(partial, file);
        await expectSaved(file);
        truncateSync(file);
        await sleep(QUIET / 3);
        writeFileSync(file, "newer");
        utimesSync(file, later, new Date(later.getTime() + 5_000));
        await expectSaved(file, file);
    });

    it("leaves out other files, the DAW's own backups and hidden folders", async () => {
        await start();
        for (const path of ["Song.wav", "Backup/Song (autosaved).flp", "Song/backup/Song.als", ".Song.partial-1/Song.flp", "._Song.flp", "Song.flp.tmp"]) write(path);
        write("Empty.flp", "");
        rmSync(write("Gone.flp"));
        mkdirSync(join(projects, "Folder.flp"));
        await settle();
        expect(saved()).toEqual([]);
    });

    it("doesn't take an old project copied here, or a changed attribute, for a save", async () => {
        const old = join(root, "Old.flp");
        writeFileSync(old, "old");
        const yesterday = new Date(Date.now() - 86_400_000);
        utimesSync(old, yesterday, yesterday);
        await start();
        renameSync(old, join(projects, "Old.flp"));
        await settle();
        expect(saved()).toEqual([]);
        expect(onSaving).not.toHaveBeenCalled();
        // Not copied: on Windows, a copy keeps the date.
        write("New.flp");
        await expectSaved(join(projects, "New.flp"));
        chmodSync(join(projects, "New.flp"), 0o600);
        await settle();
        expect(onSaved).toHaveBeenCalledOnce();
    });

    it("finds what was saved while it wasn't watching", async () => {
        const before = Date.now();
        const file = write("Deep/er/Song.flp");
        const old = write("Old.flp");
        utimesSync(old, new Date(before - 60_000), new Date(before - 60_000));
        await start({ since: before });
        await expectSaved(file);
    });

    it("starts watching a folder once it exists, and again after it was replaced", async () => {
        rmSync(projects, { recursive: true });
        await start();
        const first = write("Song.flp");
        await expectSaved(first);
        rmSync(projects, { recursive: true });
        await sleep(100);
        const second = write("Other.flp");
        await expectSaved(first, second);
        writeFileSync(second, "again");
        await expectSaved(first, second, second);
    });

    it("follows the list of folders", async () => {
        const other = join(root, "Other");
        mkdirSync(join(projects, "Inside"));
        mkdirSync(other);
        let folders = [projects, join(projects, "Inside"), projects];
        await start({ trees: () => folders, checkMs: 60_000 });
        const inside = write("Inside/Song.flp");
        await expectSaved(inside);
        folders = [other];
        await watcher.check();
        write("Unwatched.flp");
        const file = join(other, "Song.flp");
        writeFileSync(file, "other");
        await expectSaved(inside, file);
    });

    it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("waits for a file another program holds, and leaves it alone after a while", async () => {
        await start();
        const held = write("Held.flp");
        chmodSync(held, 0o000);
        await sleep(QUIET * 1.5);
        expect(saved()).toEqual([]);
        chmodSync(held, 0o600);
        await expectSaved(held);
        chmodSync(write("Locked.flp"), 0o000);
        await sleep(800);
        expect(saved()).toEqual([held]);
    });

    it("watches the folder of a known project alone, unless it is in a watched one", async () => {
        const desktop = join(root, "Desktop");
        mkdirSync(join(desktop, "Other"), { recursive: true });
        mkdirSync(join(projects, "Song"));
        await start({ folders: () => [desktop, join(projects, "Song")] });
        const file = join(desktop, "Song.flp");
        writeFileSync(join(desktop, "Other", "Unknown.flp"), "unknown");
        writeFileSync(file, "known");
        await expectSaved(file);
        const inside = write("Song/Song.flp");
        await expectSaved(file, inside);
        await settle();
        expect(onSaved).toHaveBeenCalledTimes(2);
    });

    it.skipIf(process.platform === "win32")("watches a known project's folder behind a link", async () => {
        const drive = join(root, "Drive");
        mkdirSync(drive);
        symlinkSync(drive, join(projects, "Link"));
        await start({ folders: () => [join(projects, "Link")] });
        const file = write("Link/Song.flp");
        await expectSaved(file);
    });

    it("finds the projects of a folder moved here", async () => {
        await start();
        const moved = join(root, "Moved");
        mkdirSync(moved);
        writeFileSync(join(moved, "Song.flp"), "saved elsewhere");
        renameSync(moved, join(projects, "Moved"));
        await expectSaved(join(projects, "Moved", "Song.flp"));
    });

    it("notices a save whatever its date, once it knows the project", async () => {
        const old = new Date(Date.now() - 86_400_000);
        const file = write("Song.flp", "old");
        utimesSync(file, old, old);
        await start();
        await settle();
        const partial = write("Song.tmp", "new, by a drive that is behind");
        utimesSync(partial, old, old);
        renameSync(partial, file);
        await expectSaved(file);
    });

    it("goes on with the others when a folder is something else", async () => {
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const file = join(root, "file");
        writeFileSync(file, "not a folder");
        await start({ trees: () => [file, projects] });
        const song = write("Song.flp");
        await expectSaved(song);
        expect(logged).not.toHaveBeenCalled();
        logged.mockRestore();
    });

    it("goes on after a listener that fails, and stops when closed", async () => {
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        await start();
        onSaved.mockImplementationOnce(() => {
            throw new Error("bug");
        });
        const [first, second] = [write("One.flp"), join(projects, "Two.flp")];
        await expectSaved(first);
        writeFileSync(second, "two");
        await expectSaved(first, second);
        expect(logged).toHaveBeenCalledOnce();
        logged.mockRestore();
        writeFileSync(second, "three");
        await sleep(40);
        watcher.close();
        writeFileSync(first, "late");
        await settle();
        expect(onSaved).toHaveBeenCalledTimes(2);
    });
});
