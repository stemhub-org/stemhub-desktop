// Makes a version of each save the DAW does. A file the app doesn't know is
// matched with its project first; when that isn't sure, it waits for the user.
import { stat } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import type { ApiClient } from "../api/client";
import { ApiError } from "../api/errors";
import type { Project } from "../api/schemas";
import { codeOf, sha256OfFile } from "../files/disk";
import { pathKey } from "../files/manifest";
import { SaveError, type Prepared, type SaveQueue } from "../saves";
import { isFollowed, type WorkingCopies, type WorkingCopy } from "../workingCopies";
import { copyFor, mainOf, matchHere, matchOnline, projectNameFor, type Candidate } from "./match";
import type { SeenMark } from "./seenMark";

const RETRY_MS = 60_000;
/** The app is only told of a save once it is written: the mark stays behind. */
const SEEN_MARGIN_MS = 2 * 60_000;
const QUIT_WAIT_MS = 2_000;

export interface AutoSaveOptions {
    queue: Pick<SaveQueue, "save">;
    workingCopies: WorkingCopies;
    /** Fails like any request when it can't tell who is signed in. */
    signedIn: () => Promise<{ account: string; api: Pick<ApiClient, "listProjects" | "listBranches" | "listVersions" | "createProject"> }>;
    /** The id of the user signed in, or null when it isn't known. */
    knownAccount: () => string | null;
    seen: SeenMark;
    /** Whether new projects saved there go on StemHub. Elsewhere, only the known ones do. */
    isWatched: (file: string) => boolean;
    /** false while the app is still learning of known projects (the plugin's). Then `wake`. */
    isReady?: () => boolean;
    retryMs?: number;
    onChange?: () => void;
    onSaved?: (saved: AutoSaved) => void;
}

export interface AutoSaved extends Prepared {
    /** The project made for this file, at its first save. */
    newProject: Project | null;
    /** When the DAW saved it, in milliseconds: long ago if it had to wait, or if the app was closed. */
    savedAt: number;
}

export interface PendingFile {
    file: string;
    /** waiting: to be tried again (`problem` says what stopped it). unsure: for the user to `answer`. */
    state: "waiting" | "unsure";
    /** The projects it may belong to. It may always be a new one. */
    candidates: readonly Candidate[];
    problem: string | null;
    /** The account of the user the question is for, when unsure. */
    askedFor: string | null;
}

interface Item extends PendingFile {
    /** When the file was saved, in milliseconds. */
    savedAt: number;
    /** To be tried now. */
    isDue: boolean;
    /** The account of the user who said it is a new project. */
    newFor: string | null;
    /** Made for it already, by a try that was cut. */
    project: Project | null;
}

type Linked = { newProject: Project | null };

/**
 * Whether a file is looked at again at each start, whatever its date: one with a save to compare it with.
 * Not one already changed when the plugin's record was read, nor one whose save was discarded: only a save in the DAW sends those.
 */
export const isCheckedAtStart = (copy: WorkingCopy | null): boolean => copy !== null && copy.sha256 !== null;

const concernsEveryFile = (error: unknown) => error instanceof ApiError && (error.kind === "network" || error.kind === "signed_out");

export class AutoSave {
    /** The saves not made yet, in their order, by file. */
    private readonly items = new Map<string, Item>();
    /** The saves being copied. */
    private readonly saving = new Set<Promise<void>>();
    private readonly startedAt = Date.now();
    private matching: Promise<void> | null = null;
    private isClosed = false;
    /** In milliseconds, or null. */
    private pauseEnd: number | null = null;
    private pauseTimer: NodeJS.Timeout | undefined;
    private timer: NodeJS.Timeout | undefined;

    constructor(private readonly options: AutoSaveOptions) {}

    list(): readonly PendingFile[] {
        return [...this.items.values()].map(({ file, state, candidates, problem, askedFor }) => ({ file, state, candidates, problem, askedFor }));
    }

    /** The DAW saved this file, at `savedAt` (milliseconds). */
    saved(file: string, savedAt: number): void {
        const item = this.items.get(pathKey(file));
        // The answer to its question will save it as it is then.
        if (item && this.isAsked(item)) return;
        this.put(file, { state: "waiting", candidates: [], askedFor: null, savedAt, isDue: true });
        // Those that failed go first: the network may be back, and this file may follow one of them.
        for (const other of this.items.values()) if (other.state === "waiting" && other.problem !== null) this.put(other.file, { isDue: true });
        this.start();
    }

    /** The user says which project an unsure file belongs to: one of its candidates, or a new one (null). */
    async answer(file: string, projectId: string | null): Promise<void> {
        const item = this.items.get(pathKey(file));
        // Dealt with since, or asked to someone else.
        if (!item || !this.isAsked(item)) return;
        const candidate = item.candidates.find((one) => one.projectId === projectId);
        if (projectId !== null && !candidate) throw new Error("This file has no such project to choose.");
        if (candidate) {
            const user = await this.options.signedIn();
            if (user.account !== item.askedFor) return;
            await this.options.workingCopies.set(await copyFor(item.file, candidate, this.options.workingCopies, user));
        }
        if (!this.items.has(pathKey(file))) return;
        this.put(item.file, { state: "waiting", candidates: [], isDue: true, askedFor: null, newFor: projectId === null ? item.askedFor : null });
        this.start();
    }

    /** Until when no version is made, in milliseconds, or null. */
    get pausedUntil(): number | null {
        return this.pauseEnd !== null && Date.now() < this.pauseEnd ? this.pauseEnd : null;
    }

    /** Makes no version until then. The files saved meanwhile get one at the end, as they are by then. null: ends the pause. */
    pause(until: number | null): void {
        this.pauseEnd = until;
        this.timePause();
        this.start();
    }

    private timePause(): void {
        clearTimeout(this.pauseTimer);
        if (this.pauseEnd !== null) this.pauseTimer = setTimeout(() => this.pause(null), Math.max(0, this.pauseEnd - Date.now())).unref();
    }

    /** Tries everything again now: another user signed in, or the computer woke up. */
    wake(): void {
        // The timer doesn't count the time the computer sleeps.
        this.timePause();
        for (const item of this.items.values()) {
            if (!this.isAsked(item)) this.put(item.file, { state: "waiting", candidates: [], isDue: true, askedFor: null });
        }
        this.start();
    }

    /** What isn't done is found again at the next start. */
    async close(): Promise<void> {
        this.isClosed = true;
        clearTimeout(this.timer);
        clearTimeout(this.pauseTimer);
        await Promise.race([Promise.all([this.matching, ...this.saving]), sleep(QUIT_WAIT_MS, undefined, { ref: false })]);
        await this.mark();
    }

    private start(): void {
        if (this.isClosed) return;
        if (this.pausedUntil !== null) return this.notify();
        // The known ones don't wait for the server to tell about the others.
        for (const item of this.due()) if (this.isKnown(item)) void this.save(item.file);
        this.matching ??= this.matchAll().finally(() => {
            this.matching = null;
            // Told just as it ended.
            if (this.due().length > 0) this.start();
        });
        this.notify();
    }

    private due(): readonly Item[] {
        return [...this.items.values()].filter(({ isDue }) => isDue);
    }

    private isKnown({ file }: Pick<Item, "file">): boolean {
        return this.options.workingCopies.find(file) !== null;
    }

    /** Whether it waits for the answer of the user signed in. The projects of another one aren't for them. */
    private isAsked(item: Item): boolean {
        return item.state === "unsure" && item.askedFor === this.options.knownAccount() && !this.isKnown(item);
    }

    /** One at a time, in the order of the saves: "Song_2" needs to know what became of "Song". */
    private async matchAll(): Promise<void> {
        for (let item = this.due()[0]; item && !this.isClosed && this.pausedUntil === null; item = this.due()[0]) {
            await Promise.all(this.saving);
            this.put(item.file, { isDue: false });
            try {
                const linked = this.isKnown(item) ? { newProject: null } : await this.link(item);
                // Paused while it was looked for: it waits like the others.
                if (linked && this.pausedUntil !== null) this.put(item.file, { isDue: true });
                else if (linked) await this.save(item.file, linked);
            } catch (error) {
                await this.afterFailure(item.file, error);
                if (concernsEveryFile(error)) await this.waitTogether(error);
            }
        }
    }

    /** The files after one that couldn't reach the server: going on without it would put them out of order. */
    private async waitTogether(error: unknown): Promise<void> {
        for (const { file } of this.due()) {
            this.put(file, { isDue: false });
            await this.afterFailure(file, error);
        }
    }

    /** Records which project the file belongs to. null: it isn't sure, or the file isn't for StemHub. */
    private async link({ file, savedAt, newFor }: Item): Promise<Linked | null> {
        const { workingCopies, signedIn, knownAccount, isWatched, isReady } = this.options;
        if (isReady?.() === false) throw new ApiError("network", "Looking for the projects saved with the StemHub plugin.", { retryable: true });
        const unknown = { file, sha256: await sha256OfFile(file) };
        // A file never goes on with another user's project.
        const copiesOf = (id: string) => workingCopies.list().filter(({ account }) => account === id);
        const known = async (copy: WorkingCopy): Promise<Linked> => {
            await workingCopies.set(copy);
            return { newProject: null };
        };
        const account = knownAccount();
        const here = account === null || newFor === account ? null : matchHere(unknown, copiesOf(account));
        if (here) return known(here);
        const user = await signedIn();
        // The server has just told whose session it is.
        const isNew = newFor === user.account;
        const late = isNew || user.account === account ? null : matchHere(unknown, copiesOf(user.account));
        if (late) return known(late);
        if (!isNew) {
            const match = await matchOnline(unknown, copiesOf(user.account), user, this.claimed());
            if (match.kind === "sure") return known(match.copy);
            const candidates = match.kind === "unsure" ? match.candidates : [];
            if (candidates.length === 0 && !isWatched(file)) return this.forget(file);
            // Saved while the app was closed, maybe long ago: not sent as a new project without asking.
            if (candidates.length > 0 || savedAt < this.startedAt) return this.ask(file, candidates, user.account);
        }
        return this.isClosed ? null : this.newProject(file, user);
    }

    private async newProject(file: string, { account, api }: Awaited<ReturnType<AutoSaveOptions["signedIn"]>>): Promise<Linked> {
        const made = this.itemOf(file).project;
        const newProject = made?.owner_id === account ? made : await api.createProject(projectNameFor(file));
        this.put(file, { project: newProject });
        const main = mainOf(await api.listBranches(newProject.id));
        if (!main) throw new Error("The new project has no branch.");
        await this.options.workingCopies.set({ file, account, project_id: newProject.id, branch_id: main.id, version_id: null, sha256: null, approved_outside: [] });
        return { newProject };
    }

    private ask(file: string, candidates: readonly Candidate[], askedFor: string): null {
        this.put(file, { state: "unsure", candidates, askedFor, problem: null, isDue: false });
        this.notify();
        return null;
    }

    private forget(file: string): null {
        this.items.delete(pathKey(file));
        this.notify();
        return null;
    }

    private save(file: string, linked: Linked = { newProject: null }): Promise<void> {
        this.put(file, { isDue: false });
        const saving = this.trySaving(file, linked)
            .catch((error: unknown) => this.afterFailure(file, error))
            .finally(async () => {
                this.saving.delete(saving);
                await this.mark();
            });
        this.saving.add(saving);
        return saving;
    }

    private async trySaving(file: string, { newProject }: Linked): Promise<void> {
        const copy = this.options.workingCopies.find(file);
        if (copy && !isFollowed(copy)) return void this.forget(file);
        try {
            const { savedAt } = this.itemOf(file);
            const prepared = await this.options.queue.save({ projectFile: file, message: null });
            this.tell({ ...prepared, newProject, savedAt });
        } catch (error) {
            // Opened, copied or restored, but not changed.
            if (!(error instanceof SaveError && error.kind === "unchanged")) throw error;
        }
        // Unless it was saved again meanwhile.
        if (!this.items.get(pathKey(file))?.isDue) this.forget(file);
    }

    private async afterFailure(file: string, error: unknown): Promise<void> {
        const isGone = await stat(file).then(() => false, (cause: unknown) => codeOf(cause) === "ENOENT");
        // Renamed or deleted: under its new name, it is another file.
        if (isGone) return void this.forget(file);
        const isExpected = error instanceof ApiError || error instanceof SaveError;
        if (!isExpected) console.error(`Couldn't save ${file}:`, error);
        const problem = isExpected ? error.message : "Something went wrong while saving this project.";
        this.put(file, { problem });
        this.notify();
        const canRetry = error instanceof ApiError ? error.retryable : error instanceof SaveError && error.kind === "project_unreadable";
        if (!canRetry || this.isClosed) return;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.wake(), this.options.retryMs ?? RETRY_MS).unref();
    }

    /** The projects of this computer's files, those just made included: an empty one among them isn't free. */
    private claimed(): ReadonlySet<string> {
        const made = [...this.items.values()].flatMap(({ project }) => (project ? [project.id] : []));
        return new Set([...this.options.workingCopies.list().map(({ project_id }) => project_id), ...made]);
    }

    private itemOf(file: string): Item {
        return this.items.get(pathKey(file)) ?? { file, state: "waiting", candidates: [], problem: null, askedFor: null, savedAt: Date.now(), isDue: false, newFor: null, project: null };
    }

    private put(file: string, change: Partial<Item>): void {
        this.items.set(pathKey(file), { ...this.itemOf(file), ...change });
    }

    /** The saves before this were dealt with, except those checked at each start anyway. */
    private async mark(): Promise<void> {
        const { seen } = this.options;
        const now = Date.now();
        // Just started: what was saved with the app closed may not be found yet.
        if (now - this.startedAt < SEEN_MARGIN_MS) return;
        const pending = [...this.items.values()].filter(({ file }) => !isCheckedAtStart(this.options.workingCopies.find(file))).map(({ savedAt }) => savedAt);
        await seen.set(Math.max(seen.atStart, Math.min(now - SEEN_MARGIN_MS, ...pending)));
    }

    private tell(saved: AutoSaved): void {
        try {
            this.options.onSaved?.(saved);
        } catch (error) {
            console.error(`Couldn't tell of the save of ${saved.save.project_file}:`, error);
        }
    }

    private notify(): void {
        try {
            this.options.onChange?.();
        } catch (error) {
            console.error("Couldn't tell that the files waiting changed:", error);
        }
    }
}
