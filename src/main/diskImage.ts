// macOS: the app opened from its .dmg, or from Downloads (macOS then runs a hidden, read-only
// copy). It would be gone with the image: links, opening with the computer and updates need it
// in the Applications folder.
import { accessSync, constants } from "node:fs";
import type { App } from "electron";

interface Options {
    app: Pick<App, "isPackaged" | "moveToApplicationsFolder">;
    platform: NodeJS.Platform;
    executable: string;
    /** An app on an external drive can stay there. */
    isReadOnly?(path: string): boolean;
    /** Whether the user agrees. */
    ask(): boolean;
}

function isReadOnly(path: string): boolean {
    try {
        accessSync(path, constants.W_OK);
        return false;
    } catch {
        return true;
    }
}

/** Whether the app is now starting again from the Applications folder. */
export function leaveDiskImage({ app, platform, executable, isReadOnly: isLocked = isReadOnly, ask }: Options): boolean {
    const isTemporary = (executable.startsWith("/Volumes/") && isLocked(executable)) || executable.includes("/AppTranslocation/");
    if (platform !== "darwin" || !app.isPackaged || !isTemporary || !ask()) return false;
    try {
        return app.moveToApplicationsFolder();
    } catch (error) {
        console.error("Couldn't move the app to the Applications folder:", error);
        return false;
    }
}
