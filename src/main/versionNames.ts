// What the screens call a version: its project, and its number on its branch (v1 is the first
// saved there). The server has no numbers: they are counted once per branch, then followed.
import { win32 } from "node:path";
import type { ApiClient } from "./api/client";
import { ApiError } from "./api/errors";
import type { Save } from "./saves";

const PAGE = 100;

export interface VersionName {
    projectName: string;
    /** null when it can't be known, as offline. */
    number: number | null;
}

type SignedIn = () => Promise<{ account: string; api: Pick<ApiClient, "listProjects" | "listVersions"> }>;

export interface VersionNames {
    nameOf(save: Save, queued: readonly Save[]): Promise<VersionName>;
    /** Of any version of a branch, sent or not. null when it can't be known. */
    numberOf(branchId: string, versionId: string, queued: readonly Save[]): Promise<number | null>;
    /** The same, without asking the server. */
    knownNumber(branchId: string, versionId: string): number | null;
}

export function versionNames(signedIn: SignedIn): VersionNames {
    const projects = new Map<string, string>();
    const numbers = new Map<string, number>();
    const keyOf = (branchId: string, versionId: string) => `${branchId}:${versionId}`;

    const knownNumber = (branchId: string, versionId: string) => numbers.get(keyOf(branchId, versionId)) ?? null;

    const count = async (branchId: string): Promise<void> => {
        const { api } = await signedIn();
        let ids: string[] = [];
        for (let page = PAGE; page === PAGE; ) {
            const versions = await api.listVersions(branchId, { limit: PAGE, before: ids.at(-1) });
            ids = [...ids, ...versions.map(({ id }) => id)];
            page = versions.length;
        }
        ids.toReversed().forEach((id, index) => numbers.set(keyOf(branchId, id), index + 1));
    };

    /** One more than the version it comes after, if that one is on the same branch. */
    const numberOf = async (save: Save, queued: readonly Save[]): Promise<number> => {
        const { branch_id: branch, version } = save;
        const { version_id: id, expected_head_version_id: previous } = version;
        const known = numbers.get(keyOf(branch, id));
        if (known !== undefined) return known;
        const waiting = queued.find((other) => other.version.version_id === previous && other.branch_id === branch);
        if (waiting) await numberOf(waiting, queued);
        else if (previous !== null && !numbers.has(keyOf(branch, previous))) await count(branch);
        const number = numbers.get(keyOf(branch, id)) ?? (numbers.get(keyOf(branch, previous ?? "")) ?? 0) + 1;
        numbers.set(keyOf(branch, id), number);
        return number;
    };

    const projectNameOf = async ({ project_id, project_file }: Save): Promise<string> => {
        // Asked each time: a project can be renamed. Offline, the last name known will do.
        try {
            const { api } = await signedIn();
            for (const { id, name } of await api.listProjects()) projects.set(id, name);
        } catch (error) {
            if (!(error instanceof ApiError)) throw error;
        }
        return projects.get(project_id) ?? fileNameOf(project_file);
    };

    return {
        async nameOf(save, queued) {
            const [projectName, number] = await Promise.all([
                projectNameOf(save).catch(orElse(fileNameOf(save.project_file))),
                numberOf(save, queued).catch(orElse(null)),
            ]);
            return { projectName, number };
        },
        async numberOf(branchId, versionId, queued) {
            const save = queued.find(({ version }) => version.version_id === versionId);
            const counted = save ? numberOf(save, queued) : knownNumber(branchId, versionId) === null ? count(branchId) : null;
            await counted?.catch(orElse(null));
            return knownNumber(branchId, versionId);
        },
        knownNumber,
    };
}

/** The file's name without its extension: what a project is called until the server tells. */
export const fileNameOf = (file: string): string => win32.parse(file).name;

const orElse = <T>(fallback: T) => (error: unknown): T => {
    if (!(error instanceof ApiError)) console.error("Couldn't name a version:", error);
    return fallback;
};
