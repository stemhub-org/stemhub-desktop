// Replaces main with another branch: main gets that branch's last version, as a new one. For StemHub, a proposal
// (pull request) made and accepted at once. No version goes away.
import { basename } from "node:path";
import type { ReplaceMain } from "../../shared/projects";
import type { ApiClient } from "../api/client";
import { ApiError } from "../api/errors";
import type { Branch, PullRequest } from "../api/schemas";
import type { SaveQueue } from "../saves";
import { isFollowed, type WorkingCopy } from "../workingCopies";
import { inText } from "../../shared/branches";
import { Refused } from "./refused";

type Api = Pick<ApiClient, "listBranches" | "listVersions" | "listPullRequests" | "createPullRequest" | "acceptPullRequest" | "closePullRequest">;

const MAX_TITLE_LENGTH = 255;
/** Others may save on main right after. */
const LATEST = 10;

/** For the user `account`. `copies`: their files. Those that hold the branch's last version go on with main, where they are. */
export async function replaceMain(asked: ReplaceMain, account: string, copies: readonly WorkingCopy[], api: Api, queue: Pick<SaveQueue, "list" | "moveToBranch">): Promise<void> {
    const { projectId, branchId, versionId, mainId } = asked;
    const branches = await api.listBranches(projectId);
    const [branch, main] = [branchId, mainId].map((wanted) => branches.find(({ id }) => id === wanted));
    if (!branch || !main || branch === main) throw new Refused("Cette variante n’est plus dans ce projet.");
    if (queue.list().some(({ save }) => save.branch_id === branch.id || save.branch_id === main.id)) {
        throw new Refused(`Des versions ${inText(branch.name, "du")} ou ${inText(main.name, "du")} ne sont pas encore sur StemHub. Réessaie une fois envoyées.`);
    }
    const madeId = (await madeFrom(versionId, main, api)) ?? (await propose(asked, account, branch, main, api));
    const holding = copies.filter((copy) => copy.project_id === projectId && copy.branch_id === branch.id && copy.version_id === versionId && isFollowed(copy));
    const stayed: string[] = [];
    for (const { file } of holding) if (madeId === null || !(await queue.moveToBranch(file, versionId, main.id, madeId))) stayed.push(basename(file));
    if (stayed.length > 0) throw new Refused(`${inText(main.name, "Le")} est remplacé, mais ${stayed.join(", ")} a été sauvegardé entre-temps et reste sur ${inText(branch.name)}.`);
}

/** main's last version when it was made from this one: the answer was lost, or there is nothing to replace. */
async function madeFrom(versionId: string, main: Branch, api: Api): Promise<string | null> {
    const [latest] = await api.listVersions(main.id, { limit: 1 });
    return latest?.merged_version_id === versionId ? latest.id : null;
}

/** Makes main's new version. Gives its id, or null if it can't be told. */
async function propose({ projectId, versionId, mainVersionId }: ReplaceMain, account: string, branch: Branch, main: Branch, api: Api): Promise<string | null> {
    const isThisOne = (one: PullRequest) => one.status === "OPEN" && one.source_branch_id === branch.id && one.target_branch_id === main.id;
    // Someone's, or this app's before the network went away.
    const open = (await api.listPullRequests(projectId)).find(isThisOne);
    // StemHub can't accept it anymore.
    const isOld = open !== undefined && open.target_head_version_id !== mainVersionId;
    if (isOld && open.created_by === account) await api.closePullRequest(open.id);
    else if (isOld) {
        throw new Refused(`Une proposition ${inText(branch.name, "du")} est déjà ouverte, et ${inText(main.name)} a changé depuis. Refuse-la dans Web, puis réessaie.`);
    }
    const known = isOld ? undefined : open;
    const proposal = known ?? (await api.createPullRequest(projectId, { source: branch.id, target: main.id, title: `Remplacer ${inText(main.name)} par ${inText(branch.name)}`.slice(0, MAX_TITLE_LENGTH) }));
    try {
        if (proposal.target_head_version_id !== mainVersionId) throw new Refused(`Une version a été enregistrée sur ${inText(main.name)} entre-temps. Regarde-la d’abord, puis réessaie.`);
        await api.acceptPullRequest(proposal.id, versionId);
    } catch (error) {
        // It may be accepted: found again next time.
        const isUnsure = error instanceof ApiError && error.retryable;
        if (!known && !isUnsure) await api.closePullRequest(proposal.id).catch((cause: unknown) => console.error("Couldn't close a proposal:", cause));
        throw error;
    }
    const latest = await api.listVersions(main.id, { limit: LATEST });
    return latest.find(({ merged_version_id: from }) => from === versionId)?.id ?? null;
}
