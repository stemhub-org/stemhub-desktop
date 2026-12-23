// The folders where every project saved gets versions: the DAWs' usual ones, and those the user added.
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path, { dirname, resolve } from "node:path";
import { z } from "zod";
import { codeOf } from "../files/disk";
import { isInside } from "../files/folderFiles";
import { pathKey } from "../files/manifest";

const recordSchema = z.object({ format: z.literal(1), folders: z.array(z.string().min(1)) });

/** No use in more, and each is watched. */
const MAX_FOLDERS = 50;

/** Where macOS shows the other disks. */
const MAC_DISKS = "/Volumes";

interface Places {
    /** The user's own folder. */
    home: string;
    /** The DAWs' usual folders. They may not exist. */
    usual: readonly string[];
}

export class FolderRefused extends Error {
    constructor(message: string) {
        super(message);
        this.name = "FolderRefused";
    }
}

const isSame = (a: string, b: string) => pathKey(resolve(a)) === pathKey(resolve(b));

export class WatchedFolders {
    private lastWrite: Promise<void> = Promise.resolve();

    private constructor(
        private readonly record: string,
        private readonly places: Places,
        private added: readonly string[],
    ) {}

    static async open(record: string, places: Places): Promise<WatchedFolders> {
        return new WatchedFolders(record, places, await read(record));
    }

    /** The usual ones first. */
    list(): readonly { path: string; isAdded: boolean }[] {
        return [...this.places.usual.map((folder) => ({ path: folder, isAdded: false })), ...this.added.map((folder) => ({ path: folder, isAdded: true }))];
    }

    paths(): readonly string[] {
        return this.list().map((folder) => folder.path);
    }

    /** Fails with FolderRefused when it isn't one for projects. */
    async add(chosen: string): Promise<void> {
        const folder = resolve(chosen);
        const isFolder = await stat(folder).then((stats) => stats.isDirectory(), () => false);
        if (!isFolder) throw new FolderRefused("StemHub can't open this folder.");
        // The user's whole folder, or whole disks: every project of every app and backup in it.
        const isDisk = dirname(folder) === folder || folder === MAC_DISKS || dirname(folder) === MAC_DISKS;
        if (isInside(this.places.home, folder) || isDisk) throw new FolderRefused("This folder holds too much. Choose the one your projects are in.");
        if (this.paths().some((other) => isInside(folder, other) || isSame(folder, other))) throw new FolderRefused("StemHub already follows this folder.");
        if (this.added.length >= MAX_FOLDERS) throw new FolderRefused(`StemHub follows ${MAX_FOLDERS} folders at most. Remove one first.`);
        await this.keep([...this.added, folder]);
    }

    /** The projects already known in it are still followed. */
    remove(folder: string): Promise<void> {
        return this.keep(this.added.filter((other) => !isSame(other, folder)));
    }

    private keep(folders: readonly string[]): Promise<void> {
        this.added = folders;
        this.lastWrite = this.lastWrite.then(async () => {
            await mkdir(dirname(this.record), { recursive: true });
            await writeFile(`${this.record}.part`, JSON.stringify({ format: 1, folders }), { mode: 0o600, flush: true });
            await rename(`${this.record}.part`, this.record);
        }).catch((error: unknown) => console.error("Couldn't record the folders to follow:", error));
        return this.lastWrite;
    }
}

async function read(record: string): Promise<readonly string[]> {
    try {
        return recordSchema.parse(JSON.parse(await readFile(record, "utf8"))).folders;
    } catch (error) {
        if (codeOf(error) !== "ENOENT") console.error("Couldn't read the folders to follow:", error);
        return [];
    }
}

/** A folder's path, shortened to show: "~/Music/Projects" on macOS, "Music\Projects" on Windows. */
export function folderLabel(folder: string, home: string, rules: Pick<typeof path, "relative" | "isAbsolute" | "sep"> = path): string {
    const way = rules.relative(home, folder);
    if (way === "" || way.startsWith("..") || rules.isAbsolute(way)) return folder;
    return rules.sep === "/" ? `~/${way}` : way;
}
