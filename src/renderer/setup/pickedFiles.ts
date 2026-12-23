// Which of the files found go to StemHub now.
import type { FoundFile } from "../../shared/projects";

/** Enough to start with, without uploading years of work. */
const PICKED_AT_FIRST = 10;

/** What the user ticked or not, by file. */
export type Ticks = Readonly<Record<string, boolean>>;

export const isPickable = ({ kind }: FoundFile): boolean => kind !== "known";

/** The files that are ticked: as the user left them, or else the last saved. */
export function pickedOf(found: readonly FoundFile[], ticks: Ticks): ReadonlySet<string> {
    const files = found.filter(isPickable).map(({ file }) => file);
    return new Set(files.filter((file, index) => ticks[file] ?? index < PICKED_AT_FIRST));
}
