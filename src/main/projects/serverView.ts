// What StemHub has of the projects on this computer, as last asked: still known offline.
import type { ApiClient } from "../api/client";
import { ApiError } from "../api/errors";
import type { Project, Version } from "../api/schemas";
import { inParallel } from "../inParallel";
import { readVersionFiles } from "../restores/versionFiles";
import type { WorkingCopy } from "../workingCopies";

const REQUESTS_AT_ONCE = 4;
/** The version whose author is looked for is among the last things that happened. */
const ITEMS_READ = 100;

/** A branch's last version, or the one it starts from until it has its own. */
export interface Head {
    versionId: string;
    /** The one it was saved on. */
    branchId: string;
    /** null: unknown, such as someone who left StemHub. */
    author: { id: string; name: string | null } | null;
    savedAt: string;
    /** The project's very first: it comes from no other. */
    isFirst: boolean;
    /** What the project uses that isn't in the version. */
    missingSamples: readonly string[];
}

export interface ServerProjects {
    account: string;
    projects: readonly Project[];
    /** By branch. null: no version yet. Without the branches that weren't asked about. */
    heads: ReadonlyMap<string, Head | null | "gone">;
}

type Api = Pick<ApiClient, "listProjects" | "listBranches" | "listVersions" | "getVersion" | "listActivity">;

export class ServerView {
    private view: ServerProjects | null = null;
    private asking: Promise<void> | null = null;
    private isAskedAgain = false;
    /** What the last try ran into, or null. */
    problem: string | null = null;

    constructor(
        private readonly options: {
            signedIn: () => Promise<{ account: string; api: Api }>;
            copies: () => readonly WorkingCopy[];
            onChange: () => void;
            /** StemHub answers again. */
            onBack: () => void;
        },
    ) {}

    /** What is known for this user, or null. */
    get(account: string): ServerProjects | null {
        return this.view?.account === account ? this.view : null;
    }

    /** Asks again. Asked meanwhile, it does it once more. */
    refresh(): Promise<void> {
        this.isAskedAgain = true;
        this.asking ??= this.askAll().finally(() => {
            this.asking = null;
        });
        return this.asking;
    }

    /** A version of this computer just got there. */
    sent(version: Version): void {
        // An answer on its way may be from before.
        if (this.asking) this.isAskedAgain = true;
        if (!this.view) return;
        const heads = new Map(this.view.heads).set(version.branch_id, headFrom(version, null));
        this.view = { ...this.view, heads };
        this.options.onChange();
    }

    private async askAll(): Promise<void> {
        while (this.isAskedAgain) {
            this.isAskedAgain = false;
            try {
                await this.ask();
                const wasAway = this.problem !== null;
                this.problem = null;
                if (wasAway) this.options.onBack();
            } catch (error) {
                if (!(error instanceof ApiError)) console.error("Couldn't look at the projects on StemHub:", error);
                this.problem = error instanceof ApiError ? error.message : "Something went wrong while looking at your projects on StemHub.";
            }
            this.options.onChange();
        }
    }

    private async ask(): Promise<void> {
        const { account, api } = await this.options.signedIn();
        const projects = await api.listProjects();
        const known = this.get(account)?.heads;
        const ids = new Set(projects.map(({ id }) => id));
        const branches = new Map(this.options.copies().flatMap((copy) => (copy.account === account && ids.has(copy.project_id) ? [[copy.branch_id, copy.project_id] as const] : [])));
        const heads = new Map<string, Head | null | "gone">();
        await inParallel([...branches], REQUESTS_AT_ONCE, undefined, async ([branchId, projectId]) => {
            try {
                heads.set(branchId, await headOf(branchId, projectId, account, api, known?.get(branchId)));
            } catch (error) {
                if (!(error instanceof ApiError)) throw error;
                if (error.kind === "network" || error.kind === "signed_out") throw error;
                // Not told this time: what was known stays.
                const last = error.status === 404 ? "gone" : known?.get(branchId);
                if (last !== undefined) heads.set(branchId, last);
            }
        });
        // Overtaken by a version sent meanwhile: it is asked again.
        if (!this.isAskedAgain) this.view = { account, projects, heads };
    }
}

async function headOf(branchId: string, projectId: string, account: string, api: Api, known: Head | null | "gone" | undefined): Promise<Head | null> {
    const [own] = await api.listVersions(branchId, { limit: 1 });
    const latest = own ?? (await startOf(branchId, projectId, api));
    if (!latest) return null;
    const isTheirs = latest.created_by !== null && latest.created_by !== account;
    const knownName = known && known !== "gone" && known.versionId === latest.id ? (known.author?.name ?? null) : null;
    const name = isTheirs && knownName === null ? await authorOf(latest.id, projectId, api) : knownName;
    return headFrom(latest, name);
}

/** null: it starts from nothing, or that version was deleted. */
async function startOf(branchId: string, projectId: string, api: Api): Promise<Version | null> {
    const start = (await api.listBranches(projectId)).find(({ id }) => id === branchId)?.start_version_id;
    if (!start) return null;
    return api.getVersion(start).catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
    });
}

/** A version only has its author's id: the project's activity has the name. */
async function authorOf(versionId: string, projectId: string, api: Api): Promise<string | null> {
    try {
        const activity = await api.listActivity(projectId, ITEMS_READ);
        return activity.find(({ version, actor }) => version?.id === versionId && actor !== null)?.actor?.username ?? null;
    } catch (error) {
        // Its card says "someone".
        if (error instanceof ApiError) return null;
        throw error;
    }
}

const headFrom = (version: Version, authorName: string | null): Head => ({
    versionId: version.id,
    branchId: version.branch_id,
    author: version.created_by === null ? null : { id: version.created_by, name: authorName },
    savedAt: version.created_at,
    isFirst: version.parent_version_id === null,
    missingSamples: missingIn(version.manifest_json),
});

export function missingIn(manifest: unknown): readonly string[] {
    try {
        return [...new Set(readVersionFiles(manifest).references.flatMap(({ name, path }) => (path === null ? [name] : [])))];
    } catch {
        // Saved by a newer app, or unreadable: restoring it says so.
        return [];
    }
}
