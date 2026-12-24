// What the menu bar's menu and the app core tell each other (src/preload/menu.ts exposes it as window.menu).
import type { ActivityItem } from "@/types/activity";
import type { AppUpdate } from "./updates";

export const MENU_CHANNELS = {
    read: "menu:read",
    changed: "menu:changed",
    pause: "menu:pause",
    openAtLogin: "menu:open-at-login",
    writeMessage: "menu:write-message",
    open: "menu:open",
    installUpdate: "menu:install-update",
    quit: "menu:quit",
    resize: "menu:resize",
    close: "menu:close",
} as const;

/** The last version saved from this computer since the app started. */
export interface LastSave {
    versionId: string;
    projectName: string;
    /** null while it isn't known. */
    number: number | null;
    dawName: string;
    message: string | null;
    /** In milliseconds. */
    savedAt: number;
    isSent: boolean;
}

export interface MenuState {
    isSignedIn: boolean;
    /** In milliseconds, or null: no version is made until then. */
    pausedUntil: number | null;
    /** The versions still on this computer only, and what stops them. */
    waiting: { count: number; problem: string | null };
    /** The versions that won't be sent by themselves, and why. */
    refused: { count: number; problem: string | null };
    /** The project files that couldn't be made into a version, and why. */
    notSaved: readonly { fileName: string; problem: string }[];
    lastSave: LastSave | null;
    /** What the others did lately. null: not known, as offline. */
    activity: readonly { item: ActivityItem; projectId: string; projectName: string }[] | null;
    /** null: this can't be chosen here. */
    opensAtLogin: boolean | null;
    /** A newer version of the app. */
    update: AppUpdate | null;
}

/** What the menu opens in the app's window. */
export type MenuTarget = { page: "home" | "settings" } | { page: "project"; projectId: string } | { page: "restore"; projectId: string; versionId: string };

export interface MenuBridge {
    read(): Promise<MenuState | null>;
    /** Gives what stops listening. */
    onChange(listener: (state: MenuState) => void): () => void;
    pause(isPaused: boolean): void;
    openAtLogin(isOn: boolean): void;
    /** Opens the corner box on the last version. */
    writeMessage(): void;
    open(target: MenuTarget): void;
    /** Restarts the app in its new version, or opens the page to download it. */
    installUpdate(): void;
    quit(): void;
    /** The menu's height, in pixels. */
    resize(height: number): void;
    close(): void;
}
