// The folders where every project saved gets versions: the DAWs' usual ones, and those the user added.
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path, { dirname, resolve } from "node:path";
import { z } from "zod";
import { codeOf } from "../files/disk";
import { isInside } from "../files/folderFiles";
import { pathKey } from "../files/manifest";

const pathsSchema = z.array(z.string().min(1));
/** `off`: the usual ones the user doesn't want followed. */
const recordSchema = z.object({ format: z.literal(1), folders: pathsSchema, off: pathsSchema.default([]) });
type Chosen = Pick<z.infer<typeof recordSchema>, "folders" | "off">;

/** No use in more, and each is watched. */
const MAX_FOLDERS = 50;

/** Where macOS shows the other disks. */
const MAC_DISKS = "/Volumes";

interface Places {
    /** The user's own folder. */
    home: string;
    /** The DAWs' usual folders. They may not exist. */
    usual: readonly { path: string; dawName: string }[];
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
        private chosen: Chosen,
    ) {}

    static async open(record: string, places: Places): Promise<WatchedFolders> {
        return new WatchedFolders(record, places, await read(record));
    }

    /** The usual ones first, those the user left out too. `dawName`: whose usual one it is, or null if the user added it. */
    list(): readonly { path: string; dawName: string | null; isOn: boolean }[] {
        const { folders, off } = this.chosen;
        return [...this.places.usual.map((usual) => ({ ...usual, isOn: !off.some((other) => isSame(other, usual.path)) })), ...folders.map((folder) => ({ path: folder, dawName: null, isOn: true }))];
    }

    /** Those to follow. */
    paths(): readonly string[] {
        return this.list().filter(({ isOn }) => isOn).map((folder) => folder.path);
    }

    /** Fails with FolderRefused when it isn't one for projects. */
    async add(chosen: string): Promise<void> {
        const folder = resolve(chosen);
        const isFolder = await stat(folder).then((stats) => stats.isDirectory(), () => false);
        if (!isFolder) throw new FolderRefused("StemHub ne peut pas ouvrir ce dossier.");
        // The user's whole folder, or whole disks: every project of every app and backup in it.
        const isDisk = dirname(folder) === folder || folder === MAC_DISKS || dirname(folder) === MAC_DISKS;
        if (isInside(this.places.home, folder) || isDisk) throw new FolderRefused("Ce dossier contient trop de choses. Choisis celui où sont tes projets.");
        if (this.paths().some((other) => isInside(folder, other) || isSame(folder, other))) throw new FolderRefused("StemHub surveille déjà ce dossier.");
        // A usual one left out is followed again, by itself or with the folder it is in.
        const off = this.chosen.off.filter((other) => !isSame(other, folder) && !isInside(other, folder));
        if (this.places.usual.some((usual) => isSame(usual.path, folder))) return this.keep({ ...this.chosen, off });
        if (this.chosen.folders.length >= MAX_FOLDERS) throw new FolderRefused(`StemHub surveille ${MAX_FOLDERS} dossiers au maximum. Retires-en un d’abord.`);
        await this.keep({ folders: [...this.chosen.folders, folder], off });
    }

    /** Follows a usual one again. No other folder can be named so. */
    async turnOn(folder: string): Promise<void> {
        const off = this.chosen.off.filter((other) => !isSame(other, folder));
        if (off.length < this.chosen.off.length) await this.keep({ ...this.chosen, off });
    }

    /** The projects already known in it are still followed. */
    async remove(folder: string): Promise<void> {
        const { folders, off } = this.chosen;
        const usual = this.list().find(({ path: known, dawName, isOn }) => isOn && dawName !== null && isSame(known, folder));
        if (!usual) return this.keep({ folders: folders.filter((other) => !isSame(other, folder)), off });
        const around = folders.find((other) => isInside(usual.path, other));
        if (around) throw new FolderRefused(`Ce dossier est dans ${folderLabel(around, this.places.home)}, que StemHub surveille aussi. Retire d’abord celui-là.`);
        return this.keep({ folders, off: [...off, usual.path] });
    }

    private keep(chosen: Chosen): Promise<void> {
        this.chosen = chosen;
        this.lastWrite = this.lastWrite.then(async () => {
            await mkdir(dirname(this.record), { recursive: true });
            await writeFile(`${this.record}.part`, JSON.stringify({ format: 1, ...chosen }), { mode: 0o600, flush: true });
            await rename(`${this.record}.part`, this.record);
        }).catch((error: unknown) => console.error("Couldn't record the folders to follow:", error));
        return this.lastWrite;
    }
}

async function read(record: string): Promise<Chosen> {
    try {
        return recordSchema.parse(JSON.parse(await readFile(record, "utf8")));
    } catch (error) {
        if (codeOf(error) !== "ENOENT") console.error("Couldn't read the folders to follow:", error);
        return { folders: [], off: [] };
    }
}

/** A folder's path, shortened to show: "~/Music/Projects" on macOS, "Music\Projects" on Windows. */
export function folderLabel(folder: string, home: string, rules: Pick<typeof path, "relative" | "isAbsolute" | "sep"> = path): string {
    const way = rules.relative(home, folder);
    if (way === "" || way.startsWith("..") || rules.isAbsolute(way)) return folder;
    return rules.sep === "/" ? `~/${way}` : way;
}
