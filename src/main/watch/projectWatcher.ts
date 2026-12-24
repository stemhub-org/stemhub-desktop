// Notices when a DAW has saved a project, in the folders projects are in.
import { join } from "node:path";
import { DATE_PRECISION_MS } from "../files/disk";
import { driveOf } from "../files/drives";
import { pathKey } from "../files/manifest";
import { FolderWatch } from "./folderWatch";
import { isProjectSaved, projectsIn, type FileState } from "./projectFiles";
import { whenWritten, type Patience } from "./written";

const PATIENCE: Patience = { quietMs: 2_000, pollMs: 100, lockedMs: 60_000 };
/** How often the folders are looked for again: a drive plugged in, a DAW just installed. */
const CHECK_MS = 30_000;
/** How often they are looked through: a busy system can lose a signal, or a sleeping one. */
const LOOK_MS = 5 * 60_000;
/** And how soon after a change in what is watched: it takes the system a moment. */
const SETTLE_MS = 1_000;

export interface WatcherOptions {
    /** The folders to watch with their subfolders. They may not exist yet. Asked again regularly, as `folders`. */
    trees: () => readonly string[];
    /** The folders to watch alone: a known project can be anywhere, such as on the desktop. */
    folders?: () => readonly string[];
    /** A project was saved, and nothing writes in it any more. Its contents may still be the same as
     * before. If the DAW stopped for long in the middle of a save, this is called again at the end. */
    onSaved: (file: string, modifiedMs: number) => void;
    /** A project seems saved, but may still be written in. `onSaved` or `onUnsaved` follows. */
    onSaving?: (file: string, modifiedMs: number) => void;
    /** After `onSaving`: it wasn't saved after all, such as a file gone since. */
    onUnsaved?: (file: string) => void;
    /** Of the projects found, those modified before this (milliseconds) aren't told about. Now, by default. */
    since?: number;
    /** These are told about the first time they are found, whatever their date: a drive may have been away. */
    isKnown?: (file: string) => boolean;
    patience?: Patience;
    checkMs?: number;
    lookMs?: number;
    settleMs?: number;
}

export class ProjectWatcher {
    private readonly trees: FolderWatch;
    private readonly folders: FolderWatch;
    /** The files being written, and whether the system signalled them since they were last looked at. */
    private readonly writing = new Map<string, { isTouched: boolean }>();
    /** How each project was when last seen. */
    private readonly known = new Map<string, string>();
    /** The folders being looked through, and whether they have to be again. */
    private readonly scanning = new Map<string, { isAsked: boolean }>();
    /** The last scan asked for on each drive: one at a time, as a drive that doesn't answer holds a thread. */
    private readonly scans = new Map<string, Promise<void>>();
    private readonly closing = new AbortController();
    private readonly since: number;
    private readonly timers: readonly NodeJS.Timeout[];
    private settling: NodeJS.Timeout | undefined;

    constructor(private readonly options: WatcherOptions) {
        this.since = options.since ?? Date.now();
        const lookThrough = () => {
            this.trees.lookThrough();
            this.folders.lookThrough();
        };
        // Finds what happened before a folder was watched too.
        const onChange = () => {
            clearTimeout(this.settling);
            this.settling = setTimeout(lookThrough, options.settleMs ?? SETTLE_MS).unref();
        };
        const onPath = (folder: string, path: string) => {
            if (isProjectSaved(path)) this.notice(join(folder, path));
        };
        this.trees = new FolderWatch({ folders: options.trees, subfolders: true, onPath, onChange, onUnknown: (folder) => void this.scan(folder, true) });
        this.folders = new FolderWatch({
            folders: options.folders ?? (() => []),
            subfolders: false,
            onPath,
            onChange,
            onUnknown: (folder) => void this.scan(folder, false),
            isCovered: (folder, real) => this.trees.covers(folder, real),
        });
        this.timers = [setInterval(() => void this.check(), options.checkMs ?? CHECK_MS).unref(), setInterval(lookThrough, options.lookMs ?? LOOK_MS).unref()];
        void this.check();
    }

    /** Looks at the folders again now, as after adding one. Apart, so that one that doesn't answer never holds up the DAWs' own. */
    async check(): Promise<void> {
        await Promise.all([this.trees.check(), this.folders.check()]);
    }

    close(): void {
        this.closing.abort();
        this.timers.forEach(clearInterval);
        clearTimeout(this.settling);
        this.trees.close();
        this.folders.close();
    }

    /** Once for a folder, however many times the system loses track in a row. */
    private async scan(folder: string, subfolders: boolean): Promise<void> {
        const key = `${subfolders}:${folder}`;
        const going = this.scanning.get(key);
        if (going) {
            going.isAsked = true;
            return;
        }
        const scan = { isAsked: true };
        this.scanning.set(key, scan);
        const drive = driveOf(folder);
        const turn = (this.scans.get(drive) ?? Promise.resolve()).then(() => this.lookIn(folder, subfolders, scan));
        this.scans.set(drive, turn);
        await turn;
        this.scanning.delete(key);
    }

    private async lookIn(folder: string, subfolders: boolean, scan: { isAsked: boolean }): Promise<void> {
        while (scan.isAsked && !this.closing.signal.aborted) {
            scan.isAsked = false;
            for (const [file, state] of await projectsIn(folder, subfolders, this.closing.signal)) {
                if (this.isSaved(file, state)) this.notice(file);
            }
        }
    }

    private notice(file: string): void {
        const key = pathKey(file);
        const known = this.writing.get(key);
        if (known) known.isTouched = true;
        else void this.follow(file, key);
    }

    private async follow(file: string, key: string): Promise<void> {
        const writing = { isTouched: false };
        this.writing.set(key, writing);
        const wasTouched = () => {
            const { isTouched } = writing;
            writing.isTouched = false;
            return isTouched;
        };
        const { patience = PATIENCE, onSaving, onSaved, onUnsaved } = this.options;
        let isTold = false;
        const onPaused = (paused: FileState) => {
            if (isTold || !this.isChanged(file, paused)) return;
            isTold = true;
            this.tell(file, () => onSaving?.(file, paused.modifiedMs));
        };
        const state = await whenWritten(file, wasTouched, patience, this.closing.signal, onPaused);
        this.writing.delete(key);
        if (this.closing.signal.aborted) return;
        if (state === null || !this.isSaved(file, state)) {
            if (isTold) this.tell(file, () => onUnsaved?.(file));
            return;
        }
        this.known.set(key, state.id);
        this.tell(file, () => onSaved(file, state.modifiedMs));
    }

    private tell(file: string, listener: () => void): void {
        try {
            listener();
        } catch (error) {
            console.error(`Couldn't handle the save of ${file}:`, error);
        }
    }

    /** A project seen before was saved if it changed, whatever its date: a network drive can have another time.
     * One never seen may be an old project just copied here: its date tells. */
    private isChanged(file: string, { id, modifiedMs }: FileState): boolean {
        const known = this.known.get(pathKey(file));
        if (known !== undefined) return known !== id;
        // The computer's clock can be set back meanwhile.
        return modifiedMs >= Math.min(this.since, Date.now()) - DATE_PRECISION_MS || this.options.isKnown?.(file) === true;
    }

    /** One that isn't is remembered as it is. */
    private isSaved(file: string, state: FileState): boolean {
        if (this.isChanged(file, state)) return true;
        this.known.set(pathKey(file), state.id);
        return false;
    }
}
