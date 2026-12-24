// Restores a version, and records what the project's file holds then: a save of it builds on that version.
import type { RestoreThen } from "../shared/projects";
import type { ApiClient } from "./api/client";
import { ApiError } from "./api/errors";
import { refuseGoingOn, refuseTaken } from "./projects/branches";
import { replaceFile, restoreVersion, type Restored, type RestoreOptions, type RestoreRequest } from "./restores";
import { SaveError, type SaveQueue } from "./saves";
import { isProjectStopped, type WorkingCopies } from "./workingCopies";

type Api = Pick<ApiClient, "getVersion" | "downloadFile" | "listBranches" | "listVersions" | "createBranch" | "deleteBranch">;

export interface RestorerOptions {
    signedIn: () => Promise<{ account: string; api: Api }>;
    queue: Pick<SaveQueue, "list" | "secure" | "replace">;
    workingCopies: WorkingCopies;
    documents: string;
    /** The project may be in a folder not watched yet. */
    onRestored: () => void;
}

export interface Restoring extends RestoreRequest {
    then?: RestoreThen;
    /** Without `then`: the branch it goes on with, or else the version's. */
    branchId?: string;
    /** The project's file, which becomes the version once what it held is on StemHub. If that can't be, nothing changes.
     * None: the version goes in a new folder. */
    file?: string | null;
}

export type Restore = (request: Restoring, options?: Pick<RestoreOptions, "signal" | "onProgress">) => Promise<Restored>;

export function restorer({ signedIn, queue, workingCopies, documents, onRestored }: RestorerOptions): Restore {
    return async ({ then, branchId: wantedId, file = null, ...request }, going = {}) => {
        // Never goes on with the next user's session.
        const { account, api } = await signedIn();
        const [{ branch_id }, branches] = await Promise.all([api.getVersion(request.versionId), api.listBranches(request.projectId)]);
        // Or the saves that follow would go to another project's branch.
        if (!branches.some(({ id }) => id === branch_id)) throw new ApiError("refused", "Cette version n’est pas dans ce projet.");
        if (then?.kind === "new_branch") refuseTaken(then.name, branches);
        const known = (then?.kind === "continue" ? then.branchId : wantedId) ?? branch_id;
        if (known !== branch_id) await refuseGoingOn(known, request.versionId, branches, api);
        /** The one the next saves go on. */
        const branchOf = async () => (then?.kind === "new_branch" ? (await api.createBranch(request.projectId, then.name, request.versionId)).id : known);
        const options = { ...going, api, documents };
        const version = { project_id: request.projectId, version_id: request.versionId };

        const inPlace = async (current: string): Promise<Restored> => {
            const copy = workingCopies.find(current);
            if (copy?.account !== account || copy.project_id !== version.project_id) throw new SaveError("not_linked", "StemHub ne connaît plus ce projet.");
            const secure = async () => queue.secure(current, { isGone: await isVersionGone(current, api), signal: going.signal });
            await secure();
            return replaceFile({ ...request, file: current }, {
                ...options,
                async replace(put, restored) {
                    const branchId = await branchOf();
                    // Still stopped if it was, but a branch the user makes is for its next saves.
                    const isStopped = then?.kind !== "new_branch" && workingCopies.find(current)?.stopped === true;
                    const held = { branch_id: branchId, version_id: version.version_id, sha256: restored.projectSha256, ...missingIn(restored), ...(isStopped && { stopped: true }) };
                    try {
                        // Saved in the DAW meanwhile: that is a version first too.
                        while (!(await queue.replace(current, held, put))) await secure();
                    } catch (error) {
                        // Its name would be taken at the next try.
                        if (then?.kind === "new_branch") await api.deleteBranch(branchId).catch((left: unknown) => console.error("Couldn't delete a branch just made:", left));
                        throw error;
                    }
                },
            });
        };

        const inNewFolder = async (): Promise<Restored> => {
            let branchId = known;
            const beforeEnd = async () => void (branchId = await branchOf());
            const restored = await restoreVersion(request, { ...options, beforeEnd });
            // The user wants no more versions of this project.
            const isStopped = then === undefined && isProjectStopped(workingCopies.list().filter((copy) => copy.account === account), version.project_id);
            await workingCopies.set({
                ...version,
                file: restored.projectFile,
                account,
                branch_id: branchId,
                sha256: restored.projectSha256,
                approved_outside: [],
                ...(isStopped && { stopped: true }),
                ...missingIn(restored),
            });
            return restored;
        };

        const restored = await (file === null ? inNewFolder() : inPlace(file));
        onRestored();
        return restored;
    };

    /** Whether StemHub no longer has the version a file is at, as when its branch was deleted: the file may be all that is left of it. */
    async function isVersionGone(file: string, api: Pick<Api, "getVersion">): Promise<boolean> {
        const versionId = workingCopies.find(file)?.version_id ?? null;
        if (versionId === null || queue.list().some(({ save }) => save.version.version_id === versionId)) return false;
        return api.getVersion(versionId).then(() => false, (error: unknown) => {
            if (error instanceof ApiError && error.status === 404) return true;
            throw error;
        });
    }
}

const missingIn = ({ missing, uncorrected }: Restored) => (missing.length + uncorrected.length > 0 ? { missing_samples: [...missing, ...uncorrected] } : {});
