// How each project of this computer stands, from what the app core and StemHub tell.
import { dirname } from "node:path";
import type { ProjectCard, ProjectState } from "../../shared/projects";
import type { PendingFile } from "../autosave";
import { dawFor } from "../daws";
import { pathKey } from "../files/manifest";
import type { QueuedSave } from "../saves";
import { fileNameOf } from "../versionNames";
import { isFollowed, type WorkingCopy } from "../workingCopies";
import type { Presence } from "./presence";
import type { Head, ServerProjects } from "./serverView";

/** A project is new for a day: the time to say that it wasn't meant for StemHub. */
const NEW_MS = 24 * 60 * 60_000;

export interface Known {
    account: string;
    now: number;
    /** This user's, the last one saved or restored first. */
    copies: readonly WorkingCopy[];
    /** This user's saves not sent yet. */
    queued: readonly QueuedSave[];
    /** The files whose save isn't a version yet. */
    pending: readonly PendingFile[];
    presence: ReadonlyMap<string, Presence>;
    /** null: StemHub wasn't asked yet, or couldn't be reached. */
    server: ServerProjects | null;
    /** The restores going on, by project. */
    restoring: ReadonlyMap<string, { done: number; total: number }>;
    labelOf: (folder: string) => string;
}

/** A card, and the branch its version is numbered on. */
export type Card = Omit<ProjectCard, "version"> & { branchId: string | null; version: { id: string; savedAt: string } | null };

const isThere = (known: Known) => (copy: WorkingCopy) => known.presence.get(copy.file)?.isThere === true;
const queuedAs = (known: Known, versionId: string | null) => known.queued.find(({ save }) => save.version.version_id === versionId);

export function projectCards(known: Known): readonly Card[] {
    const files = new Set(known.copies.map(({ file }) => pathKey(file)));
    const strangers = known.pending.filter(({ file }) => !files.has(pathKey(file))).map(strangerCard);
    const projects = [...Map.groupBy(known.copies, ({ project_id }) => project_id).values()].flatMap((copies) => cardsOf(copies, known));
    // What needs an answer first.
    return [...strangers, ...projects];
}

/** A file nobody linked to a project. */
function strangerCard({ file, state, candidates, problem }: PendingFile): Card {
    const named = candidates.map(({ projectId, projectName, isShared }) => ({ projectId, projectName, isShared }));
    const unsent: ProjectState = problem === null ? { kind: "waiting", problem: null } : { kind: "not_saved", problem };
    return {
        id: file,
        projectId: null,
        branchId: null,
        name: fileNameOf(file),
        file,
        dawName: dawFor(file)?.name ?? null,
        state: state === "unsure" ? { kind: "unsure", candidates: named } : unsent,
        version: null,
        missingSamples: [],
    };
}

/** The file the user works on, then the versions brought back beside it. The project's other files, such as "Song" once "Song_2" is there, have no card. */
function cardsOf(copies: readonly WorkingCopy[], known: Known): readonly Card[] {
    // Those just to listen to never stand for the project, unless there is nothing else.
    const working = copies.filter((copy) => !copy.listen_only);
    const present = (working.length > 0 ? working : copies).filter(isThere(known));
    const isRestored = ({ file }: WorkingCopy) => known.presence.get(file)?.isRestored === true;
    const followed = present.filter(isFollowed);
    const main = followed.find((copy) => holdsLast(copy, known)) ?? followed.find((copy) => !isRestored(copy)) ?? followed[0] ?? present.find((copy) => !isRestored(copy)) ?? present[0] ?? working[0] ?? copies[0]!;
    const others = copies.filter((copy) => copy !== main && isThere(known)(copy) && (copy.listen_only || isRestored(copy)));
    const { project_id: projectId } = main;
    const card = (copy: WorkingCopy, id: string, state: ProjectState): Card => ({
        id,
        projectId,
        branchId: headFor(copy, known)?.versionId === copy.version_id ? headFor(copy, known)!.branchId : copy.branch_id,
        name: known.server?.projects.find((project) => project.id === projectId)?.name ?? fileNameOf(copies.at(-1)!.file),
        file: copy.file,
        dawName: dawFor(copy.file)?.name ?? null,
        state,
        version: versionOf(copy, known),
        missingSamples: isThere(known)(copy) ? missingSamplesOf(copy, known) : [],
    });
    return [card(main, projectId, stateOf(main, copies, known)), ...others.map((copy) => card(copy, copy.file, { kind: copy.listen_only ? "listen_only" : "restored_copy" }))];
}

/** null: its branch has no version, or it isn't known. */
function headFor({ branch_id }: WorkingCopy, { server }: Known): Head | null {
    const head = server?.heads.get(branch_id);
    return head && head !== "gone" ? head : null;
}

/** Whether this file has the last version of its branch, sent or not. */
const holdsLast = (copy: WorkingCopy, known: Known): boolean =>
    copy.version_id !== null && (headFor(copy, known)?.versionId === copy.version_id || queuedAs(known, copy.version_id) !== undefined);

function versionOf(copy: WorkingCopy, known: Known): Card["version"] {
    if (copy.version_id === null) return null;
    const head = headFor(copy, known);
    const savedAt = queuedAs(known, copy.version_id)?.save.created_at ?? (head?.versionId === copy.version_id ? head.savedAt : null);
    return savedAt === null ? null : { id: copy.version_id, savedAt };
}

function missingSamplesOf(copy: WorkingCopy, known: Known): readonly string[] {
    const head = headFor(copy, known);
    const queued = queuedAs(known, copy.version_id)?.save.unsaved.map(({ name }) => name);
    const missing = queued ?? (head?.versionId === copy.version_id ? head?.missingSamples : null) ?? [];
    return [...new Set([...missing, ...(copy.missing_samples ?? [])])];
}

/** The project's state: what is going on first, then what the user has to do, then how it compares with StemHub. */
function stateOf(main: WorkingCopy, copies: readonly WorkingCopy[], known: Known): ProjectState {
    const { project_id: projectId } = main;
    const restoring = known.restoring.get(projectId);
    if (restoring) return { kind: "restoring", ...restoring };
    const queued = known.queued.filter(({ save }) => save.project_id === projectId);
    const refused = refusedIn(queued);
    // Sending it again wouldn't help.
    if (refused?.kind === "refused" && isThere(known)(main) && known.server?.projects.every(({ id }) => id !== projectId)) return { kind: "gone", unsent: queued.length, isFollowed: isFollowed(main) };
    if (refused) return refused;
    if (!isThere(known)(main)) return { kind: "missing", drive: known.presence.get(main.file)?.drive ?? null, folder: known.labelOf(dirname(main.file)) };
    const unsent = unsentOf(copies, known);
    if (unsent) return unsent;
    if (isGone(main, known)) return { kind: "gone", unsent: 0, isFollowed: isFollowed(main) };
    if (main.listen_only) return { kind: "listen_only" };
    return main.stopped ? { kind: "stopped" } : comparedOf(main, known);
}

/** The oldest version that won't be sent by itself: those that follow wait for it. */
function refusedIn(queued: readonly QueuedSave[]): ProjectState | null {
    for (const { save, state, problem } of queued) {
        const { version_id: versionId } = save.version;
        if (state === "failed") return { kind: "refused", versionId, problem: problem ?? "StemHub a refusé cette version." };
        if (state === "needs_approval") return { kind: "needs_approval", versionId, samples: save.outside.map(({ path, source }) => ({ name: path.split("/").at(-1)!, source })) };
    }
    return null;
}

function unsentOf(copies: readonly WorkingCopy[], known: Known): ProjectState | null {
    const files = new Set(copies.filter(isFollowed).map(({ file }) => pathKey(file)));
    const pending = known.pending.filter(({ file }) => files.has(pathKey(file)));
    const problem = pending.find((one) => one.problem !== null)?.problem;
    if (problem) return { kind: "not_saved", problem };
    const queued = known.queued.filter(({ save }) => save.project_id === copies[0]!.project_id);
    const sending = queued.find(({ state }) => state === "sending");
    if (sending) return { kind: "sending", versionId: sending.save.version.version_id, ...(sending.progress ?? { done: 0, total: 0 }) };
    if (queued.length === 0 && pending.length === 0) return null;
    return { kind: "waiting", problem: queued.find((one) => one.problem !== null)?.problem ?? null };
}

/** One made since StemHub was asked is only known by its version, or not yet. */
const isGone = ({ project_id, branch_id, version_id }: WorkingCopy, { server }: Known): boolean =>
    server !== null && version_id !== null && server.heads.get(branch_id) === undefined && server.projects.every(({ id }) => id !== project_id);

function comparedOf(main: WorkingCopy, known: Known): ProjectState {
    const { server, account, now } = known;
    if (server === null) return { kind: "unchecked" };
    const project = server.projects.find(({ id }) => id === main.project_id);
    const head = server.heads.get(main.branch_id);
    if (head === undefined) return { kind: "unchecked" };
    if (head === "gone") return { kind: "branch_gone" };
    if (head === null) return { kind: "empty" };
    if (head.versionId !== main.version_id) return { kind: "newer", author: head.author?.name ?? null, isMine: head.author?.id === account };
    if (main.split_from) return { kind: "own_branch", name: main.split_from.name, from: main.split_from.branch_name, fromId: main.split_from.branch_id };
    const isNew = head.isFirst && head.branchId === main.branch_id && head.author?.id === account && (project?.owner_id ?? account) === account && now - Date.parse(head.savedAt) < NEW_MS;
    return { kind: isNew ? "new_project" : "up_to_date" };
}
