// The project files the user asked to have on StemHub, though they were saved before the app was there.
// Kept until they are: at the next start, nothing else would tell of them.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { codeOf } from "../files/disk";
import { pathKey } from "../files/manifest";

const wantedSchema = z.object({
    file: z.string().min(1),
    /** When the DAW saved it, in milliseconds. */
    savedAt: z.number(),
    /** The user who asked: it is never for the next one. */
    account: z.guid(),
});
const recordSchema = z.object({ format: z.literal(1), files: z.array(wantedSchema) });

export type WantedFile = z.infer<typeof wantedSchema>;

export class WantedFiles {
    private lastWrite: Promise<void> = Promise.resolve();

    private constructor(
        private readonly record: string,
        private files: readonly WantedFile[],
    ) {}

    static async open(record: string): Promise<WantedFiles> {
        return new WantedFiles(record, await read(record));
    }

    /** In the order they were asked. */
    list(): readonly WantedFile[] {
        return this.files;
    }

    add(files: readonly Omit<WantedFile, "account">[], account: string): Promise<void> {
        const keys = new Set(files.map(({ file }) => pathKey(file)));
        return this.keep([...this.files.filter(({ file }) => !keys.has(pathKey(file))), ...files.map((file) => ({ ...file, account }))]);
    }

    /** `account`: only if this user asked. null: whoever did. */
    async remove(file: string, account: string | null): Promise<void> {
        const others = this.files.filter((wanted) => pathKey(wanted.file) !== pathKey(file) || (account !== null && wanted.account !== account));
        if (others.length < this.files.length) await this.keep(others);
    }

    /** Whether another user asked for it. */
    isOthers(file: string, account: string | null): boolean {
        return this.files.some((wanted) => wanted.account !== account && pathKey(wanted.file) === pathKey(file));
    }

    private keep(files: readonly WantedFile[]): Promise<void> {
        this.files = files;
        this.lastWrite = this.lastWrite.then(async () => {
            await mkdir(dirname(this.record), { recursive: true });
            await writeFile(`${this.record}.part`, JSON.stringify({ format: 1, files }), { mode: 0o600, flush: true });
            await rename(`${this.record}.part`, this.record);
        }).catch((error: unknown) => console.error("Couldn't record the files wanted on StemHub:", error));
        return this.lastWrite;
    }
}

async function read(record: string): Promise<readonly WantedFile[]> {
    try {
        return recordSchema.parse(JSON.parse(await readFile(record, "utf8"))).files;
    } catch (error) {
        if (codeOf(error) !== "ENOENT") console.error("Couldn't read the files wanted on StemHub:", error);
        return [];
    }
}
