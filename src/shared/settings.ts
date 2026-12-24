// The app's settings on this computer, between the Settings page and the app core (window.stemhub.settings).

export const SETTINGS_CHANNELS = {
    read: "settings:read",
    changed: "settings:changed",
    change: "settings:change",
    showLog: "settings:show-log",
} as const;

/**
 * What the corner box does after each save in the DAW:
 * - box: shows for a few seconds; the DAW keeps the keyboard
 * - ask: takes the keyboard, and waits for a message
 * - nothing: stays away, except to tell that a version went on another branch
 */
export const AFTER_SAVE = ["box", "ask", "nothing"] as const;
export type AfterSave = (typeof AFTER_SAVE)[number];

export interface AppSettings {
    afterSave: AfterSave;
    /** null: this can't be chosen here. */
    opensAtLogin: boolean | null;
    /** false until the user went through the first launch. */
    isSetUp: boolean;
    appVersion: string;
}

export type SettingsChange = { afterSave: AfterSave } | { opensAtLogin: boolean } | { isSetUp: true };

export interface SettingsBridge {
    read(): Promise<AppSettings | null>;
    /** Gives what stops listening. */
    onChange(listener: (settings: AppSettings) => void): () => void;
    change(change: SettingsChange): void;
    /** Shows the file of the app's errors in its folder. */
    showLog(): void;
}
