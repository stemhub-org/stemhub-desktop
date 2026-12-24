// The new versions of the app, between the Settings page and the app core (window.stemhub.updates).

export const UPDATES_CHANNELS = {
    read: "updates:read",
    changed: "updates:changed",
    check: "updates:check",
    install: "updates:install",
} as const;

/** A newer version of the app, to install now. */
export interface AppUpdate {
    version: string;
    /** true: it is downloaded, and installs itself. false: the user has to download it. */
    isReady: boolean;
}

export interface UpdatesBridge {
    /** null: none is known. */
    read(): Promise<AppUpdate | null>;
    /** Gives what stops listening. */
    onChange(listener: (update: AppUpdate | null) => void): () => void;
    /** Looks for one now. Ends with what to tell the user, or null: `read` has one. */
    check(): Promise<string | null>;
    /** Restarts the app in its new version, or opens the page to download it. */
    install(): void;
}
