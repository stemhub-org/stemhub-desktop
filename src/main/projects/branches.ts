// The branches the user makes: a name of their own, and the file that goes on there.
import { basename } from "node:path";
import { isBranchNameTaken } from "../../shared/branches";
import type { ApiClient } from "../api/client";
import type { Branch } from "../api/schemas";
import type { SaveQueue } from "../saves";
import { isFollowed, type WorkingCopy } from "../workingCopies";
import { Refused } from "./refused";

/** StemHub takes the same name twice: nobody could tell the two branches apart. */
export function refuseTaken(name: string, branches: readonly Branch[]): void {
    if (isBranchNameTaken(name, branches.map((branch) => branch.name))) throw new Refused(`Ce projet a déjà une variante qui s’appelle ${name}.`);
}

/** A branch goes on from the version it starts from, only while it has none of its own. */
export async function refuseGoingOn(branchId: string, versionId: string, branches: readonly Branch[], api: Pick<ApiClient, "listVersions">): Promise<void> {
    if (!branches.some(({ id, start_version_id: start }) => id === branchId && start === versionId)) throw new Refused("Cette version n’est pas sur cette variante.");
    if ((await api.listVersions(branchId, { limit: 1 })).length > 0) throw new Refused("Une version a été enregistrée sur cette variante entre-temps. Réessaie depuis la dernière.");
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
    if (!isFollowed(copy)) throw new Refused(`StemHub n’enregistre pas les versions de ${fileName}.`);
    if (copy.version_id !== versionId || copy.sha256 === null) throw new Refused(`${fileName} a été sauvegardé depuis. Pars de sa dernière version.`);
    if (queue.list().some(({ save }) => save.version.version_id === versionId)) throw new Refused("Cette version n’est pas encore sur StemHub. Réessaie une fois envoyée.");
    refuseTaken(name, await api.listBranches(copy.project_id));
    const branch = await api.createBranch(copy.project_id, name, versionId);
    if (await queue.moveToBranch(copy.file, versionId, branch.id)) return;
    throw new Refused(`La variante ${name} est créée, mais ${fileName} a été sauvegardé entre-temps et reste sur la sienne. Passe sur ${name} pour y travailler.`);
}
