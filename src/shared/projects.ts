// What the Local home and the app core tell each other (window.stemhub.projects).

export const PROJECTS_CHANNELS = {
    read: "projects:read",
    changed: "projects:changed",
    refresh: "projects:refresh",
    act: "projects:act",
    planRestore: "projects:plan-restore",
    found: "projects:found",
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
 * - restored_copy: a version an earlier app brought back next to the project
 * - listen_only: a version an earlier app brought back just to listen to it; no versions are made of it
 * - gone: StemHub no longer has it, or not for this user. `unsent`: how many versions were still to be sent.
 *   `isFollowed`: whether versions were made of it
 * - own_branch: its last saves went on a branch of their own (`name`), since the one they were meant for (`from`) had later versions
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
    | { kind: "sending"; versionId: string; done: number; total: number }
    | { kind: "waiting"; problem: string | null }
    | { kind: "newer"; author: string | null; isMine: boolean }
    | { kind: "gone"; unsent: number; isFollowed: boolean }
    | { kind: "own_branch"; name: string; from: string; fromId: string }
    | { kind: "stopped" | "restored_copy" | "listen_only" | "branch_gone" | "unchecked" | "empty" | "new_project" | "up_to_date" };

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
    /** Brought back just to listen to it: no versions are made of it. */
    isListenOnly: boolean;
    /** Those the DAW may not find since it was brought here. */
    missingSamples: readonly string[];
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
    /** The DAW whose usual one it is. null: the user added it. */
    dawName: string | null;
    /** false: a usual one the user doesn't want followed. */
    isOn: boolean;
}

/** How many project files are told at once: the last saved. */
export const MAX_FOUND = 500;

/** A project file already in a folder that StemHub follows. */
export interface FoundFile {
    file: string;
    name: string;
    /** The path of that folder. */
    watchedIn: string;
    /** known: StemHub has it as a project already. alike: it has the name of one of the user's projects. */
    kind: "known" | "alike" | "new";
    /** That project's. null: a new one, or not known yet. */
    projectName: string | null;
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

/** As long as StemHub keeps it. */
export const MAX_BRANCH_NAME_LENGTH = 255;

/** A pasted name can hold characters nobody sees: control ones, and those that change the direction of the text. */
const UNSEEN = /[\p{Cc}\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu;

/** The name typed for a branch, as it is kept. */
export const branchNameFrom = (typed: string): string => typed.normalize("NFC").replace(UNSEEN, "").trim();

/** Whether nobody could tell the two branches apart. */
export const isSameBranchName = (one: string, other: string): boolean => branchNameFrom(one).toLowerCase() === branchNameFrom(other).toLowerCase();

/** Where the saves that follow a restored version go. */
export type RestoreThen =
    /** On this branch: the version's, or one that starts from it and has none of its own yet. If there are later versions
     * there, the first save makes a branch by itself. */
    | { kind: "continue"; branchId: string }
    | { kind: "new_branch"; name: string };

export interface RestoreRequested {
    projectId: string;
    versionId: string;
    /** The version's, on its branch: it names the folder. null while it isn't known. */
    number: number | null;
}

/** What the user is told before a version is brought back. */
export interface RestorePlan {
    /** The project's file on this computer, which becomes the version. null: it goes in a new folder. */
    file: { path: string; name: string } | null;
    /** The one that file is in, or the new one: shortened, to show. */
    folder: string;
    /** The DAW that opens it. */
    dawName: string | null;
    /** What may be in the way when that DAW opens it, or null. */
    openingHint: string | null;
    /** When it was saved with a later release of the DAW than this computer's: the two, as they are called. */
    newer: { saved: string; here: string } | null;
}

/** main gets the last version of another branch, as a new one. */
export interface ReplaceMain {
    projectId: string;
    branchId: string;
    /** The branch's last version, as the user saw it. */
    versionId: string;
    mainId: string;
    /** main's last version, or the one it starts from, as the user saw it. null: none. */
    mainVersionId: string | null;
}

export type ProjectAction =
    /** In its DAW. */
    | { type: "open"; file: string }
    /** `file`: the one the plan told of, or null for a new folder. What it holds is on StemHub first, or nothing changes.
     * `isOpened`: in its DAW, once it is there. */
    | ({ type: "restore_version"; then: RestoreThen; file: string | null; isOpened: boolean } & RestoreRequested)
    /** From the version this file holds. Its next saves go there; it stays where it is. */
    | { type: "new_branch"; file: string; versionId: string; name: string }
    | ({ type: "replace_main" } & ReplaceMain)
    /** With its versions, for everyone. Never main. */
    | { type: "delete_branch"; projectId: string; branchId: string }
    /** Asks in which folder a project that isn't on this computer is to go. */
    | { type: "choose_restore_folder"; projectId: string }
    /** null: no message. */
    | { type: "set_message"; versionId: string; message: string | null }
    | { type: "stop" | "resume" | "restore" | "cancel_restore"; projectId: string }
    /** The user has seen that its versions go on a branch of their own. */
    | { type: "seen_own_branch"; projectId: string }
    /** StemHub no longer has this file's project: makes a new one, from the file as it is now. `unsent`: how many versions the user knows they lose. */
    | { type: "new_project"; file: string; unsent: number }
    /** Takes the project's files off the list; they stay where they are. `unsent`: how many versions the user knows they lose. */
    | { type: "remove_project"; projectId: string; unsent: number }
    /** Takes one that isn't there off the list. */
    | { type: "remove_file"; file: string }
    | { type: "approve" | "retry" | "discard"; versionId: string }
    /** null: a new project. */
    | { type: "answer"; file: string; projectId: string | null }
    /** Asks no more until its next save. */
    | { type: "dismiss"; file: string }
    /** Of those found. */
    | { type: "send_files"; files: readonly string[] }
    /** Asks where the file is now. */
    | { type: "locate"; file: string }
    /** Asks which one. */
    | { type: "add_folder" }
    /** One of the usual ones that was left out. */
    | { type: "follow_folder"; path: string }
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
    /** What restoring a version would do, or why it can't be. */
    planRestore(version: RestoreRequested): Promise<RestorePlan | { problem: string }>;
    /** The last saved first. null while the app core isn't ready, or doesn't know yet who signed in. */
    found(): Promise<readonly FoundFile[] | null>;
}
