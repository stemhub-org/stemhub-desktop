// Keeps a list of folders watched: they may not exist yet, or come and go with a drive.
import { watch, type FSWatcher } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join, parse, relative, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { codeOf } from "../files/disk";
import { isInside, realPathOf } from "../files/folderFiles";
import { pathKey } from "../files/manifest";

/** How long a drive has to answer before the others go on without it. */
const ANSWER_MS = 3_000;

export interface FolderWatchOptions {
    folders: () => readonly string[];
    subfolders: boolean;
    /** Something happened to this path, which is from the folder. */
    onPath: (folder: string, path: string) => void;
    /** Something happened in the folder, but the system doesn't tell what: it has to be looked through. */
    onUnknown: (folder: string) => void;
    /** Folders were added or dropped: on macOS, what is signalled at that moment can be lost for all of them. */
    onChange: () => void;
    /** Whether a folder is watched already, by another list. */
    isCovered?: (folder: string, real: string) => boolean;
}

interface Found {
    /** Which folder it is, null if there is none: another one can take its place under the same name. */
    id: string | null;
    /** Its path without links. */
    real: string;
}

interface Watched extends Found {
    watcher: FSWatcher;
}

export class FolderWatch {
    private readonly watched = new Map<string, Watched>();
    private readonly complained = new Set<string>();
    /** The drives that haven't answered yet. Each question to one holds a thread, and Node only has four for all files. */
    private readonly silent = new Set<string>();
    private checking: Promise<void> | null = null;
    private isClosed = false;

    constructor(private readonly options: FolderWatchOptions) {}

    /** Brings what is watched in line with the list and the disk. */
    check(): Promise<void> {
        this.checking ??= this.checkFolders().finally(() => {
            this.checking = null;
        });
        return this.checking;
    }

    /** Whether what happens in this folder is signalled here, by one other than `except`. Not through a link: the system doesn't follow them. */
    covers(folder: string, real: string, except?: string): boolean {
        return [...this.watched].some(
            ([outer, watched]) => outer !== except && isInside(folder, outer) && pathKey(join(watched.real, relative(outer, folder))) === pathKey(real),
        );
    }

    /** Has every folder looked through, whether or not something was signalled. */
    lookThrough(): void {
        for (const folder of this.watched.keys()) this.options.onUnknown(folder);
    }

    close(): void {
        this.isClosed = true;
        for (const folder of [...this.watched.keys()]) this.forget(folder);
    }

    private async checkFolders(): Promise<void> {
        const all = new Map(this.options.folders().map((folder) => [pathKey(resolve(folder)), resolve(folder)]));
        // The outer ones first: they cover the others.
        const folders = [...all.values()].toSorted((a, b) => a.length - b.length);
        for (const folder of [...this.watched.keys()]) if (!folders.includes(folder)) this.forget(folder);
        for (const folder of folders) {
            const found = await this.find(folder);
            if (this.isClosed) return;
            // Left as it is until its drive answers.
            if (found === null) continue;
            const { id, real } = found;
            const isCovered = (this.options.subfolders && this.covers(folder, real, folder)) || this.options.isCovered?.(folder, real);
            if (!isCovered && id !== null && this.watched.get(folder)?.id === id) continue;
            this.forget(folder);
            if (!isCovered && id !== null) this.watchFolder(folder, id, real);
        }
    }

    /** Null if its drive doesn't answer. */
    private async find(folder: string): Promise<Found | null> {
        const drive = driveOf(folder);
        if (this.silent.has(drive)) return null;
        this.silent.add(drive);
        const answer = idOf(folder)
            .then(async (id) => ({ id, real: await realPathOf(folder) }))
            .finally(() => this.silent.delete(drive));
        return Promise.race([answer, sleep(ANSWER_MS, null, { ref: false })]);
    }

    private watchFolder(folder: string, id: string, real: string): void {
        const { subfolders, onPath, onUnknown } = this.options;
        try {
            const watcher = watch(folder, { recursive: subfolders }, (event, path) => {
                // A folder moved here is signalled alone, without the files in it.
                if (path === null || (event === "rename" && subfolders && extname(path) === "")) onUnknown(folder);
                else onPath(folder, path);
            });
            // Watched again at the next check.
            watcher.on("error", () => this.forget(folder));
            this.watched.set(folder, { watcher, id, real });
        } catch (error) {
            if (codeOf(error) !== "ENOENT" && !this.complained.has(folder)) console.error(`Couldn't watch ${folder}:`, error);
            this.complained.add(folder);
            return;
        }
        this.options.onChange();
    }

    private forget(folder: string): void {
        const watched = this.watched.get(folder);
        if (!watched) return;
        watched.watcher.close();
        this.watched.delete(folder);
        if (!this.isClosed) this.options.onChange();
    }
}

/** The drive or network share a folder is on, from its path alone. */
export const driveOf = (folder: string): string => /^\/Volumes\/[^/]+/.exec(folder)?.[0] ?? parse(folder).root;

const idOf = (folder: string): Promise<string | null> =>
    stat(folder, { bigint: true }).then((stats) => (stats.isDirectory() ? `${stats.dev}:${stats.ino}` : null), () => null);
