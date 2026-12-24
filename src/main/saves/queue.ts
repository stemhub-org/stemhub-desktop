// Every save goes through here: copied on this computer first, then sent when
// possible. Online or offline, after a crash or a network cut, the path is the same.
import { basename } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { ApiClient } from "../api/client";
import { ApiError } from "../api/errors";
import type { Version } from "../api/schemas";
import { sha256OfFile } from "../files/disk";
import { pathKey } from "../files/manifest";
import { isFollowed, type Held, type WorkingCopies, type WorkingCopy } from "../workingCopies";
import { BranchRefused, SaveError } from "./errors";
import { createOwnBranch, findOwnBranch, newBranchName } from "./newBranch";
import { messageOf, prepareSave, type Prepared } from "./prepare";
import { sendSave } from "./send";
import type { Save, SaveStore } from "./store";

const RETRY_DELAYS_MS = [5_000, 15_000, 60_000];
/** Sending again never makes a second version, so quitting doesn't wait for a slow server. */
const QUIT_WAIT_MS = 2_000;

/**
 * - waiting: to be sent as soon as possible (`problem` says what stopped the last try)
 * - sending
 * - needs_approval: holds samples from outside the project's folder that the user hasn't seen
 * - other_account: made by another user, who has to sign in
 * - failed: the server refused it; `retry` or `discard`
 */
export type QueuedState = "waiting" | "sending" | "needs_approval" | "other_account" | "failed";

export interface QueuedSave {
    save: Save;
    state: QueuedState;
    problem: string | null;
    /** While sending: how many of the files the server didn't have are uploaded. */
    progress: { done: number; total: number } | null;
}

export interface Sent {
    save: Save;
    version: Version;
}

/** The user signed in, and the API as them: it refuses to go on once someone else signs in. */
export interface SignedIn {
    account: string;
    api: Pick<ApiClient, "checkMissing" | "uploadFile" | "createVersion" | "updateMessage" | "createBranch" | "listBranches">;
}

export interface QueueOptions {
    store: SaveStore;
    workingCopies: WorkingCopies;
    /** Fails like any request when it can't tell who is signed in. */
    signedIn: () => Promise<SignedIn>;
    /** The id of the user signed in, or null when it isn't known yet, as offline. */
    knownAccount: () => string | null;
    documents: string;
    sharedFolders?: () => readonly string[];
    /** How long to wait after each failure in a row, in milliseconds. */
    retryDelays?: readonly number[];
    onChange?: () => void;
    /** `save.own_branch` is set when the version went to a new branch: to tell the user. */
    onSent?: (sent: Sent) => void;
}

export interface NewSave {
    projectFile: string;
    message: string | null;
    /** The version's id, if it was told already. */
    versionId?: string;
    /** Even if the file is as it was at its last version. */
    isForced?: boolean;
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
}

interface ProjectMove {
    account: string;
    goneId: string;
    projectId: string;
    branchId: string;
    /** The one that gets a version as it is. */
    file: string;
    unsent: number;
}

interface Item extends QueuedSave {
    failures: number;
    retryAt: number;
    /** Even the branch made for it was refused. */
    isBranchRefused: boolean;
    /** The server was asked to create it, and didn't refuse. */
    mayExist: boolean;
}

const idOf = (save: Save) => save.version.version_id;
/** Signed out: the next sign-in wakes the queue. */
const canRetry = (error: unknown): boolean => error instanceof ApiError && (error.retryable || error.kind === "signed_out");
const toItem = (save: Save): Item => ({ save, state: save.approved ? "waiting" : "needs_approval", problem: null, progress: null, failures: 0, retryAt: 0, isBranchRefused: false, mayExist: false });

export class SaveQueue {
    /** Oldest first. */
    private items: readonly Item[];
    private readonly closing = new AbortController();
    private current: { id: string; cancel: AbortController; ended: Promise<void> } | null = null;
    /** The saves being forgotten: not to be sent meanwhile. */
    private readonly discarding = new Set<string>();
    private lastTurn: Promise<unknown> = Promise.resolve();
    private lastRewrite: Promise<unknown> = Promise.resolve();
    private loop: Promise<void> = Promise.resolve();
    private interrupt: () => void = () => undefined;
    private isNudged = false;
    /** Those who wait for something to change. */
    private readonly waiting = new Set<() => void>();

    private constructor(
        private readonly options: QueueOptions,
        saves: readonly Save[],
    ) {
        this.items = saves.map(toItem);
    }

    /** Takes back the saves a crash or a restart left waiting, and starts sending. */
    static async open(options: QueueOptions): Promise<SaveQueue> {
        const { saves } = await options.store.list();
        const queue = new SaveQueue(options, saves);
        for (const { file, replacing } of options.workingCopies.list()) if (replacing) await queue.settled(file);
        await queue.catchUp();
        queue.loop = queue.run();
        return queue;
    }

    list(): readonly QueuedSave[] {
        return this.items.map(({ save, state, problem, progress }) => ({ save, state, problem, progress }));
    }

    /** Copies the project as it is now, to send it as soon as possible. Ends once the copy is safe. */
    save({ projectFile, message, versionId, isForced = false, signal, onProgress }: NewSave): Promise<Prepared> {
        // One at a time: the second save of a file builds on the first.
        return this.inTurn(async () => {
            signal?.throwIfAborted();
            const { store, workingCopies, documents, sharedFolders, knownAccount } = this.options;
            const copy = await this.settled(projectFile);
            if (!isForced && !(await isChanged(copy))) throw new SaveError("unchanged", "Rien n’a changé depuis la dernière version. Sauvegarde d’abord le projet dans ton logiciel.");
            const user = knownAccount();
            if (user !== null && user !== copy.account) throw new SaveError("other_account", "Ce fichier est suivi par un autre compte StemHub. Connecte-toi avec ce compte, ou choisis un de tes projets.");
            const request = {
                projectFile,
                message,
                versionId,
                account: copy.account,
                projectId: copy.project_id,
                branchId: copy.branch_id,
                // A save goes on the branch if nobody saved there since the version this file holds.
                headVersionId: copy.version_id,
                parentVersionId: copy.version_id,
                approvedOutside: copy.approved_outside,
            };
            const prepared = await prepareSave(request, { store, documents, sharedFolders: sharedFolders?.(), signal, onProgress });
            this.items = [...this.items, toItem(prepared.save)];
            // Stopped while it was copied: it stays so.
            const { stopped, split_from } = workingCopies.find(projectFile) ?? copy;
            await workingCopies.set({ ...holding(copy, prepared.save), ...(stopped !== undefined && { stopped }), split_from });
            this.nudge();
            return prepared;
        });
    }

    /** Ends once what the file holds is a version on StemHub, making one if needed: nothing is lost then if the file is replaced.
     * Fails, saying why, when that can't be now. `isGone`: StemHub no longer has the version it was at. */
    async secure(projectFile: string, { isGone = false, signal }: { isGone?: boolean; signal?: AbortSignal } = {}): Promise<void> {
        const copy = this.options.workingCopies.find(projectFile);
        if (!copy) throw notLinked();
        // Without a version, what it holds is on none, even if it hasn't changed: its project was deleted.
        const isForced = isGone || copy.version_id === null;
        if (isForced || (await isChanged(copy))) {
            if (!isFollowed(copy)) throw unsent(projectFile, "Son suivi est arrêté : reprends-le, puis réessaie.");
            await this.save({ projectFile, message: null, isForced, signal }).catch((error: unknown) => {
                // Saved in the meantime.
                if (!(error instanceof SaveError && error.kind === "unchanged")) throw error;
            });
        }
        // What stopped them before may be over.
        for (const { save, state } of this.leadingTo(projectFile)) if (state === "waiting") this.change(idOf(save), { problem: null, retryAt: 0 });
        this.nudge();
        const ending = AbortSignal.any([this.closing.signal, ...(signal ? [signal] : [])]);
        for (let left = this.leadingTo(projectFile); left.length > 0; left = this.leadingTo(projectFile)) {
            ending.throwIfAborted();
            const stuck = left.find(({ state, problem }) => state !== "sending" && (state !== "waiting" || problem !== null));
            if (stuck) throw unsent(projectFile, stuck.state === "needs_approval" ? "Sa dernière version attend ton accord pour ses samples." : (stuck.problem ?? "Sa dernière version vient d’un autre compte."));
            await this.nextChange(ending);
        }
    }

    /** Puts another version in the file, with `put`, and records it. Its last contents must be on StemHub (`secure`):
     * false if they aren't any more, and nothing changed. `put` calls `check` right before it changes the file. */
    replace(projectFile: string, held: Held, put: (check: () => Promise<void>) => Promise<void>): Promise<boolean> {
        // Not while it is being saved, and no save sees the file and its record apart.
        return this.inTurn(async () => {
            const { workingCopies } = this.options;
            const copy = await this.settled(projectFile);
            if (copy.version_id === null || this.leadingTo(projectFile).length > 0 || (await isChanged(copy))) return false;
            const now = () => workingCopies.find(projectFile) ?? copy;
            await workingCopies.set({ ...now(), replacing: held });
            try {
                await put(async () => {
                    this.closing.signal.throwIfAborted();
                    // The DAW may save while another program holds the file.
                    if (await isChanged(copy)) throw new ChangedMeanwhile();
                });
            } catch (error) {
                await workingCopies.set(withoutReplacing(now()));
                if (error instanceof ChangedMeanwhile) return false;
                throw error;
            }
            await workingCopies.set(withHeld(now(), held));
            return true;
        });
    }

    /** The record of a file. A crash can come while a version is put in it: its contents tell whether that was done. */
    private async settled(projectFile: string): Promise<WorkingCopy> {
        const { workingCopies } = this.options;
        const copy = workingCopies.find(projectFile);
        if (!copy) throw notLinked();
        if (!copy.replacing) return copy;
        const sha256 = await sha256OfFile(projectFile).catch(() => null);
        // On a drive that is away: later.
        if (sha256 === null) return copy;
        // Neither of the two: saved in the DAW since, most likely on top of the new one.
        const isAsBefore = sha256 === copy.sha256 && sha256 !== copy.replacing.sha256;
        const settled = isAsBefore ? withoutReplacing(copy) : withHeld(copy, copy.replacing);
        await workingCopies.update((other) => (pathKey(other.file) === pathKey(copy.file) ? settled : other));
        return settled;
    }

    /** The saves not sent yet of what this file holds or held, and those they build on. */
    private leadingTo(projectFile: string): readonly Item[] {
        const key = pathKey(projectFile);
        const before = (item: Item): readonly Item[] => {
            const parent = this.find(item.save.version.expected_head_version_id ?? "");
            return parent ? [...before(parent), item] : [item];
        };
        // Its last save has another path if the file was moved since, or copied.
        const last = this.options.workingCopies.find(projectFile)?.version_id ?? null;
        return [...new Set(this.items.filter(({ save }) => pathKey(save.project_file) === key || idOf(save) === last).flatMap(before))];
    }

    private async nextChange(signal: AbortSignal): Promise<void> {
        const { promise, resolve, reject } = Promise.withResolvers<void>();
        const stop = () => reject(signal.reason as Error);
        signal.addEventListener("abort", stop, { once: true });
        this.waiting.add(resolve);
        try {
            await promise;
        } finally {
            this.waiting.delete(resolve);
            signal.removeEventListener("abort", stop);
        }
    }

    /** The next saves of a file go on this branch, which starts from the version it holds, or has it as `sameId`. false: the file holds another one by now. */
    moveToBranch(file: string, versionId: string, branchId: string, sameId = versionId): Promise<boolean> {
        // Not while it is being saved: that version goes where the file was.
        return this.inTurn(async () => {
            const { workingCopies } = this.options;
            const copy = workingCopies.find(file);
            if (copy?.version_id !== versionId) return false;
            const { split_from: _split, ...kept } = copy;
            await workingCopies.set({ ...kept, branch_id: branchId, version_id: sameId });
            return true;
        });
    }

    /** The files of a project that is gone go on with another. Its saves not sent were for it alone: they are forgotten,
     * `unsent` at most. false: there are more by now, and nothing changed. */
    async moveToProject({ account, goneId, projectId, branchId, file, unsent }: ProjectMove): Promise<boolean> {
        // Not while one is being saved: that version would bring the old project back.
        return this.inTurn(async () => {
            const { workingCopies } = this.options;
            if (workingCopies.find(file)?.project_id !== goneId || !(await this.forgetUnsent(account, goneId, unsent))) return false;
            await workingCopies.update((copy) => {
                if (copy.account !== account || copy.project_id !== goneId) return copy;
                const { split_from: _split, ...kept } = copy;
                // The others only get a version once they change.
                return { ...kept, project_id: projectId, branch_id: branchId, version_id: null, ...(pathKey(copy.file) === pathKey(file) && { sha256: null }) };
            });
            return true;
        });
    }

    /** The app no longer knows the project's files, which stay as they are. Its saves not sent are forgotten, `unsent` at most.
     * false: there are more, and nothing changed. */
    removeProject({ account, projectId, unsent }: { account: string; projectId: string; unsent: number }): Promise<boolean> {
        // Not while one is being saved: that version would bring the project back.
        return this.inTurn(async () => {
            if (!(await this.forgetUnsent(account, projectId, unsent))) return false;
            await this.options.workingCopies.remove((copy) => copy.account === account && copy.project_id === projectId);
            return true;
        });
    }

    /** In turn only. false: there are more than `most`, and all are kept. */
    private async forgetUnsent(account: string, projectId: string, most: number): Promise<boolean> {
        const left = this.items.filter(({ save }) => save.account === account && save.project_id === projectId).map(({ save }) => idOf(save));
        if (left.length > most) return false;
        if (left.includes(this.current?.id ?? "")) this.current?.cancel.abort();
        for (const id of left) await this.forget(id);
        return true;
    }

    /** The user agrees to upload the save's samples from outside the project's folder, now and in later saves. */
    approve(versionId: string): Promise<void> {
        return this.inTurn(async () => {
            const item = this.find(versionId);
            if (!item) return;
            const { workingCopies } = this.options;
            const copy = workingCopies.find(item.save.project_file);
            const sources = new Set([...(copy?.approved_outside ?? []), ...item.save.outside.map(({ source }) => source)]);
            if (copy) await workingCopies.set({ ...copy, approved_outside: [...sources] });
            for (const { save, state } of this.items) {
                const isSameFile = idOf(save) === versionId || save.project_file === item.save.project_file;
                if (state !== "needs_approval" || !isSameFile || !save.outside.every(({ source }) => sources.has(source))) continue;
                await this.rewrite(idOf(save), (now) => ({ ...now, approved: true }));
                this.change(idOf(save), { state: "waiting" });
            }
            this.nudge();
        });
    }

    /** Changes a save's message, even while it is being sent. false: it isn't in the queue, or no longer. */
    describe(versionId: string, message: string | null): Promise<boolean> {
        return this.rewrite(versionId, (save) => ({ ...save, version: { ...save.version, message: messageOf(message) }, message_changed: true }));
    }

    /** Tries a refused save again: on another new branch, if the first one was refused too. */
    retry(versionId: string): Promise<void> {
        return this.inTurn(async () => {
            const item = this.find(versionId);
            if (item?.state !== "failed") return;
            if (item.isBranchRefused) await this.rewrite(versionId, (save) => ({ ...save, own_branch: null }));
            this.change(versionId, { state: "waiting", failures: 0, retryAt: 0, isBranchRefused: false });
            this.nudge();
        });
    }

    /** Tries everything again now: another user signed in, or the computer woke up. */
    wake(): void {
        this.items = this.items.map((item) => ({ ...item, failures: 0, retryAt: 0, state: item.state === "other_account" ? "waiting" : item.state }));
        this.nudge();
    }

    /** Forgets a save that isn't sent. The user's project isn't touched. false: too late, the server may have it. */
    async discard(versionId: string): Promise<boolean> {
        if (this.find(versionId)?.mayExist) return false;
        this.discarding.add(versionId);
        try {
            if (this.current?.id === versionId) {
                this.current.cancel.abort();
                // Not in turn: the send may be waiting for its own.
                await this.current.ended;
            }
            return await this.inTurn(() => this.forget(versionId));
        } finally {
            this.discarding.delete(versionId);
            this.nudge();
        }
    }

    private async forget(versionId: string): Promise<boolean> {
        const item = this.find(versionId);
        // It was sent just before.
        if (!item) return false;
        const { store, workingCopies } = this.options;
        const { parent_version_id, expected_head_version_id } = item.save.version;
        await workingCopies.update((copy) => (copy.version_id === versionId ? { ...copy, version_id: parent_version_id, sha256: null } : copy));
        for (const { save } of this.items) {
            if (save.version.expected_head_version_id !== versionId) continue;
            await this.rewrite(idOf(save), (now) => ({ ...now, version: { ...now.version, parent_version_id, expected_head_version_id } }));
        }
        await this.inRewrite(async () => {
            await store.remove(versionId);
            this.items = this.items.filter(({ save }) => idOf(save) !== versionId);
        });
        return true;
    }

    /** Stops sending, when the app quits. What is left is sent at the next start. */
    async close(): Promise<void> {
        this.closing.abort();
        this.nudge();
        // The saves being copied are kept whole.
        await this.lastTurn;
        await this.lastRewrite;
        await Promise.race([this.loop, sleep(QUIT_WAIT_MS, undefined, { ref: false })]);
    }

    /** A crash can come between a save and the record of what its file holds. */
    private async catchUp(): Promise<void> {
        const { workingCopies } = this.options;
        for (const { save } of this.items) {
            const copy = workingCopies.find(save.project_file);
            const isNext = copy?.project_id === save.project_id && copy.version_id === save.version.parent_version_id;
            if (copy && isNext) await workingCopies.set(holding(copy, save));
        }
    }

    private async run(): Promise<void> {
        while (!this.closing.signal.aborted) {
            this.isNudged = false;
            const now = Date.now();
            const item = this.nextToSend(now);
            if (item) await this.send(item);
            else await this.pause(now);
        }
    }

    /** The oldest save that can go now: not one that builds on another still waiting. */
    private nextToSend(now: number): Item | undefined {
        const waiting = new Set(this.items.map(({ save }) => idOf(save)));
        return this.items.find(
            ({ save, state, retryAt }) =>
                state === "waiting" && retryAt <= now && !this.discarding.has(idOf(save)) && !waiting.has(save.version.expected_head_version_id ?? ""),
        );
    }

    /** Until something changes, or the next try is due. */
    private async pause(now: number): Promise<void> {
        if (this.isNudged) return;
        const due = this.items.filter(({ state, retryAt }) => state === "waiting" && retryAt > now).map(({ retryAt }) => retryAt);
        const nextTry = Math.min(...due);
        let timer: NodeJS.Timeout | undefined;
        await new Promise<void>((resolve) => {
            this.interrupt = resolve;
            if (Number.isFinite(nextTry)) timer = setTimeout(resolve, Math.max(0, nextTry - Date.now()));
        });
        clearTimeout(timer);
    }

    private async send({ save }: Item): Promise<void> {
        const id = idOf(save);
        const cancel = new AbortController();
        const signal = AbortSignal.any([cancel.signal, this.closing.signal]);
        const ended = this.trySending(save, signal).catch((error: unknown) => {
            this.change(id, signal.aborted ? { state: "waiting", progress: null } : this.afterFailure(id, error));
        });
        this.current = { id, cancel, ended };
        await ended;
        this.current = null;
    }

    private async trySending(save: Save, signal: AbortSignal): Promise<void> {
        const id = idOf(save);
        const { store, signedIn, onSent } = this.options;
        this.change(id, { state: "sending" });
        const { account, api } = await signedIn();
        if (account !== save.account) return this.change(id, { state: "other_account" });
        signal.throwIfAborted();
        try {
            const onProgress = (done: number, total: number) => this.change(id, { progress: { done, total } });
            const onCreating = () => this.change(id, { mayExist: true });
            const version = await this.finish(await sendSave(save, { api, store, signal, onProgress, onCreating }), api);
            this.notify();
            onSent?.({ save, version });
        } catch (error) {
            // Once: a second refusal has another reason.
            if (!(error instanceof BranchRefused) || save.own_branch?.id) throw error;
            this.change(id, { mayExist: false });
            await this.moveToOwnBranch(save, api);
            this.change(id, { state: "waiting", progress: null, failures: 0 });
        }
    }

    /** The version exists: gives it the message added since, if there is one, and forgets the local copy. */
    private async finish(sent: Version, api: SignedIn["api"]): Promise<Version> {
        const id = sent.id;
        let version = sent;
        let message = sent.message;
        while (!(await this.forgetSent(id, message))) {
            message = this.find(id)?.save.version.message ?? null;
            try {
                version = await api.updateMessage(id, message);
            } catch (error) {
                if (canRetry(error)) throw error;
                // The version was deleted meanwhile, or isn't the user's any more: nothing left to write on.
                console.error("Couldn't change the message of a version just sent:", error);
            }
        }
        return version;
    }

    /** false: the save was given another message than the version's. */
    private forgetSent(versionId: string, message: string | null): Promise<boolean> {
        return this.inRewrite(async () => {
            const save = this.find(versionId)?.save;
            if (save?.message_changed && save.version.message !== message) return false;
            // A leftover record is only sent again, to no effect.
            await this.options.store.remove(versionId).catch((error: unknown) => console.error("Couldn't forget a finished save:", error));
            this.items = this.items.filter((item) => idOf(item.save) !== versionId);
            return true;
        });
    }

    private afterFailure(id: string, error: unknown): Partial<Item> {
        const failures = (this.find(id)?.failures ?? 0) + 1;
        const isKnown = error instanceof ApiError || error instanceof SaveError || error instanceof BranchRefused;
        const problem = isKnown ? error.message : "Un problème est survenu pendant l’envoi de cette version.";
        if (!isKnown) console.error("Couldn't send a save:", error);
        if (!canRetry(error)) return { state: "failed", problem, progress: null, failures, isBranchRefused: error instanceof BranchRefused, mayExist: false };
        const { retryDelays = RETRY_DELAYS_MS } = this.options;
        const delay = retryDelays[Math.min(failures, retryDelays.length) - 1] ?? 0;
        return { state: "waiting", problem, progress: null, failures, retryAt: Date.now() + delay };
    }

    /** Moves a save, and those that build on it, to a new branch starting from the version it comes from. */
    private async moveToOwnBranch(refused: Save, api: SignedIn["api"]): Promise<void> {
        const { workingCopies } = this.options;
        const branches = await api.listBranches(refused.project_id);
        const made = findOwnBranch(refused, branches);
        const names = this.items.flatMap(({ save }) => (save.own_branch ? [save.own_branch.name] : []));
        const name = made?.name ?? newBranchName(refused, branches, names);
        const from = branches.find(({ id }) => id === refused.branch_id)?.name ?? null;
        const save = { ...refused, own_branch: { name, id: null, from } };
        if (!made) await this.rewrite(idOf(save), (now) => ({ ...now, own_branch: save.own_branch }));
        const branch = made ?? (await createOwnBranch(api, save, name));

        // Not while a save is being made: it could build on this one.
        await this.inTurn(async () => {
            const moved = this.buildingOn(idOf(save)).map((item) => item.save);
            const ids = new Set([save, ...moved].map(idOf));
            // The refused save last: if a crash comes first, it is refused again, and all this done again.
            for (const other of moved) await this.rewrite(idOf(other), (now) => ({ ...now, branch_id: branch.id }));
            const split_from = from === null ? undefined : { branch_id: refused.branch_id, branch_name: from, name };
            await workingCopies.update((copy) => (ids.has(copy.version_id ?? "") ? { ...copy, branch_id: branch.id, split_from } : copy));
            const start = branch.start_version_id;
            await this.rewrite(idOf(save), (now) => ({
                ...now,
                branch_id: branch.id,
                own_branch: { name, id: branch.id, from },
                version: { ...now.version, parent_version_id: start, expected_head_version_id: start },
            }));
        });
    }

    /** The saves waiting that come after this one, directly or not. */
    private buildingOn(versionId: string): readonly Item[] {
        const next = this.items.filter(({ save }) => save.version.expected_head_version_id === versionId);
        return next.flatMap((item) => [item, ...this.buildingOn(idOf(item.save))]);
    }

    /** Changes a save still in the queue, as it is by then. false: it no longer is. */
    private rewrite(versionId: string, change: (save: Save) => Save): Promise<boolean> {
        return this.inRewrite(async () => {
            const item = this.find(versionId);
            if (!item) return false;
            const save = change(item.save);
            await this.options.store.update(save);
            this.change(versionId, { save });
            return true;
        });
    }

    /** One at a time, or one change would undo another. Never waits for a turn. */
    private inRewrite<T>(task: () => Promise<T>): Promise<T> {
        const rewrite = this.lastRewrite.then(task);
        this.lastRewrite = rewrite.catch(() => undefined);
        return rewrite;
    }

    private find(versionId: string): Item | undefined {
        return this.items.find(({ save }) => idOf(save) === versionId);
    }

    private change(versionId: string, change: Partial<Item>): void {
        this.items = this.items.map((item) => (idOf(item.save) === versionId ? { ...item, ...change } : item));
        this.notify();
    }

    private nudge(): void {
        this.isNudged = true;
        this.interrupt();
        this.notify();
    }

    private notify(): void {
        for (const go of [...this.waiting]) go();
        try {
            this.options.onChange?.();
        } catch (error) {
            console.error("Couldn't tell that the saves changed:", error);
        }
    }

    private inTurn<T>(task: () => Promise<T>): Promise<T> {
        const turn = this.lastTurn.then(task);
        this.lastTurn = turn.catch(() => undefined);
        return turn;
    }
}

/** The file was saved again right before being replaced. */
class ChangedMeanwhile extends Error {}

const withoutReplacing = ({ replacing: _replacing, ...copy }: WorkingCopy): WorkingCopy => copy;

/** The working copy once another version is put in its file. */
const withHeld = ({ split_from: _split, missing_samples: _missing, stopped: _stopped, replacing: _replacing, ...copy }: WorkingCopy, held: Held): WorkingCopy => ({ ...copy, ...held });

/** The working copy once saved: the file holds the new version, sent or not. */
const holding = ({ missing_samples: _restored, ...copy }: WorkingCopy, save: Save): WorkingCopy => ({
    ...copy,
    branch_id: save.branch_id,
    version_id: idOf(save),
    sha256: save.version.manifest.project_files[0]?.sha256 ?? null,
});

const notLinked = () => new SaveError("not_linked", "Choisis d’abord à quel projet StemHub appartient ce fichier.");

const unsent = (file: string, reason: string) => new SaveError("unsent", `Ce que contient ${basename(file)} n’est pas encore sur StemHub : il n’a pas été remplacé. ${reason}`);

/** Whether the file has other contents than its last version, or can't be read: the save itself reports it. */
async function isChanged({ file, sha256 }: WorkingCopy): Promise<boolean> {
    return sha256 === null || (await sha256OfFile(file).catch(() => null)) !== sha256;
}
