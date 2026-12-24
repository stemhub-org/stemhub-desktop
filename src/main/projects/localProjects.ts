// The projects on this computer as the Local pages show them, and what can be done with them.
import { stat } from "node:fs/promises";
import { basename, dirname, extname } from "node:path";
import type { FoundFile, LocalProjects as Shown, ProjectAction, ProjectFile, ReplaceMain, RestorePlan, RestoreRequested, WaitingVersion, WatchedFolder } from "../../shared/projects";
import type { ApiClient } from "../api/client";
import { isCheckedAtStart, type AutoSave, type PendingFile } from "../autosave";
import { dawFor, openProject } from "../daws";
import { Drives } from "../files/drives";
import { isInside } from "../files/folderFiles";
import { pathKey } from "../files/manifest";
import type { QueuedSave, SaveQueue, Sent } from "../saves";
import type { VersionNames } from "../versionNames";
import type { WorkingCopies, WorkingCopy } from "../workingCopies";
import { startBranch } from "./branches";
import { deleteBranch } from "./deleteBranch";
import { describeFound, lookForProjects, type Found } from "./foundFiles";
import { NewProjects } from "./newProject";
import { presenceOf, type Presence } from "./presence";
import { projectCards, type Card } from "./projectCards";
import { ProjectRestores, samplesWarning, type ProjectRestoresOptions } from "./projectRestores";
import { problemOf, Refused } from "./refused";
import { replaceMain } from "./replaceMain";
import { ServerView } from "./serverView";
import { folderLabel, type WatchedFolders } from "./watchedFolders";

/** What the system asks the user. Both give null when they choose nothing. */
export interface Dialogs {
    /** projects: where they are, to follow them. restore: where one is to go. */
    chooseFolder(purpose: "projects" | "restore"): Promise<string | null>;
    /** `extensions` without the dot. */
    chooseFile(options: { extensions: readonly string[]; dawName: string }): Promise<string | null>;
}

export interface LocalProjectsOptions extends Pick<ProjectRestoresOptions, "restore" | "applications"> {
    workingCopies: WorkingCopies;
    queue: Pick<SaveQueue, "list" | "save" | "approve" | "retry" | "discard" | "moveToBranch" | "moveToProject" | "removeProject">;
    autoSave: Pick<AutoSave, "list" | "answer" | "saved" | "send" | "dismiss" | "drop" | "dropGone" | "isOthers">;
    names: Pick<VersionNames, "numberOf" | "knownNumber">;
    folders: WatchedFolders;
    signedIn: () => Promise<{ account: string; api: Pick<ApiClient, "listProjects" | "createProject" | "listBranches" | "listVersions" | "listActivity" | "getVersion" | "createBranch" | "deleteBranch" | "listPullRequests" | "createPullRequest" | "acceptPullRequest" | "closePullRequest"> }>;
    knownAccount: () => string | null;
    setMessage: (versionId: string, message: string | null) => Promise<void>;
    /** Looks at the folders to follow again. */
    watch: () => void;
    /** The user's own folder. */
    home: string;
    onChange: () => void;
    /** StemHub answers again: what waits can be tried at once. */
    onBack: () => void;
}

export class LocalProjects {
    private readonly server: ServerView;
    private readonly drives = new Drives();
    /** Apart: a big folder would keep the others waiting. */
    private readonly lookingDrives = new Drives();
    private readonly restores: ProjectRestores;
    private isCounting = false;

    /** Those changed since the app started. */
    private readonly messages = new Map<string, { account: string; message: string | null }>();

    private readonly newProjects: NewProjects;

    /** Those this user can pick. */
    private lastFound: { account: string; files: readonly Found[] } | null = null;
    private lookCount = 0;

    constructor(private readonly options: LocalProjectsOptions) {
        const { signedIn, workingCopies, onChange, onBack } = options;
        this.newProjects = new NewProjects(options.queue);
        this.restores = new ProjectRestores({ ...options, refresh: () => this.refresh(), isThere: (file) => this.isThere(file) });
        this.server = new ServerView({ signedIn, copies: () => workingCopies.list(), onChange, onBack });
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
        const restoring = this.restores.progress;
        const cards = projectCards({
            account,
            now: Date.now(),
            copies,
            queued,
            pending: this.pendingOf(account),
            presence,
            server,
            restoring,
            labelOf: this.labelOf,
        });
        const here = new Set(copies.map(({ project_id }) => project_id));
        return {
            cards: this.numbered(cards),
            elsewhere: (server?.projects ?? [])
                .filter(({ id }) => !here.has(id))
                .map(({ id, name }) => ({ projectId: id, name, restoring: restoring.get(id) ?? null }))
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
    async refresh(): Promise<void> {
        await Promise.all([this.server.refresh(), this.options.autoSave.dropGone()]);
    }

    /** The project files already in the folders to follow. null while it isn't known who signed in. */
    async found(): Promise<readonly FoundFile[] | null> {
        const { folders, workingCopies, knownAccount } = this.options;
        const account = knownAccount();
        if (account === null) return null;
        const look = (this.lookCount += 1);
        const all = await lookForProjects(folders.paths(), this.lookingDrives);
        // Someone else signed in meanwhile.
        if (knownAccount() !== account) return null;
        const files = all.filter(({ file }) => !this.options.autoSave.isOthers(file));
        if (look === this.lookCount) this.lastFound = { account, files };
        const projects = this.server.get(account)?.projects ?? [];
        return files.flatMap((found) => describeFound(found, workingCopies.find(found.file), account, projects) ?? []);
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
            return problemOf(error, action.type);
        } finally {
            this.options.onChange();
        }
    }

    /** Another one signed in, or out. */
    userChanged(): void {
        this.cancelRestores();
        // It was about the session before.
        this.server.problem = null;
    }

    /** The user changes, or the app quits. */
    cancelRestores(): void {
        this.restores.cancelAll();
    }

    private async run(action: ProjectAction, dialogs: Dialogs, openPath: (file: string) => Promise<string>): Promise<void> {
        const { queue, autoSave, folders, watch } = this.options;
        switch (action.type) {
            case "open":
                return this.open(action.file, openPath);
            case "restore_version":
                return this.restoreVersion(action, openPath);
            case "new_branch":
                return this.startBranch(action);
            case "replace_main":
                return this.replaceMain(action);
            case "delete_branch":
                return this.deleteBranch(action.projectId, action.branchId);
            case "choose_restore_folder": {
                const account = this.account();
                const folder = await dialogs.chooseFolder("restore");
                if (folder !== null) this.restores.chooseFolder(account, action.projectId, folder);
                return;
            }
            case "set_message":
                if (this.isTheirs(action.versionId)) throw new Refused("Cette version vient d’un autre compte.");
                return this.options.setMessage(action.versionId, action.message);
            case "stop":
                return this.follow(action.projectId, false);
            case "resume":
                return this.follow(action.projectId, true);
            case "restore":
                return this.restoreLatest(action.projectId);
            case "cancel_restore":
                return this.restores.cancel(action.projectId);
            case "seen_own_branch":
                return this.seenOwnBranch(action.projectId);
            case "new_project":
                return this.newProject(action.file, action.unsent);
            case "remove_project":
                return this.removeProject(action.projectId, action.unsent);
            case "remove_file":
                return this.removeFile(action.file);
            case "approve":
            case "retry":
                if (this.isMine(action.versionId)) await queue[action.type](action.versionId);
                return;
            case "discard":
                if (this.isTheirs(action.versionId)) return;
                if (!(await queue.discard(action.versionId))) throw new Refused("Trop tard pour supprimer cette version : elle est peut-être déjà sur StemHub.");
                // The file goes back to the version before: how that one compares may not be known.
                void this.refresh();
                return;
            case "answer":
                return autoSave.answer(action.file, action.projectId);
            case "dismiss":
                return autoSave.dismiss(action.file);
            case "send_files":
                return this.sendFiles(action.files);
            case "locate":
                return this.locate(action.file, dialogs);
            case "add_folder": {
                const folder = await dialogs.chooseFolder("projects");
                if (folder !== null) await folders.add(folder);
                return watch();
            }
            case "follow_folder":
                await folders.turnOn(action.path);
                return watch();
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

    private async startBranch({ file, versionId, name }: Extract<ProjectAction, { type: "new_branch" }>): Promise<void> {
        const { signedIn, queue } = this.options;
        const { api } = await signedIn();
        // Even when it ends badly, the branch may be there.
        await startBranch({ copy: this.copyOf(file), versionId, name }, api, queue).finally(() => this.refresh());
    }

    private async replaceMain(asked: ReplaceMain): Promise<void> {
        const { signedIn, queue } = this.options;
        const { account, api } = await signedIn();
        await replaceMain(asked, account, this.copiesOf(account), api, queue).finally(() => this.refresh());
    }

    private async deleteBranch(projectId: string, branchId: string): Promise<void> {
        const { signedIn, queue } = this.options;
        const { api } = await signedIn();
        await deleteBranch(projectId, branchId, api, queue).finally(() => this.refresh());
    }

    private async removeProject(projectId: string, unsent: number): Promise<void> {
        const { queue, autoSave, watch } = this.options;
        const account = this.account();
        const files = this.copiesOf(account).filter((copy) => copy.project_id === projectId).map(({ file }) => file);
        if (!(await queue.removeProject({ account, projectId, unsent }))) throw new Refused("Ce projet a encore des versions à envoyer : elles seraient perdues. Réessaie plus tard.");
        autoSave.drop(files);
        watch();
    }

    private async removeFile(file: string): Promise<void> {
        const { queue, autoSave, workingCopies, watch } = this.options;
        const copy = this.copyOf(file);
        if (await this.isThere(copy.file)) throw new Refused(`${basename(file)} est de nouveau là.`);
        const key = pathKey(copy.file);
        if (queue.list().some(({ save }) => pathKey(save.project_file) === key)) throw new Refused(`${basename(file)} a encore des versions à envoyer. Réessaie une fois envoyées.`);
        await workingCopies.remove((other) => pathKey(other.file) === key);
        autoSave.drop([copy.file]);
        watch();
    }

    private async seenOwnBranch(projectId: string): Promise<void> {
        const account = this.account();
        await this.options.workingCopies.update((copy) => {
            const { split_from: _split, ...seen } = copy;
            return copy.account === account && copy.project_id === projectId ? seen : copy;
        });
    }

    private async newProject(file: string, unsent: number): Promise<void> {
        const { api } = await this.options.signedIn();
        const { project_id: goneId } = this.copyOf(file);
        if (!(await this.isThere(file))) throw new Refused(`${basename(file)} est introuvable. Localise-le d’abord.`);
        const copy = this.copyOf(file);
        // Asked twice: it is done.
        if (copy.project_id !== goneId) return;
        await this.newProjects.make(copy, unsent, api).finally(() => this.refresh());
    }

    private readonly isThere = async (file: string): Promise<boolean> => (await this.drives.ask(file, () => stat(file).then((stats) => stats.isFile(), () => false))) === true;

    /** What restoring a version would do, or why it can't be. */
    async planRestore(version: RestoreRequested): Promise<RestorePlan | { problem: string }> {
        return this.restores.plan(version).catch((error: unknown) => ({ problem: problemOf(error, "plan a restore") }));
    }

    private async restoreVersion({ then, file, isOpened, ...version }: Extract<ProjectAction, { type: "restore_version" }>, openPath: (file: string) => Promise<string>): Promise<void> {
        const restored = await this.restores.restore(version, then, file);
        if (restored === null) return;
        warn(samplesWarning(restored, isOpened));
        if (isOpened) await this.open(restored.projectFile, openPath);
    }

    private async restoreLatest(projectId: string): Promise<void> {
        const restored = await this.restores.restoreLatest(projectId);
        if (restored === null) return;
        warn(await this.restores.warningOf(restored));
    }

    /** Stops or starts making versions of a project's files. What StemHub has of it stays there. */
    private async follow(projectId: string, isFollowed: boolean): Promise<void> {
        const { workingCopies, autoSave } = this.options;
        const files = this.copiesOf(this.account()).filter(({ project_id, listen_only }) => project_id === projectId && !listen_only);
        const keys = new Set(files.map(({ file }) => pathKey(file)));
        await workingCopies.update((copy) => (keys.has(pathKey(copy.file)) ? { ...copy, stopped: !isFollowed } : copy));
        if (!isFollowed) return;
        // What was saved meanwhile, except after a version they discarded: only their DAW sends that again.
        for (const copy of files.filter(isCheckedAtStart)) {
            if (await this.isThere(copy.file)) autoSave.saved(copy.file, Date.now());
        }
    }

    /** Only those found: the page can't name any other file. */
    private async sendFiles(files: readonly string[]): Promise<void> {
        const asked = new Set(files.map(pathKey));
        const { autoSave, folders, workingCopies, knownAccount } = this.options;
        const found = this.lastFound?.account === knownAccount() ? (this.lastFound?.files ?? []) : [];
        const followed = folders.paths();
        const isFree = (file: string) => followed.some((folder) => isInside(file, folder)) && workingCopies.find(file) === null && !autoSave.isOthers(file);
        const picked = found.filter(({ file }) => asked.has(pathKey(file)) && isFree(file));
        // The oldest first: "Song_2" goes on with "Song".
        if (picked.length > 0) await autoSave.send(picked.map(({ file, savedAt }) => ({ file, savedAt })).toReversed());
    }

    private async locate(file: string, dialogs: Dialogs): Promise<void> {
        const { workingCopies, autoSave, watch } = this.options;
        const copy = this.copyOf(file);
        const daw = dawFor(copy.file);
        const extension = extname(copy.file).toLowerCase();
        const chosen = await dialogs.chooseFile({ extensions: [extension.slice(1)], dawName: daw?.name ?? "Projets" });
        if (chosen === null) return;
        if (extname(chosen).toLowerCase() !== extension || dawFor(chosen) !== daw) throw new Refused(`Choisis un fichier ${extension}.`);
        const other = workingCopies.find(chosen);
        if (other && (other.project_id !== copy.project_id || other.account !== copy.account)) throw new Refused(`${basename(chosen)} appartient déjà à un autre projet.`);
        await workingCopies.move(copy.file, chosen);
        watch();
        // It may have changed since it was moved.
        if (isCheckedAtStart(other ?? copy)) autoSave.saved(chosen, Date.now());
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
        const folders = this.options.folders.list().map(async ({ path, dawName, isOn }) => {
            const isShown = dawName === null || (await this.drives.ask(path, () => stat(path).then((stats) => stats.isDirectory(), () => false)));
            return isShown ? [{ path, dawName, isOn, label: this.labelOf(path), projectCount: projectsIn(path) }] : [];
        });
        return (await Promise.all(folders)).flat();
    }

    private fileShown(copy: WorkingCopy, presence: ReadonlyMap<string, Presence>): ProjectFile {
        const { file, project_id, branch_id, version_id, stopped, listen_only, missing_samples } = copy;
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
            isListenOnly: listen_only === true,
            missingSamples: missing_samples ?? [],
        };
    }

    private readonly labelOf = (folder: string): string => folderLabel(folder, this.options.home);

    private account(): string {
        const account = this.options.knownAccount();
        if (account === null) throw new Refused("Ta session est terminée. Reconnecte-toi.");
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
        if (copy?.account !== this.account()) throw new Refused("StemHub ne connaît plus ce projet.");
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

const waitingShown = ({ save }: QueuedSave): WaitingVersion => ({
    versionId: save.version.version_id,
    projectId: save.project_id,
    branchId: save.branch_id,
    message: save.version.message,
    savedAt: save.created_at,
    dawName: save.version.manifest.daw.name,
    fileName: basename(save.project_file),
});

function warn(problem: string | null): void {
    if (problem !== null) throw new Refused(problem);
}
