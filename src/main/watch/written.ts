// Waits for a program to be done writing a file. The system only tells when a
// write starts and ends, and nothing in between: the file itself has to be looked at.
import { open, stat } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { isInUse } from "../files/disk";
import { stateFrom, type FileState } from "./projectFiles";

export interface Patience {
    /** How long a file must stay the same. */
    quietMs: number;
    pollMs: number;
    /** After this long without being able to open the file, it is left alone. */
    lockedMs: number;
}

/** Resolves once the file stays the same: null if it is gone, empty or can't be opened.
 * `wasTouched` says whether the system signalled the file since the last call.
 * `onPaused` is told each time it was the same twice in a row: most likely written, but not surely. */
export async function whenWritten(file: string, wasTouched: () => boolean, patience: Patience, signal: AbortSignal, onPaused?: (state: FileState) => void): Promise<FileState | null> {
    let last: string | null = null;
    // Not the clock's time, which can be set back.
    let quietSince = performance.now();
    let openedAt = quietSince;
    while (!signal.aborted) {
        const state = await stateOf(file);
        const now = performance.now();
        const id = typeof state === "string" ? state : state.id;
        if (wasTouched() || id !== last) quietSince = now;
        else if (typeof state !== "string") onPaused?.(state);
        last = id;
        // Windows: the DAW, an antivirus or a sync program still holds it.
        if (state !== "locked") openedAt = now;
        else if (now - openedAt >= patience.lockedMs) return null;
        if (state !== "locked" && now - quietSince >= patience.quietMs) return state === "nothing" ? null : state;
        await sleep(patience.pollMs, undefined, { signal }).catch(() => undefined);
    }
    return null;
}

async function stateOf(file: string): Promise<FileState | "nothing" | "locked"> {
    try {
        const stats = await stat(file, { bigint: true });
        // Being replaced: some programs empty or delete the file first.
        if (stats.size === 0n || !stats.isFile()) return "nothing";
        await (await open(file, "r")).close();
        return stateFrom(stats);
    } catch (error) {
        return isInUse(error) ? "locked" : "nothing";
    }
}
