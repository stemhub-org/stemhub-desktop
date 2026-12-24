// @vitest-environment node
// What the system can do with its signals: lose them, not tell which file, or stop.
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { driveOf } from "../files/drives";
import { ProjectWatcher, type WatcherOptions } from "./projectWatcher";

type Listener = (event: string, path: string | null) => void;
const watch = vi.hoisted(() => vi.fn());
const answers = vi.hoisted(() => ({ hung: "" }));
vi.mock("node:fs", async (original) => ({ ...(await original<object>()), watch }));
vi.mock("node:fs/promises", async (original) => {
    const real = await original<typeof import("node:fs/promises")>();
    const stat = (path: string, options: object) => (answers.hung !== "" && path.startsWith(answers.hung) ? new Promise(() => undefined) : real.stat(path, options));
    return { ...real, stat };
});

let root: string;
let song: string;
let watcher: ProjectWatcher;
let signal: Listener;
let system: EventEmitter & { close: () => void };
const onSaved = vi.fn();
const start = async (more: Partial<WatcherOptions> = {}) => {
    watcher = new ProjectWatcher({ trees: () => [root], onSaved, patience: { quietMs: 40, pollMs: 10, lockedMs: 400 }, checkMs: 60_000, lookMs: 60_000, settleMs: 20, ...more });
    await watcher.check();
    // The first look, before anything is saved.
    await sleep(100);
};
const expectSaved = () => vi.waitFor(() => expect(onSaved.mock.calls).toEqual([[song, expect.any(Number)]]), 5000);

beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "stemhub-signals-"));
    song = join(root, "Song.flp");
    onSaved.mockReset();
    answers.hung = "";
    watch.mockReset().mockImplementation((_folder: string, _options: object, listener: Listener) => {
        signal = listener;
        system = Object.assign(new EventEmitter(), { close: vi.fn() });
        return system;
    });
});
afterEach(() => {
    watcher.close();
    rmSync(root, { recursive: true, force: true });
});

describe("the system's signals", () => {
    it("finds a save that was never signalled", async () => {
        await start({ lookMs: 100 });
        writeFileSync(song, "project");
        await expectSaved();
        await sleep(300);
        expect(onSaved).toHaveBeenCalledOnce();
    });

    it("tells of a known project it finds, however old", async () => {
        const old = new Date(Date.now() - 86_400_000);
        for (const file of [song, join(root, "Unknown.flp")]) {
            writeFileSync(file, "project");
            utimesSync(file, old, old);
        }
        await start({ isKnown: (file) => file === song, lookMs: 50 });
        await expectSaved();
        await sleep(200);
        expect(onSaved).toHaveBeenCalledOnce();
    });

    it("looks through the folder when too much changed at once", async () => {
        await start();
        writeFileSync(song, "project");
        for (let i = 0; i < 100; i += 1) signal("rename", null);
        await expectSaved();
    });

    it("looks through it for a folder moved in, not for each change in one", async () => {
        await start();
        mkdirSync(join(root, "Folder"));
        writeFileSync(song, "project");
        signal("change", "Folder");
        await sleep(150);
        expect(onSaved).not.toHaveBeenCalled();
        signal("rename", "Folder");
        await expectSaved();
    });

    it("watches again a folder the system stopped watching", async () => {
        await start();
        const stopped = system;
        stopped.emit("error", Object.assign(new Error("unplugged"), { code: "EPERM" }));
        expect(stopped.close).toHaveBeenCalled();
        writeFileSync(song, "project");
        await watcher.check();
        expect(watch).toHaveBeenCalledTimes(2);
        await expectSaved();
    });

    it("says once that a folder can't be watched, and tries again", async () => {
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        watch.mockImplementation(() => {
            throw Object.assign(new Error("too many"), { code: "EMFILE" });
        });
        await start();
        await watcher.check();
        await watcher.check();
        expect(watch.mock.calls.length).toBeGreaterThan(1);
        expect(logged).toHaveBeenCalledOnce();
        logged.mockRestore();
    });

    it("notices a save after the computer's clock was set back", async () => {
        await start({ since: Date.now() + 3_600_000 });
        writeFileSync(song, "project");
        signal("change", "Song.flp");
        await expectSaved();
    });

    it("looks through the folders again after one is added", async () => {
        const other = join(root, "..", `${basename(root)}-other`);
        mkdirSync(other);
        let folders: string[] = [];
        await start({ folders: () => folders });
        folders = [other];
        // Lost: macOS starts all its signals again for the new folder.
        writeFileSync(song, "project");
        await watcher.check();
        await expectSaved();
        rmSync(other, { recursive: true });
    });

    it.skipIf(process.platform === "win32")("goes on without a drive that doesn't answer", async () => {
        // On a path no other folder shares, as a network drive would be.
        answers.hung = "/Volumes/Unplugged NAS";
        await start({ trees: () => [], folders: () => ["/Volumes/Unplugged NAS/A", "/Volumes/Unplugged NAS/B", root] });
        expect(watch.mock.calls.map(([folder]) => folder as string)).toEqual([root]);
        const asked = performance.now();
        await watcher.check();
        expect(performance.now() - asked).toBeLessThan(1000);
    }, 10_000);

    it.each([
        ["/Volumes/NAS/Music/Song", "/Volumes/NAS"],
        ["/Users/me/Music", "/"],
    ])("knows the drive of %s", (folder, drive) => expect(driveOf(folder)).toBe(drive));
});
