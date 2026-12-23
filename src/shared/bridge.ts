// What the app's pages can ask the app core (src/preload exposes it as window.stemhub).

export const SESSION_CHANNELS = {
    read: "session:read",
    save: "session:save",
    clear: "session:clear",
    changed: "session:changed",
} as const;

/** The app core asks the window for one of its pages. */
export const OPEN_PAGE_CHANNEL = "page:open";

export interface StemhubBridge {
    /** The menu leads to a page: the listener shows it, without loading the app again. */
    onOpenPage(listener: (path: string) => void): void;
    session: {
        /** The signed-in user's access token, or null while signed out. */
        token(): string | null;
        save(token: string, remember: boolean): void;
        clear(): void;
    };
}
