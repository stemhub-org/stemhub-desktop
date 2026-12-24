// The folder a version is restored to: always a new one, and only there once it is complete.
import { randomBytes } from "node:crypto";
import { lstat, mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { codeOf, isDiskFull, isInUse } from "../files/disk";
import { PARTIAL_COPY_MARKER, RESTORED_COPY_MARKER } from "../files/folderFiles";
import { safeSegment } from "../files/safePaths";
import { RestoreError } from "./errors";

const MAX_NAME_LENGTH = 100;
const PARTIAL_NAME = /^\..+\.partial-[0-9a-f]{8}$/;
/** No restore lasts that long: this one was cut by a crash. */
const ABANDONED_AFTER_MS = 24 * 60 * 60 * 1000;
const RENAME_TRIES = 10;

/** The folders of the restores going on, partial and final. */
const active = new Set<string>();

export const exists = (path: string) =>
    lstat(path).then(
        () => true,
        (error: unknown) => {
            if (codeOf(error) === "ENOENT") return false;
            throw error;
        },
    );

/** "Night Drive (V11)": the project's name, and which version it is if that is known. */
export function folderName(projectName: string, label: string | null = null): string {
    // Not hidden: a DAW may not look for samples there.
    const name = safeSegment(projectName.slice(0, MAX_NAME_LENGTH).replace(/\p{Surrogate}/gu, "").replace(/^[. ]+/, "").trim() || "Project");
    return label === null ? name : `${name} (${label})`;
}

/** An earlier restore may hold the user's changes: never reused. */
export async function freeFolder(parent: string, name: string): Promise<string> {
    let folder = join(parent, name);
    for (let copy = 2; (await exists(folder)) || active.has(folder); copy += 1) folder = join(parent, `${name} (${copy})`);
    return folder;
}

export class NewFolder {
    private constructor(
        /** Where the files are written, hidden. */
        readonly partial: string,
        /** Where they will be, once complete. */
        readonly final: string,
        private readonly versionId: string,
    ) {}

    static async create(parent: string, name: string, versionId: string): Promise<NewFolder> {
        try {
            await mkdir(parent, { recursive: true });
            await deleteAbandoned(parent);
            const final = await freeFolder(parent, name);
            const folder = new NewFolder(join(parent, `.${name}.partial-${randomBytes(4).toString("hex")}`), final, versionId);
            active.add(folder.partial).add(folder.final);
            await folder.start();
            return folder;
        } catch (cause) {
            throw isDiskFull(cause) ? cause : unwritable(parent, cause);
        }
    }

    private async start(): Promise<void> {
        try {
            await mkdir(this.partial);
            await writeFile(join(this.partial, PARTIAL_COPY_MARKER), "");
        } catch (error) {
            await this.discard();
            throw error;
        }
    }

    /** Gives the folder its name, all its files being there. */
    async complete(): Promise<void> {
        // Marks a project of its own, which a save from a folder around it leaves out.
        await writeFile(join(this.partial, RESTORED_COPY_MARKER), this.versionId, { flush: true });
        if (await exists(this.final)) throw new RestoreError("folder_taken", `${this.final} est apparu pendant la restauration. Réessaie.`);
        await renameOnceFree(this.partial, this.final, { refused: (cause) => unwritable(this.final, cause) });
        this.end();
        // Last, so that a crash never leaves a partial folder that isn't known as one.
        await rm(join(this.final, PARTIAL_COPY_MARKER), { force: true }).catch((error: unknown) => console.error("Couldn't delete a marker:", error));
    }

    /** Deletes what was written. */
    async discard(): Promise<void> {
        this.end();
        await rm(this.partial, { recursive: true, force: true, maxRetries: 3 }).catch(async (error: unknown) => {
            console.error("Couldn't delete an unfinished restore:", error);
            // The marker may be deleted already: with it, a later restore tries again.
            await writeFile(join(this.partial, PARTIAL_COPY_MARKER), "").catch(() => undefined);
        });
    }

    private end(): void {
        active.delete(this.partial);
        active.delete(this.final);
    }
}

const unwritable = (folder: string, cause: unknown) => new RestoreError("folder_unwritable", `StemHub ne peut pas écrire dans ${folder}.`, { cause });

/** Windows refuses while an antivirus is reading the new files. */
export async function renameOnceFree(from: string, to: string, { refused, beforeEach }: { refused: (cause: unknown) => Error; beforeEach?: () => Promise<void> }): Promise<void> {
    for (let attempt = 1; ; attempt += 1) {
        await beforeEach?.();
        try {
            return await rename(from, to);
        } catch (error) {
            if (!isInUse(error) || attempt === RENAME_TRIES) throw refused(error);
            await sleep(attempt * 100);
        }
    }
}

/** Frees the space taken by restores that a crash cut short. */
async function deleteAbandoned(parent: string): Promise<void> {
    for (const name of await readdir(parent)) {
        if (!PARTIAL_NAME.test(name)) continue;
        const folder = join(parent, name);
        if (active.has(folder)) continue;
        const marker = await stat(join(folder, PARTIAL_COPY_MARKER)).catch(() => null);
        if (marker === null || Date.now() - marker.mtimeMs < ABANDONED_AFTER_MS) continue;
        await rm(folder, { recursive: true, force: true }).catch((error: unknown) => console.error("Couldn't delete an abandoned restore:", error));
    }
}
