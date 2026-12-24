// Which files of a watched folder are projects someone saves.
import type { BigIntStats } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { dirname, join, sep } from "node:path";
import { dawFor } from "../daws";

/** A folder with more than this isn't one for projects: no use in reading a whole disk. */
const MAX_ENTRIES = 100_000;

/** What a file looks like from outside: the same `id` means nobody wrote in it. */
export interface FileState {
    id: string;
    modifiedMs: number;
}

export const stateFrom = ({ size, mtimeNs, ino }: BigIntStats): FileState => ({
    id: `${size}:${mtimeNs}:${ino}`,
    modifiedMs: Number(mtimeNs / 1_000_000n),
});

/** `path` is from the watched folder. What a DAW saves by itself, and hidden folders (such as a restore going on), don't count. */
export function isProjectSaved(path: string): boolean {
    const daw = dawFor(path);
    if (daw === null) return false;
    const folders = dirname(path).split(sep).filter((folder) => folder !== ".");
    return folders.every((folder) => !folder.startsWith(".") && !daw.backupFolders.includes(folder.toLowerCase()));
}

/** The projects in a folder, with full paths. Links aren't followed: the system doesn't signal what is behind them. */
export async function projectsIn(root: string, subfolders: boolean, signal: AbortSignal): Promise<ReadonlyMap<string, FileState>> {
    const found = new Map<string, FileState>();
    const folders = [""];
    let entryCount = 0;
    for (let folder = folders.pop(); folder !== undefined && !signal.aborted && entryCount < MAX_ENTRIES; folder = folders.pop()) {
        // A folder that can't be read, or gone since, holds nothing to notice.
        const entries = await readdir(join(root, folder), { withFileTypes: true }).catch(() => []);
        entryCount += entries.length;
        for (const entry of entries) {
            const path = join(folder, entry.name);
            if (subfolders && entry.isDirectory() && !entry.name.startsWith(".")) folders.push(path);
            if (!entry.isFile() || !isProjectSaved(path)) continue;
            const state = await stat(join(root, path), { bigint: true }).then(stateFrom, () => null);
            if (state !== null) found.set(join(root, path), state);
        }
    }
    return found;
}
