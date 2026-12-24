// A project's branches as the website's arrangement shows them, with the versions only this computer has yet.
import type { HistoryLane, HistoryVersion } from "@/app/projects/history/components/ArrangementView";
import { branchDisplayName, MAIN_BRANCH } from "@/lib/branchName";
import type { Branch, OwnerSummary, VersionDiffHistoryEntry } from "@/types/project";
import type { LocalProjects, WaitingVersion } from "../../../shared/projects";

/** What StemHub would say of a version it doesn't have. */
export const NOT_SENT_YET = "Pas encore sur StemHub : ses changements s’afficheront une fois envoyée.";

export interface BranchHistory {
    branch: Branch;
    /** Newest first. undefined while it loads, or after an error. */
    entries?: readonly VersionDiffHistoryEntry[];
    error?: unknown;
    onRetry: () => void;
    hasOpenPullRequest: boolean;
}

/** Main on top, then the others in the order they were made. */
export const inOrder = (branches: readonly Branch[]): readonly Branch[] =>
    branches.toSorted((a, b) => Number(b.name === MAIN_BRANCH) - Number(a.name === MAIN_BRANCH) || a.created_at.localeCompare(b.created_at));

/** V1 is the first version saved on its branch. */
export function lanesOf(histories: readonly BranchHistory[], waiting: readonly WaitingVersion[], messages: LocalProjects["messages"], me: OwnerSummary | null): HistoryLane[] {
    // On any branch: an outdated save goes on one of its own.
    const sent = new Set(histories.flatMap(({ entries }) => entries?.map(({ version }) => version.id) ?? []));
    return histories.map(({ entries, ...lane }) => {
        if (!entries) return lane;
        const unsent = waiting.filter(({ branchId, versionId }) => branchId === lane.branch.id && !sent.has(versionId)).map((version) => entryOf(version, lane.branch.name, me));
        const all = [...unsent.toReversed(), ...entries].map((entry) => withMessage(entry, messages[entry.version.id]));
        return { ...lane, versions: all.map((entry, index) => ({ entry, label: `V${all.length - index}` })) };
    });
}

/** undefined: the message wasn't changed here. */
const withMessage = (entry: VersionDiffHistoryEntry, message: string | null | undefined): VersionDiffHistoryEntry =>
    message === undefined ? entry : { ...entry, version: { ...entry.version, message } };

/** StemHub compares the versions: it can't for one it doesn't have. */
const entryOf = (version: WaitingVersion, branchName: string, me: OwnerSummary | null): VersionDiffHistoryEntry => ({
    version: {
        id: version.versionId,
        message: version.message,
        created_at: version.savedAt,
        branch_name: branchName,
        author: me,
        source_daw: version.dawName,
        source_project_filename: version.fileName,
    },
    compared_to_version_id: null,
    status: "unsupported",
    status_message: NOT_SENT_YET,
    summary: null,
    changes: [],
});

export interface Selection {
    lane: HistoryLane;
    /** null: its branch has none, or they aren't known. */
    version: HistoryVersion | null;
}

/** The version a branch starts from. The website's type doesn't have it. */
type Started = Branch & { start_version_id?: string | null };
export const startOf = (branch: Started): string | null => branch.start_version_id ?? null;

/** The one to go on with on this branch: its last, or the one it starts from while it has none. */
export function lastOn(lanes: readonly HistoryLane[], { branch, versions }: HistoryLane): HistoryVersion | null {
    if (!versions) return null;
    const start = startOf(branch);
    return versions[0] ?? lanes.flatMap((lane) => lane.versions ?? []).find(({ entry }) => entry.version.id === start) ?? null;
}

/** Whether the version this branch starts from is on none of the project's branches: there is nothing to go on with. */
export const isStartGone = (lanes: readonly HistoryLane[], lane: HistoryLane): boolean =>
    lanes.every(({ versions }) => versions) && startOf(lane.branch) !== null && lastOn(lanes, lane) === null;

/** The one that can be replaced: every project starts with it. */
export const mainLaneOf = (lanes: readonly HistoryLane[]): HistoryLane | undefined => lanes.find(({ branch }) => branch.name === MAIN_BRANCH);

/** A version of main, as the API lists them. */
export interface MainVersion {
    id: string;
    /** The version it was made from, when main was replaced then. */
    merged_version_id: string | null;
}

/** All that this branch comes from: its versions, then those of the branch it starts from up to there, and so on. */
function originsOf(lanes: readonly HistoryLane[], { branch, versions = [] }: HistoryLane): ReadonlySet<string> {
    const start = startOf(branch);
    const own = versions.map(({ entry }) => entry.version.id);
    if (start === null) return new Set(own);
    const from = lanes.find((lane) => lane.branch.id !== branch.id && lane.versions?.some(({ entry }) => entry.version.id === start));
    if (!from) return new Set([...own, start]);
    const before = from.versions!.slice(from.versions!.findIndex(({ entry }) => entry.version.id === start));
    return new Set([...own, ...originsOf(lanes.filter((lane) => lane.branch.id !== branch.id), { ...from, versions: before })]);
}

/** How many of main's versions, newest first, this branch doesn't come from: what they changed isn't in it. null when it can't be told: it comes from none of them. */
export function savedSince(main: readonly MainVersion[], lanes: readonly HistoryLane[], lane: HistoryLane): number | null {
    const origins = originsOf(lanes, lane);
    const known = main.findIndex(({ id, merged_version_id: from }) => origins.has(id) || (from !== null && origins.has(from)));
    return known === -1 && main.length > 0 ? null : Math.max(known, 0);
}

/** The version asked for, or else the last one of the branch asked for, or else of the usual one. */
export function selectionOf(lanes: readonly HistoryLane[], asked: { versionId: string | null; branchId: string | null }, usualBranchId: string | null): Selection | null {
    for (const lane of lanes) {
        const version = lane.versions?.find(({ entry }) => entry.version.id === asked.versionId);
        if (version) return { lane, version };
    }
    const lane = lanes.find(({ branch }) => branch.id === asked.branchId) ?? lanes.find(({ branch }) => branch.id === usualBranchId) ?? lanes[0];
    return lane ? { lane, version: lane.versions?.[0] ?? null } : null;
}

/** "V3", and its branch when it isn't the one shown. */
export function labelOf(lanes: readonly HistoryLane[], versionId: string | null, shownBranchId?: string): string | null {
    for (const { branch, versions } of lanes) {
        const label = versions?.find(({ entry }) => entry.version.id === versionId)?.label;
        if (label) return branch.id === shownBranchId ? label : `${label} · ${branchDisplayName(branch.name)}`;
    }
    return null;
}
