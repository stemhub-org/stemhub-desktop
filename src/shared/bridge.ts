// What the app's pages can ask the app core (src/preload exposes it as window.stemhub).
import type { ProjectsBridge } from "./projects";
import type { SettingsBridge } from "./settings";
import type { UpdatesBridge } from "./updates";

export const SESSION_CHANNELS = {
    read: "session:read",
    save: "session:save",
    clear: "session:clear",
    changed: "session:changed",
    signInWithBrowser: "session:browser",
} as const;

export const FRAME_CHANNELS = {
    readAutoSave: "frame:auto-save",
    autoSaveChanged: "frame:auto-save-changed",
    pause: "frame:pause",
    theme: "frame:theme",
} as const;

export interface AutoSaveStatus {
    /** In milliseconds, or null: no version is made until then. */
    pausedUntil: number | null;
}

/** The app core asks the window for one of its pages. */
export const OPEN_PAGE_CHANNEL = "page:open";

export interface StemhubBridge {
    /** The menu leads to a page: the listener shows it, without loading the app again. */
    onOpenPage(listener: (path: string) => void): void;
    /** For the window's title bar. */
    frame: {
        /** null while it isn't known. */
        autoSave(): Promise<AutoSaveStatus | null>;
        /** Gives what stops listening. */
        onAutoSave(listener: (status: AutoSaveStatus | null) => void): () => void;
        /** For an hour, or ends the pause. */
        pause(isPaused: boolean): void;
        /** The page's theme: the system draws the window's buttons in it. */
        showTheme(isDark: boolean): void;
    };
    /** For the Local home. */
    projects: ProjectsBridge;
    /** For the Settings page. */
    settings: SettingsBridge;
    /** The new versions of the app. */
    updates: UpdatesBridge;
    session: {
        /** The signed-in user's access token, or null while signed out. */
        token(): string | null;
        save(token: string, remember: boolean): void;
        clear(): void;
        /** Opens the browser. Ends with why it didn't open, or null: signed in, or no longer wanted. */
        signInWithBrowser(): Promise<string | null>;
    };
}
