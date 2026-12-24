// Which version each project file of this computer holds: what a save of it
// builds on, whether it changed since, and where the save goes.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import { codeOf } from "./files/disk";
import { pathKey } from "./files/manifest";

/** What a file holds once a version is put in it. */
const heldSchema = z.object({
    branch_id: z.guid(),
    version_id: z.guid(),
    sha256: z.string().nullable(),
    missing_samples: z.array(z.string()).optional(),
    stopped: z.boolean().optional(),
});

const workingCopySchema = z.object({
    /** The project file. It may be missing, on a drive that isn't plugged in. */
    file: z.string().min(1),
    /** The user who linked it. */
    account: z.guid(),
    project_id: z.guid(),
    branch_id: z.guid(),
    /** The version it was last saved to, or restored from. null: none yet. */
    version_id: z.guid().nullable(),
    /** The file's contents then. null: not known, so it counts as changed. */
    sha256: z.string().nullable(),
    /** The samples from outside its folder that the user agreed to upload. */
    approved_outside: z.array(z.string()),
    /** The user wants no more versions of it. Kept, or the file would be taken for a new one. */
    stopped: z.boolean().optional(),
    /** Brought back just to listen to it, or to take a part from it: no versions are made of it, whatever becomes of the project. */
    listen_only: z.boolean().optional(),
    /** The samples the DAW may not find since the version was brought here. Gone with the next save, which tells its own. */
    missing_samples: z.array(z.string()).optional(),
    /** The branch its saves were meant for, which had later versions: they go on another (`name`) since. Until the user has seen it. */
    split_from: z.object({ branch_id: z.guid(), branch_name: z.string(), name: z.string() }).optional(),
    /** What the file is about to hold, while another version is put in it: a crash can come before that is recorded. */
    replacing: heldSchema.optional(),
});

const recordSchema = z.object({
    format: z.literal(1),
    files: z.array(workingCopySchema),
    /** Those the user took off the list: the plugin's record would bring them back. */
    removed: z.array(z.string()).default([]),
});

export type WorkingCopy = z.infer<typeof workingCopySchema>;
export type Held = z.infer<typeof heldSchema>;
type Recorded = Pick<z.infer<typeof recordSchema>, "files" | "removed">;

/** Whether the saves of this file become versions. */
export const isFollowed = ({ stopped, listen_only }: WorkingCopy): boolean => !stopped && !listen_only;

/** Whether the user wants no more versions of this project. Those just to listen to don't tell. */
export function isProjectStopped(copies: readonly WorkingCopy[], projectId: string): boolean {
    const working = copies.filter((copy) => copy.project_id === projectId && !copy.listen_only);
    return working.length > 0 && working.every(({ stopped }) => stopped);
}

/** Enough for every project someone works on: those recorded first drop out. */
const MAX_COPIES = 1000;

const keyOf = (file: string) => pathKey(resolve(file));

export class WorkingCopies {
    private lastWrite: Promise<void> = Promise.resolve();
    private nextWrite: Promise<void> | null = null;

    private constructor(
        private readonly record: string,
        private copies: readonly WorkingCopy[],
        private removed: readonly string[],
    ) {}

    static async open(record: string): Promise<WorkingCopies> {
        const { files, removed } = await read(record);
        return new WorkingCopies(record, files, removed);
    }

    find(file: string): WorkingCopy | null {
        return this.copies.find((copy) => keyOf(copy.file) === keyOf(file)) ?? null;
    }

    /** The last recorded first. */
    list(): readonly WorkingCopy[] {
        return this.copies;
    }

    /** Replaces what was known of this file. */
    set(copy: WorkingCopy): Promise<void> {
        const others = this.copies.filter(({ file }) => keyOf(file) !== keyOf(copy.file));
        return this.keep([copy, ...others].slice(0, MAX_COPIES));
    }

    /** Adds a file after the others, unless it is known already. */
    async add(copy: WorkingCopy): Promise<void> {
        if (this.find(copy.file) === null) await this.keep([...this.copies, copy].slice(0, MAX_COPIES));
    }

    /** The user's file is now there: what was known of it goes with it, unless that file is known by itself. */
    move(from: string, to: string): Promise<void> {
        if (keyOf(from) !== keyOf(to) && this.find(to)) return this.keep(this.copies.filter(({ file }) => keyOf(file) !== keyOf(from)));
        return this.update((copy) => (keyOf(copy.file) === keyOf(from) ? { ...copy, file: to } : copy));
    }

    update(change: (copy: WorkingCopy) => WorkingCopy): Promise<void> {
        return this.keep(this.copies.map(change));
    }

    /** The app no longer knows these files, which stay as they are. */
    remove(isRemoved: (copy: WorkingCopy) => boolean): Promise<void> {
        const gone = this.copies.filter(isRemoved).map(({ file }) => file);
        this.removed = [...new Set([...gone, ...this.removed])].slice(0, MAX_COPIES);
        return this.keep(this.copies.filter((copy) => !isRemoved(copy)));
    }

    /** Whether the user took this file off the list. */
    wasRemoved(file: string): boolean {
        return this.removed.some((other) => keyOf(other) === keyOf(file));
    }

    /** True at once for the app; on the disk when it ends. */
    private keep(copies: readonly WorkingCopy[]): Promise<void> {
        this.copies = copies;
        // Changes made while a write waits its turn go with it.
        this.nextWrite ??= this.lastWrite.then(() => {
            this.nextWrite = null;
            return this.write({ files: this.copies, removed: this.removed });
        }).catch((error: unknown) => {
            // The app goes on: at the next start, the queue finds again what the saves waiting tell.
            console.error("Couldn't record the working copies:", error);
        });
        this.lastWrite = this.nextWrite;
        return this.nextWrite;
    }

    private async write(recorded: { files: readonly WorkingCopy[]; removed: readonly string[] }): Promise<void> {
        await mkdir(dirname(this.record), { recursive: true });
        await writeFile(`${this.record}.part`, JSON.stringify({ format: 1, ...recorded }), { mode: 0o600, flush: true });
        await rename(`${this.record}.part`, this.record);
    }
}

const NOTHING: Recorded = { files: [], removed: [] };

async function read(record: string): Promise<Recorded> {
    const text = await readFile(record, "utf8").catch((error: unknown) => {
        if (codeOf(error) === "ENOENT") return null;
        // It may be fine: never replaced by an empty one.
        throw error;
    });
    if (text === null) return NOTHING;
    try {
        return recordSchema.parse(JSON.parse(text));
    } catch (error) {
        console.error("Couldn't read the working copies:", error);
        // Kept aside rather than overwritten.
        await rename(record, `${record}.unreadable`);
        return NOTHING;
    }
}
