// The user's own folders. Windows lets them be moved, to a drive that is unplugged or a OneDrive
// that is gone: asking for one then fails, which must not stop the app from starting.
import { join } from "node:path";
import type { App } from "electron";

type Name = "desktop" | "documents" | "downloads" | "home" | "music";
/** Electron's app. */
interface Paths {
    getPath(name: Name): ReturnType<App["getPath"]>;
}

/** Without those the system can't find. */
export function foldersThere(app: Paths, names: readonly Name[]): readonly string[] {
    return names.flatMap((name) => {
        try {
            return [app.getPath(name)];
        } catch (error) {
            console.error(`Couldn't find the ${name} folder:`, error);
            return [];
        }
    });
}

export const documentsFolder = (app: Paths): string => foldersThere(app, ["documents"])[0] ?? join(app.getPath("home"), "Documents");
