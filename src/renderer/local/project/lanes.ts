// A project's branches as the website's arrangement shows them, with the versions only this computer has yet.
import type { HistoryLane, HistoryVersion } from "@/app/projects/history/components/ArrangementView";
import type { Branch, OwnerSummary, VersionDiffHistoryEntry } from "@/types/project";
import type { LocalProjects, WaitingVersion } from "../../../shared/projects";

const MAIN = "main";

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
    branches.toSorted((a, b) => Number(b.name === MAIN) - Number(a.name === MAIN) || a.created_at.localeCompare(b.created_at));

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
    status_message: "Not on StemHub yet: its changes show once it is.",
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

/** The one to go on with on this branch: its last, or the one it starts from while it has none. */
export function lastOn(lanes: readonly HistoryLane[], { branch, versions }: HistoryLane): HistoryVersion | null {
    if (!versions) return null;
    const { start_version_id: start } = branch as Started;
    return versions[0] ?? lanes.flatMap((lane) => lane.versions ?? []).find(({ entry }) => entry.version.id === start) ?? null;
}

/** Whether the version this branch starts from is on none of the project's branches: there is nothing to go on with. */
export const isStartGone = (lanes: readonly HistoryLane[], lane: HistoryLane): boolean =>
    lanes.every(({ versions }) => versions) && Boolean((lane.branch as Started).start_version_id) && lastOn(lanes, lane) === null;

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
        if (label) return branch.id === shownBranchId ? label : `${label} · ${branch.name}`;
    }
    return null;
}
