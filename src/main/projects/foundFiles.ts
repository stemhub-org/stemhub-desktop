// The project files already in the folders to follow: at the first launch, the user picks those to have on StemHub.
import { basename } from "node:path";
import { MAX_FOUND, type FoundFile } from "../../shared/projects";
import type { Project } from "../api/schemas";
import { namesFor } from "../autosave";
import type { Drives } from "../files/drives";
import { pathKey } from "../files/manifest";
import { projectsIn } from "../watch";
import type { WorkingCopy } from "../workingCopies";

export interface Found {
    file: string;
    watchedIn: string;
    savedAt: number;
}

/** Each once, the last saved first. */
export async function lookForProjects(folders: readonly string[], drives: Drives): Promise<readonly Found[]> {
    const byFile = new Map<string, Found>();
    // One after the other: a disk that is asked everything at once answers too late.
    for (const watchedIn of folders) {
        // A drive that doesn't answer in time holds nothing to show.
        const files = await drives.ask(watchedIn, () => projectsIn(watchedIn, true, AbortSignal.timeout(LOOK_MS)));
        for (const [file, { modifiedMs }] of files ?? []) if (!byFile.has(pathKey(file))) byFile.set(pathKey(file), { file, watchedIn, savedAt: modifiedMs });
    }
    return [...byFile.values()].toSorted((a, b) => b.savedAt - a.savedAt).slice(0, MAX_FOUND);
}

/** A big folder is told as far as it was read. */
const LOOK_MS = 2_500;

/** What is known of a file found. null: it is another user's. */
export function describeFound({ file, watchedIn }: Found, copy: WorkingCopy | null, account: string, projects: readonly Project[]): FoundFile | null {
    const shown = { file, name: basename(file), watchedIn };
    if (copy !== null) return copy.account === account ? { ...shown, kind: "known", projectName: projects.find(({ id }) => id === copy.project_id)?.name ?? null } : null;
    const names = namesFor(file);
    const alike = projects.find(({ name }) => names.has(pathKey(name.trim())));
    return alike ? { ...shown, kind: "alike", projectName: alike.name } : { ...shown, kind: "new", projectName: null };
}
