// The branches the user makes: a name of their own, and the file that goes on there.
import { basename } from "node:path";
import { isSameBranchName } from "../../shared/projects";
import type { ApiClient } from "../api/client";
import type { Branch } from "../api/schemas";
import type { SaveQueue } from "../saves";
import { isFollowed, type WorkingCopy } from "../workingCopies";
import { Refused } from "./refused";

/** StemHub takes the same name twice: nobody could tell the two branches apart. */
export function refuseTaken(name: string, branches: readonly Branch[]): void {
    if (branches.some((branch) => isSameBranchName(branch.name, name))) throw new Refused(`This project already has a branch called ${name}.`);
}

/** A branch goes on from the version it starts from, only while it has none of its own. */
export async function refuseGoingOn(branchId: string, versionId: string, branches: readonly Branch[], api: Pick<ApiClient, "listVersions">): Promise<void> {
    if (!branches.some(({ id, start_version_id: start }) => id === branchId && start === versionId)) throw new Refused("This version isn't on this branch.");
    if ((await api.listVersions(branchId, { limit: 1 })).length > 0) throw new Refused("Someone saved on this branch meanwhile. Try again from its last version.");
}

export interface NewBranch {
    /** The file that goes on there: it stays where it is, as it is. */
    copy: WorkingCopy;
    /** The version the user saw in it: the branch starts from there. */
    versionId: string;
    name: string;
}

/** Makes a branch from the version this file holds. The file's next saves go there, and its branch before stays as it is. */
export async function startBranch({ copy, versionId, name }: NewBranch, api: Pick<ApiClient, "listBranches" | "createBranch">, queue: Pick<SaveQueue, "list" | "moveToBranch">): Promise<void> {
    const fileName = basename(copy.file);
    if (!isFollowed(copy)) throw new Refused(`StemHub saves no versions of ${fileName}.`);
    if (copy.version_id !== versionId || copy.sha256 === null) throw new Refused(`${fileName} was saved since. Start the branch from its last version.`);
    if (queue.list().some(({ save }) => save.version.version_id === versionId)) throw new Refused("This version isn't on StemHub yet. Try again once it is.");
    refuseTaken(name, await api.listBranches(copy.project_id));
    const branch = await api.createBranch(copy.project_id, name, versionId);
    if (await queue.moveToBranch(copy.file, versionId, branch.id)) return;
    throw new Refused(`The branch ${name} is made, but ${fileName} was saved meanwhile and stays on its own. Switch to ${name} to work there.`);
}
