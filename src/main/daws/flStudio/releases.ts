// The releases of FL Studio on this computer. A project saved with a later one may not open, or lose what is new.
import { readdir } from "node:fs/promises";
import { join } from "node:path";

/** Each has its own folder: "FL Studio 21" then "FL Studio 2024" on Windows, "FL Studio 2024.app" on macOS. */
const INSTALLED = /^FL Studio (\d{2}|20\d{2})(?:\.app)?$/i;
/** Named after the year from this one on: 24.1 is FL Studio 2024. */
const FIRST_YEAR = 24;

const nameOf = (release: number) => `FL Studio ${release >= FIRST_YEAR ? 2000 + release : release}`;

export async function newerRelease(savedWith: string, applications: readonly string[]): Promise<{ saved: string; here: string } | null> {
    // On Windows, in its maker's folder.
    const folders = applications.flatMap((folder) => [folder, join(folder, "Image-Line")]);
    const names = (await Promise.all(folders.map((folder) => readdir(folder).catch(() => [])))).flat();
    const installed = names.flatMap((name) => INSTALLED.exec(name)?.[1] ?? []).map((release) => Number(release) % 2000);
    const saved = Number(/^\d+/.exec(savedWith)?.[0]);
    const here = Math.max(...installed);
    return installed.length > 0 && saved > here ? { saved: nameOf(saved), here: nameOf(here) } : null;
}
