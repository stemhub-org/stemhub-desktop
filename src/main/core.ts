// The app core's versions: what the pages will use to save and restore. It goes
// on with no window open. index.ts plugs it into Electron.
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { createApiClient, type ApiClient } from "./api/client";
import { ApiError } from "./api/errors";
import { AutoSave, isCheckedAtStart, SeenMark, WantedFiles, type AutoSaveOptions } from "./autosave";
import { DAWS } from "./daws";
import { isInUse } from "./files/disk";
import { isInside } from "./files/folderFiles";
import { importPluginRecord, type ImportOptions } from "./pluginRecord";
import { LocalProjects, WatchedFolders } from "./projects";
import { SaveError, SaveQueue, SaveStore, type QueueOptions, type Save } from "./saves";
import { restorer, type Restore } from "./restorer";
import type { Session } from "./session";
import { openSignedInUsers, type SignedInUser, type SignedInUsers } from "./signedInUser";
import { teamActivity, type TeamActivity } from "./teamActivity";
import { versionNames, type VersionName } from "./versionNames";
import { ProjectWatcher } from "./watch";
import { WorkingCopies } from "./workingCopies";

const IMPORT_RETRY_MS = 60_000;

export interface CoreOptions {
    session: Pick<Session, "token" | "refused" | "onChange">;
    apiUrl: string;
    appVersion: string;
    /** Where the app keeps its own files. */
    appData: string;
    documents: string;
    /** The user's own folder. */
    home: string;
    /** The folders where programs are installed. */
    applications: readonly string[];
    /** The plugin's record of the project files (`pluginRecordFile`). */
    pluginRecord: string;
    /** Folders that hold more than one project: their other files are never taken into a version.
     * Asked for at each save: one may be on a drive plugged in since. */
    sharedFolders: () => readonly string[];
    /** false until the user went through the first launch: no new project is made meanwhile. Then `wake`. */
    isSetUp: () => boolean;
    /** How long to wait before trying the import of the plugin's record again. */
    importRetryMs?: number;
    /** The queue, the files waiting for their project or the projects on this computer changed. */
    onChange?: () => void;
    onSent?: QueueOptions["onSent"];
    /** A save in the DAW became a version, sent or not yet. */
    onAutoSaved?: AutoSaveOptions["onSaved"];
    /** Before that: the version is about to be made, then maybe wasn't. */
    onAutoSaving?: AutoSaveOptions["onSaving"];
    onNotAutoSaved?: AutoSaveOptions["onNotSaved"];
    /** A version was given another message, by any window. */
    onDescribed?: (versionId: string, message: string | null) => void;
}

export interface Core {
    api: ApiClient;
    queue: SaveQueue;
    autoSave: AutoSave;
    workingCopies: WorkingCopies;
    /** The projects on this computer, for the Local pages. */
    projects: LocalProjects;
    /** Tries everything that waits again, as when the computer wakes up. */
    wake(): void;
    /** What the others did lately in the user's projects, newest first. */
    activity(): Promise<TeamActivity[]>;
    /** What to call a version just saved. */
    nameOf(save: Save): Promise<VersionName>;
    /** Changes a version's message, sent or not. */
    setMessage(versionId: string, message: string | null): Promise<void>;
    restore: Restore;
    /** Before the app quits: ends once the saves being copied are safe. */
    close(): Promise<void>;
}

export async function openCore(options: CoreOptions): Promise<Core> {
    const { session, documents, sharedFolders, onChange } = options;
    const apiWith = (token: () => string | null) =>
        createApiClient({ baseUrl: options.apiUrl, appVersion: options.appVersion, token, onSignedOut: (refused) => session.refused(refused) });
    const api = apiWith(() => session.token);
    const users = await openSignedInUsers(join(options.appData, "user.json"), session, apiWith);
    const workingCopies = await WorkingCopies.open(join(options.appData, "working-copies.json"));
    const store = new SaveStore(join(options.appData, "saves"));
    let projects: LocalProjects | null = null;
    const onSent: QueueOptions["onSent"] = (sent) => {
        projects?.sent(sent);
        options.onSent?.(sent);
    };
    const queue = await SaveQueue.open({ store, workingCopies, ...users, documents, sharedFolders, onChange, onSent });
    const plugin = importer({ record: options.pluginRecord, workingCopies, signedIn: users.signedIn }, options.importRetryMs ?? IMPORT_RETRY_MS, () => {
        autoSave.wake();
        void projects?.refresh();
    });
    const folders = await WatchedFolders.open(join(options.appData, "folders.json"), { home: options.home, usual: DAWS.flatMap((daw) => daw.defaultFolders(documents).map((path) => ({ path, dawName: daw.name }))) });
    const seen = await SeenMark.open(join(options.appData, "seen.json"));
    const wanted = await WantedFiles.open(join(options.appData, "wanted.json"));
    const autoSave = new AutoSave({
        queue,
        workingCopies,
        ...users,
        seen,
        wanted,
        isWatched: (file) => folders.paths().some((folder) => isInside(file, folder)),
        isReady: () => !plugin.isRunning() && options.isSetUp(),
        onChange,
        onSaved: options.onAutoSaved,
        onSaving: options.onAutoSaving,
        onNotSaved: options.onNotAutoSaved,
    });
    const watcher = new ProjectWatcher({
        trees: () => folders.paths(),
        folders: () => workingCopies.list().map(({ file }) => dirname(file)),
        onSaving: (file, modifiedMs) => void autoSave.announce(file, modifiedMs),
        onUnsaved: (file) => autoSave.unsaved(file),
        onSaved: (file, modifiedMs) => autoSave.saved(file, modifiedMs),
        since: seen.atStart,
        isKnown: (file) => isCheckedAtStart(workingCopies.find(file)),
    });
    const names = versionNames(users.signedIn);
    const restore = restorer({ signedIn: users.signedIn, queue, workingCopies, documents, onRestored: () => void watcher.check() });
    const setMessage: Core["setMessage"] = async (versionId, message) => {
        const text = message?.trim() || null;
        const queued = queue.list().find(({ save }) => save.version.version_id === versionId);
        const user = users.knownAccount();
        if (queued && user !== null && queued.save.account !== user) throw new SaveError("other_account", "Cette version vient d’un autre compte StemHub.");
        if (!(await queue.describe(versionId, text))) {
            const { api: own } = await users.signedIn();
            await own.updateMessage(versionId, text);
        }
        shown.described(versionId, text);
        options.onDescribed?.(versionId, text);
    };
    const shown = new LocalProjects({
        workingCopies,
        queue,
        autoSave,
        names,
        folders,
        ...users,
        restore,
        setMessage,
        watch: () => void watcher.check(),
        home: options.home,
        applications: options.applications,
        onChange: () => onChange?.(),
        onBack: () => wake(),
    });
    projects = shown;
    plugin.start();
    const wake = () => {
        queue.wake();
        autoSave.wake();
    };
    session.onChange(() => {
        shown.userChanged();
        plugin.start();
        wake();
        onChange?.();
    });

    return {
        api,
        queue,
        autoSave,
        workingCopies,
        projects: shown,
        wake,
        restore,
        activity: () => teamActivity(users.signedIn),
        nameOf: (save) => names.nameOf(save, queue.list().map((queued) => queued.save)),
        setMessage,
        async close() {
            plugin.stop();
            shown.cancelRestores();
            watcher.close();
            await autoSave.close();
            await queue.close();
        },
    };
}

/** Imports the plugin's record for the user signed in, trying again while the server can't be reached. */
function importer(options: ImportOptions, retryMs: number, onEnd: () => void): { start(): void; stop(): void; isRunning(): boolean } {
    let running = new AbortController();
    let isRunning = false;
    const run = async (signal: AbortSignal) => {
        while (!signal.aborted) {
            try {
                return await importPluginRecord(options);
            } catch (error) {
                // The next sign-in starts it again.
                if (error instanceof ApiError && error.kind === "signed_out") return;
                const canRetry = error instanceof ApiError && error.retryable;
                if (!canRetry) console.error("Couldn't import the plugin's working copies:", error);
                // On Windows, the plugin may be writing its record right now.
                if (!canRetry && !isInUse(error)) return;
            }
            await sleep(retryMs, undefined, { signal, ref: false }).catch(() => undefined);
        }
    };
    const stop = () => running.abort();
    return {
        stop,
        isRunning: () => isRunning,
        start() {
            stop();
            running = new AbortController();
            const { signal } = running;
            isRunning = true;
            void run(signal).then(() => {
                // Another one took over.
                if (signal.aborted) return;
                isRunning = false;
                onEnd();
            });
        },
    };
}
