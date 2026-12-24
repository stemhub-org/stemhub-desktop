// Until when every save was dealt with: at its next start, the app looks at the
// projects saved after that, whether it was closed or stopped by a crash.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { codeOf } from "../files/disk";

const markSchema = z.object({ format: z.literal(1), seen_until: z.number() });

export class SeenMark {
    private lastWrite: Promise<void> = Promise.resolve();

    private constructor(
        private readonly file: string,
        /** In milliseconds. The first run starts from now: the projects already there aren't saves. */
        readonly atStart: number,
    ) {}

    static async open(file: string): Promise<SeenMark> {
        const known = await read(file);
        const mark = new SeenMark(file, known ?? Date.now());
        if (known === null) await mark.set(mark.atStart);
        return mark;
    }

    /** Failing to isn't serious: more is looked at again at the next start. */
    set(until: number): Promise<void> {
        this.lastWrite = this.lastWrite.then(async () => {
            await mkdir(dirname(this.file), { recursive: true });
            await writeFile(`${this.file}.part`, JSON.stringify({ format: 1, seen_until: until }), { mode: 0o600 });
            await rename(`${this.file}.part`, this.file);
        }).catch((error: unknown) => console.error("Couldn't record which saves were seen:", error));
        return this.lastWrite;
    }
}

async function read(file: string): Promise<number | null> {
    try {
        return markSchema.parse(JSON.parse(await readFile(file, "utf8"))).seen_until;
    } catch (error) {
        if (codeOf(error) !== "ENOENT") console.error("Couldn't read which saves were seen:", error);
        return null;
    }
}
