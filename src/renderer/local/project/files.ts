import type { ProjectFile } from "../../../shared/projects";

const isFollowed = ({ isThere, isStopped, isListenOnly }: ProjectFile) => isThere && !isStopped && !isListenOnly;

/** To go on with this version on this branch: another file may hold it too, whose next saves go elsewhere. One the user stopped versioning may have changed since, so it comes last. */
export function fileHolding(files: readonly ProjectFile[], versionId: string, branchId: string): ProjectFile | undefined {
    const holding = files.filter((file) => file.isThere && file.versionId === versionId && file.branchId === branchId && !file.isOther && !file.isListenOnly);
    return holding.find(isFollowed) ?? holding[0];
}

/** Those whose next saves go on this branch. */
export const filesOn = (files: readonly ProjectFile[], branchId: string): readonly ProjectFile[] => files.filter((file) => file.branchId === branchId && isFollowed(file));

/** Those that go on from this version of this branch, even on a drive that isn't there now. */
export const filesAt = (files: readonly ProjectFile[], branchId: string, versionId: string): readonly ProjectFile[] =>
    files.filter((file) => file.branchId === branchId && file.versionId === versionId && !file.isStopped && !file.isListenOnly);

export const fileOn = (files: readonly ProjectFile[], branchId: string): ProjectFile | undefined => filesOn(files, branchId)[0];

/** Whether the user works on this project here. */
export const isWorkedOn = (files: readonly ProjectFile[]): boolean => files.some(isFollowed);

/** The one of this branch that can go on with another from this version. */
export function fileToMove(files: readonly ProjectFile[], versionId: string, branchId: string): ProjectFile | null {
    const file = fileHolding(files, versionId, branchId);
    return file && isFollowed(file) ? file : null;
}
