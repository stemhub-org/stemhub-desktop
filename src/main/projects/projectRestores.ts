// Bringing the projects' versions to this computer: which file each one takes the place of, how far it is, and what the user has to know.
import { basename, dirname } from "node:path";
import type { RestorePlan, RestoreRequested, RestoreThen } from "../../shared/projects";
import type { ApiClient } from "../api/client";
import { mainOf } from "../autosave/match";
import { dawFor, type DawModule } from "../daws";
import { isInside } from "../files/folderFiles";
import { canReplace, plannedFolder, readVersionFiles, type Restored, type RestoreOptions, type RestoreRequest, type VersionFiles } from "../restores";
import type { WorkingCopies, WorkingCopy } from "../workingCopies";
import { fileWorkedOn } from "./projectCards";
import { Refused } from "./refused";
import { folderLabel, type WatchedFolders } from "./watchedFolders";

interface Where {
    then?: RestoreThen;
    branchId?: string;
    /** The file that becomes the version, or null: it goes in a new folder. */
    file?: string | null;
}

export interface ProjectRestoresOptions {
    workingCopies: Pick<WorkingCopies, "list">;
    folders: Pick<WatchedFolders, "paths">;
    signedIn: () => Promise<{ account: string; api: Pick<ApiClient, "listBranches" | "listVersions" | "getVersion"> }>;
    restore: (request: RestoreRequest & Where, options: Pick<RestoreOptions, "signal" | "onProgress">) => Promise<Restored>;
    /** The folders where programs are installed. */
    applications: readonly string[];
    /** The user's own folder. */
    home: string;
    /** Asks StemHub how the project stands, once a version is here. */
    refresh: () => Promise<void>;
    isThere: (file: string) => Promise<boolean>;
    onChange: () => void;
}

interface Going {
    cancel: AbortController;
    done: number;
    total: number;
}

const NAMES_SHOWN = 3;

export class ProjectRestores {
    /** By project: one at a time. */
    private readonly going = new Map<string, Going>();
    /** The folders each user chose for the versions of a project, until the app quits. */
    private readonly chosen = new Map<string, string>();

    constructor(private readonly options: ProjectRestoresOptions) {}

    /** Those going on, by project. */
    get progress(): ReadonlyMap<string, { done: number; total: number }> {
        return new Map([...this.going].map(([projectId, { done, total }]) => [projectId, { done, total }]));
    }

    cancel(projectId: string): void {
        this.going.get(projectId)?.cancel.abort();
    }

    cancelAll(): void {
        for (const { cancel } of this.going.values()) cancel.abort();
    }

    chooseFolder(account: string, projectId: string, folder: string): void {
        this.chosen.set(`${account}:${projectId}`, folder);
    }

    /** What restoring this version would do. */
    async plan({ projectId, versionId, number }: RestoreRequested): Promise<RestorePlan> {
        const { signedIn, home } = this.options;
        const { account, api } = await signedIn();
        const files = readVersionFiles((await api.getVersion(versionId)).manifest_json);
        const copies = this.copiesOf(account, projectId);
        const file = await this.fileFor(files, copies);
        const folder = file === null ? await plannedFolder(this.chosenFolder(account, projectId) ?? this.usualFolder(copies), files, labelOf(number)) : dirname(file);
        const daw = dawFor(files.mainPath);
        return {
            file: file === null ? null : { path: file, name: basename(file) },
            folder: folderLabel(folder, home),
            dawName: daw?.name ?? null,
            openingHint: daw?.openingHint ?? null,
            newer: await this.newerRelease(daw, files.daw.version),
        };
    }

    /** Brings back the version the user chose, in the file they were told of, or else in a new folder. null: cancelled. */
    async restore({ projectId, versionId, number }: RestoreRequested, then: RestoreThen, file: string | null): Promise<Restored | null> {
        if (this.going.has(projectId)) throw new Refused("Ce projet est déjà en cours de restauration. Attends la fin, ou annule-la.");
        return this.bring(projectId, async ({ account, copies }) => {
            if (file !== null && !copies.some((copy) => copy.file === file && !copy.listen_only)) throw new Refused("StemHub ne connaît plus ce projet.");
            return { versionId, label: labelOf(number), then, file, parentFolder: file === null ? (this.chosenFolder(account, projectId) ?? this.usualFolder(copies)) : dirname(file) };
        });
    }

    /** Brings back the project's last version. null: cancelled, or one is on its way already. */
    async restoreLatest(projectId: string): Promise<Restored | null> {
        if (this.going.has(projectId)) return null;
        return this.bring(projectId, async ({ api, copies }) => {
            const here = await this.workedOn(copies);
            const last = await lastVersion(projectId, (here ?? copies.find((copy) => !copy.listen_only))?.branch_id, api);
            const file = here && (await this.fileFor(readVersionFiles((await api.getVersion(last.versionId)).manifest_json), [here]));
            return { ...last, file, parentFolder: file === null ? this.usualFolder(copies) : dirname(file) };
        });
    }

    /** What the user has to know of a project they didn't see the plan of. Its card tells of the missing samples. */
    async warningOf({ projectFile, daw, unread }: Restored): Promise<string | null> {
        const newer = await this.newerRelease(dawFor(projectFile), daw.version);
        const problems = [newer && `Il a été enregistré avec ${newer.saved} : ${newer.here}, sur cet ordinateur, risque de ne pas l’ouvrir.`, uncheckedIn(unread)].filter(Boolean);
        return problems.length > 0 ? ["Le projet est restauré.", ...problems].join(" ") : null;
    }

    private async bring(projectId: string, choose: (known: { account: string; api: Pick<ApiClient, "listBranches" | "listVersions" | "getVersion">; copies: readonly WorkingCopy[] }) => Promise<Omit<RestoreRequest, "projectId" | "reuseFrom"> & Where>): Promise<Restored | null> {
        const { signedIn, restore, refresh, onChange } = this.options;
        const cancel = new AbortController();
        const tell = (done: number, total: number) => {
            this.going.set(projectId, { cancel, done, total });
            onChange();
        };
        tell(0, 0);
        try {
            const { account, api } = await signedIn();
            const copies = this.copiesOf(account, projectId);
            const chosen = await choose({ account, api, copies });
            cancel.signal.throwIfAborted();
            const restored = await restore({ projectId, ...chosen, reuseFrom: copies.map(({ file }) => dirname(file)) }, { signal: cancel.signal, onProgress: tell });
            await refresh();
            return restored;
        } catch (error) {
            if (!cancel.signal.aborted) throw error;
            return null;
        } finally {
            this.going.delete(projectId);
        }
    }

    private chosenFolder(account: string, projectId: string): string | undefined {
        return this.chosen.get(`${account}:${projectId}`);
    }

    /** The followed folder the project is in, or else the first one. */
    private usualFolder(copies: readonly WorkingCopy[]): string {
        const folders = this.options.folders.paths();
        const folder = folders.find((path) => copies.some(({ file }) => isInside(file, path))) ?? folders[0];
        if (folder === undefined) throw new Refused("Ajoute d’abord un dossier : le projet ira dedans.");
        return folder;
    }

    private copiesOf(account: string, projectId: string): readonly WorkingCopy[] {
        return this.options.workingCopies.list().filter((copy) => copy.account === account && copy.project_id === projectId);
    }

    /** The project's file that can become this version. null: none is there. */
    private async fileFor(files: VersionFiles, copies: readonly WorkingCopy[]): Promise<string | null> {
        const here = await this.workedOn(copies);
        return here && canReplace(files, here.file) ? here.file : null;
    }

    private async workedOn(copies: readonly WorkingCopy[]): Promise<WorkingCopy | null> {
        const there = new Set<string>();
        for (const { file } of copies) if (await this.options.isThere(file)) there.add(file);
        return fileWorkedOn(copies, ({ file }) => there.has(file));
    }

    private async newerRelease(daw: DawModule | null, savedWith: string | null): Promise<RestorePlan["newer"]> {
        return (savedWith !== null && (await daw?.newerRelease?.(savedWith, this.options.applications))) || null;
    }
}

const labelOf = (number: number | null) => (number === null ? null : `V${number}`);

const uncheckedIn = (unread: string | null): string | null => (unread === null ? null : `Ses samples n’ont pas pu être vérifiés : ${unread}`);

/** Saved without its samples, the project could lose where they are: the user is told before it is opened. null when they are all there. */
export function samplesWarning({ folder, projectFile, missing, uncorrected, unread }: Restored, isOpened: boolean): string | null {
    const names = [...missing, ...uncorrected];
    if (names.length === 0 && unread === null) return null;
    const shown = names.slice(0, NAMES_SHOWN).join(", ") + (names.length > NAMES_SHOWN ? ` et ${names.length - NAMES_SHOWN} de plus` : "");
    const where = folder === null ? `La version est dans ${basename(projectFile)}` : `La version est dans le dossier ${basename(dirname(projectFile))}`;
    return [
        isOpened ? `${where}, mais n’a pas été ouverte : tu peux le faire depuis les fichiers du projet.` : `${where}.`,
        names.length > 0 && `Il manque peut-être des samples : ${shown}.`,
        uncheckedIn(unread),
    ]
        .filter(Boolean)
        .join(" ");
}

async function lastVersion(projectId: string, branchId: string | undefined, api: Pick<ApiClient, "listBranches" | "listVersions">): Promise<{ versionId: string; branchId: string }> {
    const branches = await api.listBranches(projectId);
    // The branch the user was on, if it is still there.
    const branch = branches.find(({ id }) => id === branchId) ?? mainOf(branches);
    const [latest] = branch ? await api.listVersions(branch.id, { limit: 1 }) : [];
    const versionId = latest?.id ?? branch?.start_version_id;
    if (!branch || !versionId) throw new Refused("Ce projet n’a pas encore de version.");
    // Its saves go on this branch, even when it only has the version it starts from: that one is on another.
    return { versionId, branchId: branch.id };
}
