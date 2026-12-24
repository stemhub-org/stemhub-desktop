// Whether each project file is where it was.
import { stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { driveName, driveOf, Drives } from "../files/drives";
import { RESTORED_COPY_MARKER } from "../files/folderFiles";

export interface Presence {
    isThere: boolean;
    /** The drive it was on, when that one isn't there or doesn't answer. */
    drive: string | null;
    /** In a folder a version was restored to. */
    isRestored: boolean;
}

const exists = (path: string): Promise<boolean> => stat(path).then(() => true, () => false);

async function look(file: string): Promise<Presence> {
    if (await exists(file)) return { isThere: true, drive: null, isRestored: await exists(join(dirname(file), RESTORED_COPY_MARKER)) };
    return { isThere: false, drive: (await exists(driveOf(file))) ? null : driveName(file), isRestored: false };
}

/** Looks for the files, one after the other on each drive. */
export async function presenceOf(files: readonly string[], drives: Drives): Promise<ReadonlyMap<string, Presence>> {
    const found = new Map<string, Presence>();
    await Promise.all(
        [...Map.groupBy(files, (file) => driveOf(file)).values()].map(async (onDrive) => {
            for (const file of onDrive) found.set(file, (await drives.ask(file, () => look(file))) ?? { isThere: false, drive: driveName(file), isRestored: false });
        }),
    );
    return found;
}
