// The projects on this computer as the Local pages show them, and what can be done with them.
import { stat } from "node:fs/promises";
import { basename, dirname, extname } from "node:path";
import type { LocalProjects as Shown, ProjectAction, ProjectFile, WaitingVersion, WatchedFolder } from "../../shared/projects";
import type { ApiClient } from "../api/client";
import { ApiError } from "../api/errors";
import { isCheckedAtStart, type AutoSave, type PendingFile } from "../autosave";
import { mainOf } from "../autosave/match";
import { dawFor, openProject } from "../daws";
import { Drives } from "../files/drives";
import { isInside } from "../files/folderFiles";
import { pathKey } from "../files/manifest";
import { RestoreError, type Restored, type RestoreOptions, type RestoreRequest } from "../restores";
import { SaveError, type QueuedSave, type SaveQueue, type Sent } from "../saves";
import type { VersionNames } from "../versionNames";
import type { WorkingCopies, WorkingCopy } from "../workingCopies";
import { presenceOf, type Presence } from "./presence";
import { projectCards, type Card } from "./projectCards";
import { ServerView } from "./serverView";
import { FolderRefused, folderLabel, type WatchedFolders } from "./watchedFolders";

/** What the system asks the user. Both give null when they choose nothing. */
export interface Dialogs {
    chooseFolder(): Promise<string | null>;
    /** `extensions` without the dot. */
    chooseFile(options: { extensions: readonly string[]; dawName: string }): Promise<string | null>;
}

export interface LocalProjectsOptions {
    workingCopies: WorkingCopies;
    queue: Pick<SaveQueue, "list" | "approve" | "retry" | "discard">;
    autoSave: Pick<AutoSave, "list" | "answer" | "saved">;
    names: Pick<VersionNames, "numberOf" | "knownNumber">;
    folders: WatchedFolders;
    signedIn: () => Promise<{ account: string; api: Pick<ApiClient, "listProjects" | "listBranches" | "listVersions" | "listActivity"> }>;
    knownAccount: () => string | null;
    restore: (request: RestoreRequest, options: Pick<RestoreOptions, "signal" | "onProgress">) => Promise<Restored>;
    setMessage: (versionId: string, message: string | null) => Promise<void>;
    /** Looks at the folders to follow again. */
    watch: () => void;
    /** The user's own folder. */
    home: string;
    onChange: () => void;
}

/** What the user can't do, and why: to show as it is. */
class Refused extends Error {}

interface Restoring {
    cancel: AbortController;
    done: number;
    total: number;
}

export class LocalProjects {
    private readonly server: ServerView;
    private readonly drives = new Drives();
    /** By project. */
    private readonly restores = new Map<string, Restoring>();
    private readonly uncorrected = new Map<string, readonly string[]>();
    private isCounting = false;

    /** Those changed since the app started. */
    private readonly messages = new Map<string, { account: string; message: string | null }>();

    constructor(private readonly options: LocalProjectsOptions) {
        const { signedIn, workingCopies, onChange } = options;
        this.server = new ServerView({ signedIn, copies: () => workingCopies.list(), onChange });
    }

    /** As far as is known now. `refresh` asks StemHub. */
    async read(): Promise<Shown> {
        const account = this.options.knownAccount();
        const folders = await this.foldersShown(account === null ? [] : this.copiesOf(account));
        if (account === null) return { cards: [], elsewhere: [], files: [], waiting: [], messages: {}, folders, isChecked: this.server.problem !== null, problem: this.server.problem };
        const copies = this.copiesOf(account);
        const server = this.server.get(account);
        const queued = this.options.queue.list().filter(({ save }) => save.account === account);
        const presence = await presenceOf(copies.map(({ file }) => file), this.drives);
        const cards = projectCards({
            account,
            now: Date.now(),
            copies,
            queued,
            pending: this.pendingOf(account),
            presence,
            server,
            restoring: this.restores,
            uncorrected: this.uncorrected,
            labelOf: this.labelOf,
        });
        const here = new Set(copies.map(({ project_id }) => project_id));
        return {
            cards: this.numbered(cards),
            elsewhere: (server?.projects ?? [])
                .filter(({ id }) => !here.has(id))
                .map(({ id, name }) => ({ projectId: id, name, restoring: this.progressOf(id) }))
                .toSorted((a, b) => a.name.localeCompare(b.name)),
            files: copies.map((copy) => this.fileShown(copy, presence)),
            waiting: queued.map(waitingShown),
            messages: Object.fromEntries([...this.messages].flatMap(([versionId, changed]) => (changed.account === account ? [[versionId, changed.message]] : []))),
            folders,
            isChecked: server !== null || this.server.problem !== null,
            problem: this.server.problem,
        };
    }

    /** Asks StemHub what is new. */
    refresh(): Promise<void> {
        return this.server.refresh();
    }

    sent({ version }: Sent): void {
        this.server.sent(version);
    }

    /** A version was given another message, by any window. */
    described(versionId: string, message: string | null): void {
        const account = this.options.knownAccount();
        if (account === null) return;
        this.messages.set(versionId, { account, message });
        this.options.onChange();
    }

    /** Gives why it couldn't be done, or null. */
    async act(action: ProjectAction, dialogs: Dialogs, openPath: (file: string) => Promise<string>): Promise<string | null> {
        try {
            await this.run(action, dialogs, openPath);
            return null;
        } catch (error) {
            const isExpected = [ApiError, SaveError, RestoreError, FolderRefused, Refused].some((kind) => error instanceof kind);
            if (!isExpected) console.error(`Couldn't ${action.type}:`, error);
            return isExpected ? (error as Error).message : "Something went wrong. Try again.";
        } finally {
            this.options.onChange();
        }
    }

    /** The user changes, or the app quits. */
    cancelRestores(): void {
        for (const { cancel } of this.restores.values()) cancel.abort();
    }

    private async run(action: ProjectAction, dialogs: Dialogs, openPath: (file: string) => Promise<string>): Promise<void> {
        const { queue, autoSave, folders, watch } = this.options;
        switch (action.type) {
            case "open":
                return this.open(action.file, openPath);
            case "open_version":
                return this.openVersion(action.projectId, action.versionId, openPath);
            case "set_message":
                if (this.isTheirs(action.versionId)) throw new Refused("This version was saved with another account.");
                return this.options.setMessage(action.versionId, action.message);
            case "stop":
                return this.follow(action.projectId, false);
            case "resume":
                return this.follow(action.projectId, true);
            case "restore":
                return tellUnread(await this.restore(action.projectId));
            case "cancel_restore":
                return this.restores.get(action.projectId)?.cancel.abort();
            case "approve":
            case "retry":
            case "discard":
                if (!this.isMine(action.versionId)) return;
                await queue[action.type](action.versionId);
                // The file goes back to the version before: how that one compares may not be known.
                if (action.type === "discard") void this.refresh();
                return;
            case "answer":
                return autoSave.answer(action.file, action.projectId);
            case "locate":
                return this.locate(action.file, dialogs);
            case "add_folder": {
                const folder = await dialogs.chooseFolder();
                if (folder !== null) await folders.add(folder);
                return watch();
            }
            case "remove_folder":
                await folders.remove(action.path);
                return watch();
        }
    }

    private async open(file: string, openPath: (file: string) => Promise<string>): Promise<void> {
        const { file: known } = this.copyOf(file);
        // The words are for the user.
        await openProject(known, openPath).catch((cause: unknown) => {
            throw new Refused(cause instanceof Error ? cause.message : String(cause), { cause });
        });
    }

    /** The version itself, never the user's file changed into it: its own folder, unless a file here holds it. */
    private async openVersion(projectId: string, versionId: string, openPath: (file: string) => Promise<string>): Promise<void> {
        const holding = this.copiesOf(this.account()).filter((copy) => copy.project_id === projectId && copy.version_id === versionId && !isOther(copy));
        const presence = await presenceOf(holding.map(({ file }) => file), this.drives);
        const there = holding.filter(({ file }) => presence.get(file)?.isThere);
        // One the user stopped versioning may have changed since.
        const here = there.find(({ stopped }) => !stopped) ?? there[0];
        if (here) return this.open(here.file, openPath);
        if (this.restores.has(projectId)) throw new Refused("This project is being restored already. Wait for it to end, or cancel it.");
        const restored = await this.restore(projectId, versionId);
        if (restored === null) return;
        const missing = [...restored.missing, ...restored.uncorrected];
        // Saved without them, the project could lose where they are: the user is told first.
        if (missing.length > 0) {
            throw new Refused(`The version is in the folder ${basename(dirname(restored.projectFile))}, but wasn't opened: samples may be missing (${namesOf(missing)}). You can open it from the project's files.`);
        }
        await this.open(restored.projectFile, openPath);
        tellUnread(restored);
    }

    /** Stops or starts making versions of a project's files. What StemHub has of it stays there. */
    private async follow(projectId: string, isFollowed: boolean): Promise<void> {
        const { workingCopies, autoSave } = this.options;
        const files = this.copiesOf(this.account()).filter(({ project_id }) => project_id === projectId);
        const keys = new Set(files.map(({ file }) => pathKey(file)));
        await workingCopies.update((copy) => (keys.has(pathKey(copy.file)) ? { ...copy, stopped: !isFollowed } : copy));
        if (!isFollowed) return;
        // What was saved meanwhile, except after a version they discarded: only their DAW sends that again.
        for (const copy of files.filter(isCheckedAtStart)) {
            const isThere = await this.drives.ask(copy.file, () => stat(copy.file).then((stats) => stats.isFile(), () => false));
            if (isThere) autoSave.saved(copy.file, Date.now());
        }
    }

    private async locate(file: string, dialogs: Dialogs): Promise<void> {
        const { workingCopies, autoSave, watch } = this.options;
        const copy = this.copyOf(file);
        const daw = dawFor(copy.file);
        const extension = extname(copy.file).toLowerCase();
        const chosen = await dialogs.chooseFile({ extensions: [extension.slice(1)], dawName: daw?.name ?? "Projects" });
        if (chosen === null) return;
        if (extname(chosen).toLowerCase() !== extension || dawFor(chosen) !== daw) throw new Refused(`Choose a ${extension} file.`);
        const other = workingCopies.find(chosen);
        if (other && (other.project_id !== copy.project_id || other.account !== copy.account)) throw new Refused(`${basename(chosen)} already belongs to another project.`);
        await workingCopies.move(copy.file, chosen);
        watch();
        // It may have changed since it was moved.
        if (isCheckedAtStart(other ?? copy)) autoSave.saved(chosen, Date.now());
    }

    /** Brings a version to this computer, or else the project's last one, in a new folder. null: cancelled, or one is on its way already. */
    private async restore(projectId: string, wanted?: string): Promise<Restored | null> {
        if (this.restores.has(projectId)) return null;
        const restoring: Restoring = { cancel: new AbortController(), done: 0, total: 0 };
        this.restores.set(projectId, restoring);
        this.options.onChange();
        const { signal } = restoring.cancel;
        try {
            const { account, api } = await this.options.signedIn();
            const copies = this.copiesOf(account).filter(({ project_id }) => project_id === projectId);
            const versionId = wanted ?? (await lastVersion(projectId, copies[0]?.branch_id, api));
            signal.throwIfAborted();
            const request = { projectId, versionId, parentFolder: this.folderFor(copies), reuseFrom: copies.map(({ file }) => dirname(file)) };
            const onProgress = (done: number, total: number) => {
                this.restores.set(projectId, { ...restoring, done, total });
                this.options.onChange();
            };
            const restored = await this.options.restore(request, { signal, onProgress });
            this.uncorrected.set(restored.projectFile, [...restored.missing, ...restored.uncorrected]);
            await this.refresh();
            return restored;
        } catch (error) {
            if (!signal.aborted) throw error;
            return null;
        } finally {
            this.restores.delete(projectId);
        }
    }

    /** The followed folder the project is in, or else the first one. */
    private folderFor(copies: readonly WorkingCopy[]): string {
        const folders = this.options.folders.paths();
        const folder = folders.find((path) => copies.some(({ file }) => isInside(file, path))) ?? folders[0];
        if (folder === undefined) throw new Refused("Add a folder first: the project will go there.");
        return folder;
    }

    /** Only the first project shows its number: counting a branch takes a while. */
    private numbered(cards: readonly Card[]): Shown["cards"] {
        const first = cards.find(({ branchId }) => branchId !== null);
        return cards.map(({ branchId, version, ...card }) => {
            if (version === null) return { ...card, version };
            const number = card.id === first?.id && branchId !== null ? this.numberOf(branchId, version.id) : null;
            return { ...card, version: { number, savedAt: version.savedAt } };
        });
    }

    /** null while it is being counted: `onChange` tells once it is known. */
    private numberOf(branchId: string, versionId: string): number | null {
        const { names, queue, onChange } = this.options;
        const number = names.knownNumber(branchId, versionId);
        if (number !== null || this.isCounting || this.server.problem !== null) return number;
        this.isCounting = true;
        const saves = queue.list().map(({ save }) => save);
        void names.numberOf(branchId, versionId, saves).then((counted) => {
            this.isCounting = false;
            if (counted !== null) onChange();
        });
        return null;
    }

    /** The usual folders only show once they are there. */
    private async foldersShown(copies: readonly WorkingCopy[]): Promise<readonly WatchedFolder[]> {
        const projectsIn = (folder: string) => new Set(copies.flatMap(({ file, project_id }) => (isInside(file, folder) ? [project_id] : []))).size;
        const folders = this.options.folders.list().map(async ({ path, isAdded }) => {
            const isShown = isAdded || (await this.drives.ask(path, () => stat(path).then((stats) => stats.isDirectory(), () => false)));
            return isShown ? [{ path, isAdded, label: this.labelOf(path), projectCount: projectsIn(path) }] : [];
        });
        return (await Promise.all(folders)).flat();
    }

    private fileShown(copy: WorkingCopy, presence: ReadonlyMap<string, Presence>): ProjectFile {
        const { file, project_id, branch_id, version_id, stopped } = copy;
        return {
            file,
            name: basename(file),
            folder: basename(dirname(file)),
            projectId: project_id,
            branchId: branch_id,
            versionId: version_id,
            isOther: isOther(copy),
            dawName: dawFor(file)?.name ?? null,
            isThere: presence.get(file)?.isThere === true,
            isStopped: stopped === true,
        };
    }

    private readonly labelOf = (folder: string): string => folderLabel(folder, this.options.home);

    private progressOf(projectId: string): { done: number; total: number } | null {
        const restoring = this.restores.get(projectId);
        return restoring ? { done: restoring.done, total: restoring.total } : null;
    }

    private account(): string {
        const account = this.options.knownAccount();
        if (account === null) throw new Refused("You are signed out. Log in again.");
        return account;
    }

    private copiesOf(account: string): readonly WorkingCopy[] {
        return this.options.workingCopies.list().filter((copy) => copy.account === account);
    }

    /** Without another user's files, nor the questions asked to them. */
    private pendingOf(account: string): readonly PendingFile[] {
        const isTheirs = (file: string) => (this.options.workingCopies.find(file)?.account ?? account) !== account;
        return this.options.autoSave.list().filter(({ file, state, askedFor }) => !isTheirs(file) && (state !== "unsure" || askedFor === account));
    }

    /** Only a project of the user signed in: the page can't name any other file. */
    private copyOf(file: string): WorkingCopy {
        const copy = this.options.workingCopies.find(file);
        if (copy?.account !== this.account()) throw new Refused("StemHub doesn't know this project any more.");
        return copy;
    }

    private isMine(versionId: string): boolean {
        return this.queuedAs(versionId)?.save.account === this.account();
    }

    /** Not sent yet, and another user's. */
    private isTheirs(versionId: string): boolean {
        const queued = this.queuedAs(versionId);
        return queued !== undefined && queued.save.account !== this.account();
    }

    private queuedAs(versionId: string): QueuedSave | undefined {
        return this.options.queue.list().find(({ save }) => save.version.version_id === versionId);
    }
}

/** Its contents aren't those of its version: that is what is left of a version the user discarded. */
const isOther = ({ version_id, sha256 }: WorkingCopy) => version_id !== null && sha256 === null;

const NAMES_SHOWN = 3;

const waitingShown = ({ save }: QueuedSave): WaitingVersion => ({
    versionId: save.version.version_id,
    projectId: save.project_id,
    branchId: save.branch_id,
    message: save.version.message,
    savedAt: save.created_at,
    dawName: save.version.manifest.daw.name,
    fileName: basename(save.project_file),
});

/** The first few, to show in a sentence. */
function namesOf(names: readonly string[]): string {
    const shown = names.slice(0, NAMES_SHOWN).join(", ");
    return names.length > NAMES_SHOWN ? `${shown} and ${names.length - NAMES_SHOWN} more` : shown;
}

function tellUnread(restored: Restored | null): void {
    if (restored?.unread) throw new Refused(`The project is restored, but its samples couldn't be checked: ${restored.unread}`);
}

async function lastVersion(projectId: string, branchId: string | undefined, api: Pick<ApiClient, "listBranches" | "listVersions">): Promise<string> {
    const branches = await api.listBranches(projectId);
    // The branch the user was on, if it is still there.
    const branch = branches.find(({ id }) => id === branchId) ?? mainOf(branches);
    const [latest] = branch ? await api.listVersions(branch.id, { limit: 1 }) : [];
    if (!latest) throw new Refused("This project has no version yet.");
    return latest.id;
}
