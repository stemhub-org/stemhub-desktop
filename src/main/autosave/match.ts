// Which StemHub project a file nobody linked belongs to. It is only taken for one
// when that is sure: mixing two songs is worse than asking.
import { readdir } from "node:fs/promises";
import { basename, dirname, parse, resolve } from "node:path";
import type { ApiClient } from "../api/client";
import type { Branch, Project } from "../api/schemas";
import { dawFor } from "../daws";
import { pathKey } from "../files/manifest";
import { readVersionFiles } from "../restores/versionFiles";
import { isFollowed, isProjectStopped, type WorkingCopies, type WorkingCopy } from "../workingCopies";

const PAGE = 100;
/** A short name starts too many others: "a" and "a new day". */
const MIN_SHARED_NAME = 3;
const MAX_PROJECT_NAME = 255;

export interface Candidate {
    projectId: string;
    projectName: string;
    /** Someone else's: they chose its name, and will get the file. */
    isShared: boolean;
    /** The project's file on this computer that this one looks like, if any. */
    from: string | null;
}

export type Match =
    /** What to record: the file goes on with this project. */
    | { kind: "sure"; copy: WorkingCopy }
    | { kind: "unsure"; candidates: readonly Candidate[] }
    /** Like nothing known. */
    | { kind: "none" };

export interface UnknownFile {
    file: string;
    sha256: string;
}

const keyOf = (path: string) => pathKey(resolve(path));
const folderKey = (file: string) => keyOf(dirname(file));
const nameOf = (file: string) => parse(file).name;

/** "Song_3" is the third of "Song", if the DAW names them so; "Song" is the first. */
function numbered(file: string): { base: string; number: number } {
    const name = nameOf(file);
    return dawFor(file)?.newVersionName?.(name) ?? { base: name, number: 1 };
}

/** The names a project of this file may have, to compare with `pathKey`. */
export const namesFor = (file: string): ReadonlySet<string> => new Set([nameOf(file), numbered(file).base].map(pathKey));

/** What this computer knows is enough: a copy of a known project, or its "Save new version". */
export function matchHere({ file, sha256 }: UnknownFile, copies: readonly WorkingCopy[]): WorkingCopy | null {
    const { base, number } = numbered(file);
    const isPrevious = (copy: WorkingCopy) => {
        const other = numbered(copy.file);
        const isSameKind = pathKey(parse(copy.file).ext) === pathKey(parse(file).ext);
        return folderKey(copy.file) === folderKey(file) && isSameKind && pathKey(other.base) === pathKey(base) && other.number === number - 1;
    };
    // One without versions passes that on, unless another is still followed.
    const inOrder = [...copies.filter(isFollowed), ...copies.filter((copy) => !isFollowed(copy))];
    const known = inOrder.find((copy) => copy.sha256 === sha256) ?? inOrder.find(isPrevious);
    if (!known) return null;
    if (!known.listen_only || folderKey(known.file) === folderKey(file)) return { ...known, file };
    // Taken out of the folder it was brought to, it is there to be worked on, as the rest of its project.
    const { listen_only: _brought, ...copy } = known;
    return { ...copy, file, ...(isProjectStopped(copies, known.project_id) && { stopped: true }) };
}

/** Asks the server about the projects with this file's name. */
export async function matchOnline(
    { file, sha256 }: UnknownFile,
    copies: readonly WorkingCopy[],
    { account, api }: { account: string; api: Pick<ApiClient, "listProjects" | "listBranches" | "listVersions"> },
    /** The projects other files of this computer belong to. */
    claimed: ReadonlySet<string>,
): Promise<Match> {
    const projects = await api.listProjects();
    const names = namesFor(file);
    const named = projects.filter(({ name }) => names.has(pathKey(name.trim())));
    for (const project of named) {
        // One with no version yet may be another song's, still to be sent.
        const isFree = project.owner_id === account && !claimed.has(project.id);
        const place = await placeIn(project.id, sha256, isFree, api);
        if (place) return { kind: "sure", copy: { file, account, project_id: project.id, ...place, sha256: place.version_id && sha256, approved_outside: [] } };
    }
    const candidate = ({ id, name, owner_id }: Project, from: string | null): Candidate => ({ projectId: id, projectName: name, isShared: owner_id !== account, from });
    const lookAlikes = (await alikeIn(file, copies)).flatMap((copy): Candidate[] => {
        const project = projects.find(({ id }) => id === copy.project_id);
        return project ? [candidate(project, copy.file)] : [];
    });
    const all = [...lookAlikes, ...named.map((project) => candidate(project, null))];
    const candidates = all.filter(({ projectId }, index) => all.findIndex((other) => other.projectId === projectId) === index);
    return candidates.length > 0 ? { kind: "unsure", candidates } : { kind: "none" };
}

/** The version of a project that holds exactly this file. Also right for a free project with no version yet:
 * made on the website, or by this app just before a network cut. */
async function placeIn(
    projectId: string,
    sha256: string,
    isFree: boolean,
    api: Pick<ApiClient, "listBranches" | "listVersions">,
): Promise<Pick<WorkingCopy, "branch_id" | "version_id"> | null> {
    const branches = await api.listBranches(projectId);
    let isEmpty = true;
    for (const { id: branch_id } of branches) {
        let before: string | undefined;
        do {
            const versions = await api.listVersions(branch_id, { limit: PAGE, before });
            isEmpty &&= versions.length === 0;
            const same = versions.find(({ manifest_json }) => holds(manifest_json, sha256));
            if (same) return { branch_id, version_id: same.id };
            before = versions.length === PAGE ? versions.at(-1)?.id : undefined;
        } while (before !== undefined);
    }
    const branch = mainOf(branches);
    return isFree && isEmpty && branch ? { branch_id: branch.id, version_id: null } : null;
}

/** Every project starts with this branch. */
export const mainOf = (branches: readonly Branch[]): Branch | undefined => branches.find(({ name }) => name === "main") ?? branches[0];

/** What to record once the user chose this project for the file. */
export async function copyFor(
    file: string,
    { projectId, from }: Candidate,
    workingCopies: WorkingCopies,
    { account, api }: { account: string; api: Pick<ApiClient, "listBranches" | "listVersions"> },
): Promise<WorkingCopy> {
    const source = from === null ? null : workingCopies.find(from);
    if (source?.project_id === projectId && source.account === account) return { ...source, file, stopped: false, listen_only: false };
    const main = mainOf(await api.listBranches(projectId));
    if (!main) throw new Error("This project has no branch to save on.");
    const [latest] = await api.listVersions(main.id, { limit: 1 });
    // After someone else's version, nothing says that the file has their work: it goes on a branch of its own.
    const version_id = latest?.created_by === account ? latest.id : null;
    return { file, account, project_id: projectId, branch_id: main.id, version_id, sha256: null, approved_outside: [] };
}

function holds(manifest: unknown, sha256: string): boolean {
    try {
        return readVersionFiles(manifest).projectFiles.some((file) => file.sha256 === sha256);
    } catch {
        // Saved by a newer app, or unreadable: nothing to compare.
        return false;
    }
}

/** The known projects of the same folder this file may come from: one it takes its name from, or one that is gone, as after a renaming. */
async function alikeIn(file: string, copies: readonly WorkingCopy[]): Promise<readonly WorkingCopy[]> {
    const beside = copies.filter((copy) => folderKey(copy.file) === folderKey(file));
    if (beside.length === 0) return [];
    const present = new Set((await readdir(dirname(file)).catch(() => [])).map(pathKey));
    return beside.filter((copy) => startsWithName(nameOf(file), numbered(copy.file).base) || !present.has(pathKey(basename(copy.file))));
}

/** "Song final" starts with "Song"; "Songbird" doesn't. */
function startsWithName(name: string, start: string): boolean {
    const [whole, first] = [pathKey(name), pathKey(start)];
    return first.length >= MIN_SHARED_NAME && whole.startsWith(first) && !/^[\p{L}\p{N}]/u.test(whole.slice(first.length));
}

/** Counted in whole characters, as the server does. */
export const projectNameFor = (file: string): string => Array.from(nameOf(file).trim()).slice(0, MAX_PROJECT_NAME).join("");
