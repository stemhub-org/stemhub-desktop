import { ApiError } from "../api/errors";
import { RestoreError } from "../restores";
import { SaveError } from "../saves";
import { FolderRefused } from "./watchedFolders";

/** What the user can't do, and why: to show as it is. */
export class Refused extends Error {}

const EXPECTED = [ApiError, SaveError, RestoreError, FolderRefused, Refused];

/** What to tell the user of a failure. `what` is for the log, when it wasn't expected. */
export function problemOf(error: unknown, what: string): string {
    if (EXPECTED.some((kind) => error instanceof kind)) return (error as Error).message;
    console.error(`Couldn't ${what}:`, error);
    return "Un problème est survenu. Réessaie.";
}
