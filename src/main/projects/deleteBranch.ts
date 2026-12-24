// Deletes a branch, such as one main was replaced with. The files here that are on it stay: their next save starts another.
import { MAIN_BRANCH } from "@/lib/branchName";
import { inText } from "../../shared/branches";
import type { ApiClient } from "../api/client";
import type { SaveQueue } from "../saves";
import { Refused } from "./refused";

export async function deleteBranch(projectId: string, branchId: string, api: Pick<ApiClient, "listBranches" | "deleteBranch">, queue: Pick<SaveQueue, "list">): Promise<void> {
    const branch = (await api.listBranches(projectId)).find(({ id }) => id === branchId);
    // Done already, here or by someone else.
    if (!branch) return;
    if (branch.name === MAIN_BRANCH) throw new Refused("Le mix original ne peut pas être supprimé.");
    if (queue.list().some(({ save }) => save.branch_id === branchId)) throw new Refused(`Des versions ${inText(branch.name, "du")} ne sont pas encore sur StemHub. Réessaie une fois envoyées.`);
    await api.deleteBranch(branchId);
}
