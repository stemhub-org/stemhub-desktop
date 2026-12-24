// The drives files are on: one can be unplugged, or slow to answer.
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/** How long a drive has to answer before the others go on without it. */
const ANSWER_MS = 3_000;

type PathRules = Pick<typeof path, "parse">;

/** The drive or network share a path is on, from the path alone. */
export const driveOf = (file: string, rules: PathRules = path): string => /^\/Volumes\/[^/]+/.exec(file)?.[0] ?? rules.parse(file).root;

/** What the user calls it: "SSD Music" on macOS, "D:" on Windows. null: the computer's own disk. */
export function driveName(file: string, rules: PathRules = path): string | null {
    const drive = driveOf(file, rules);
    return drive === "/" ? null : drive.replace(/^\/Volumes\//, "").replace(/[\\/]+$/, "");
}

/** Asks drives about their files, one question at a time for each: a question holds a thread, and Node only has four for all files. */
export class Drives {
    /** The last question to each drive, until it is answered. */
    private readonly asked = new Map<string, Promise<unknown>>();
    /** Those that let a question wait too long, until they answer it. */
    private readonly silent = new Set<string>();

    constructor(private readonly answerMs = ANSWER_MS) {}

    /** null if the drive doesn't answer. */
    async ask<T>(file: string, question: () => Promise<T>): Promise<T | null> {
        const drive = driveOf(file);
        if (this.silent.has(drive)) return null;
        const answer = (this.asked.get(drive) ?? Promise.resolve()).then(() => (this.silent.has(drive) ? null : question()));
        const isOver = answer.then(() => undefined, () => undefined).then(() => {
            if (this.asked.get(drive) === isOver) this.asked.delete(drive);
        });
        this.asked.set(drive, isOver);
        const late = Symbol("late");
        const first = await Promise.race([answer, sleep(this.answerMs, late, { ref: false })]);
        if (first !== late) return first as T | null;
        this.silent.add(drive);
        void isOver.then(() => this.silent.delete(drive));
        return null;
    }
}
