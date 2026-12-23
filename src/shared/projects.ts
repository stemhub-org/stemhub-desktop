// What the Local home and the app core tell each other (window.stemhub.projects).

export const PROJECTS_CHANNELS = {
    read: "projects:read",
    changed: "projects:changed",
    refresh: "projects:refresh",
    act: "projects:act",
} as const;

/**
 * How a project of this computer stands, the most pressing first:
 * - restoring: a version is being brought to this computer
 * - missing: its file isn't there. `drive`: the one it was on, if that isn't there either
 * - unsure: a file whose project the user has to tell; it may always be a new one
 * - refused: the server refused a version; it won't be sent by itself
 * - needs_approval: a version holds samples from outside the project's folder that the user hasn't seen
 * - not_saved: a save of the DAW couldn't be made into a version
 * - sending, waiting: a version is only on this computer yet
 * - stopped: the user wants no more versions of it
 * - restored_copy: a version brought back next to the project
 * - gone: StemHub no longer has it, or not for this user
 * - branch_gone: the branch it was on was deleted; its next version makes a new one
 * - unchecked: StemHub wasn't reached
 * - newer: StemHub has a later version than this computer. `author`: null for the user's own
 * - empty: no version yet
 * - new_project: just made on StemHub, from its first save
 * - up_to_date
 */
export type ProjectState =
    | { kind: "restoring"; done: number; total: number }
    | { kind: "missing"; drive: string | null; folder: string }
    | { kind: "unsure"; candidates: readonly { projectId: string; projectName: string; isShared: boolean }[] }
    | { kind: "refused"; versionId: string; problem: string }
    | { kind: "needs_approval"; versionId: string; samples: readonly { name: string; source: string }[] }
    | { kind: "not_saved"; problem: string }
    | { kind: "sending"; done: number; total: number }
    | { kind: "waiting"; problem: string | null }
    | { kind: "newer"; author: string | null; isMine: boolean }
    | { kind: "stopped" | "restored_copy" | "gone" | "branch_gone" | "unchecked" | "empty" | "new_project" | "up_to_date" };

export interface ProjectCard {
    /** The same from one time to the next. */
    id: string;
    /** null for a file that has no project yet. */
    projectId: string | null;
    name: string;
    file: string;
    /** The DAW that opens it. */
    dawName: string | null;
    state: ProjectState;
    /** The version its file holds. null while it isn't known. */
    version: { number: number | null; savedAt: string } | null;
    /** The samples the DAW may not find: missing from the version, or whose path couldn't be corrected. */
    missingSamples: readonly string[];
}

/** A project file of this computer: a project can have several. */
export interface ProjectFile {
    file: string;
    name: string;
    /** The name of the one it is in. */
    folder: string;
    projectId: string;
    branchId: string;
    /** The version it holds. null: none yet. */
    versionId: string | null;
    /** What it holds isn't that version: the user discarded what they saved since. */
    isOther: boolean;
    dawName: string | null;
    isThere: boolean;
    /** The user wants no more versions of it. */
    isStopped: boolean;
}

/** A version that is only on this computer yet. */
export interface WaitingVersion {
    versionId: string;
    projectId: string;
    branchId: string;
    message: string | null;
    savedAt: string;
    dawName: string;
    fileName: string;
}

export interface WatchedFolder {
    path: string;
    /** Shortened, to show. */
    label: string;
    /** How many of the user's projects are in it. */
    projectCount: number;
    /** By the user, who can remove it. */
    isAdded: boolean;
}

export interface LocalProjects {
    /** The last one saved or restored first. */
    cards: readonly ProjectCard[];
    /** The user's other projects, not on this computer. */
    elsewhere: readonly { projectId: string; name: string; restoring: { done: number; total: number } | null }[];
    /** The last one saved or restored first. */
    files: readonly ProjectFile[];
    /** The oldest first. */
    waiting: readonly WaitingVersion[];
    /** The messages changed on this computer since the app started, by version: what StemHub told before may be older. */
    messages: Readonly<Record<string, string | null>>;
    folders: readonly WatchedFolder[];
    /** false until StemHub answered once, or couldn't be reached. */
    isChecked: boolean;
    /** Why StemHub couldn't be asked, or null. */
    problem: string | null;
}

export type ProjectAction =
    /** In its DAW. */
    | { type: "open"; file: string }
    /** Where it is on this computer, or else in a new folder of its own. */
    | { type: "open_version"; projectId: string; versionId: string }
    /** null: no message. */
    | { type: "set_message"; versionId: string; message: string | null }
    | { type: "stop" | "resume" | "restore" | "cancel_restore"; projectId: string }
    | { type: "approve" | "retry" | "discard"; versionId: string }
    /** null: a new project. */
    | { type: "answer"; file: string; projectId: string | null }
    /** Asks where the file is now. */
    | { type: "locate"; file: string }
    /** Asks which one. */
    | { type: "add_folder" }
    | { type: "remove_folder"; path: string };

export interface ProjectsBridge {
    /** null while the app core isn't ready. */
    read(): Promise<LocalProjects | null>;
    /** Asks StemHub what is new. */
    refresh(): void;
    /** Something changed: to be read again. Gives what stops listening. */
    onChange(listener: () => void): () => void;
    /** Gives why it couldn't be done, or null. */
    act(action: ProjectAction): Promise<string | null>;
}
