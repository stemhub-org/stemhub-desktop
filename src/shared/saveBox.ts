// What the corner box and the app core tell each other (src/preload/saveBox.ts exposes it as window.saveBox).

export const SAVE_BOX_CHANNELS = {
    read: "save-box:read",
    show: "save-box:show",
    addMessage: "save-box:add-message",
    resize: "save-box:resize",
    close: "save-box:close",
} as const;

export const MAX_MESSAGE_LENGTH = 500;

/** The version the box is about. */
export interface SavedVersion {
    versionId: string;
    projectName: string;
    /** null while it isn't known. */
    number: number | null;
    /** The branch made for it, when it couldn't go on the one it was meant for: that one (`from`) had later versions, or is gone (null). */
    ownBranch: { name: string; from: string | null } | null;
    /** The message it has already. */
    message: string | null;
    /** Which time the user asked to write one: the box takes the keyboard, and waits. null: they didn't. */
    asked: number | null;
    /** The DAW that keeps the keyboard. Only the first time the box shows, to tell the user how it works. */
    keptBy?: string;
    /** It is still being made: a message given meanwhile is added once it is there. */
    isSaving?: boolean;
    /** Why it couldn't be made. */
    problem?: string;
}

export interface SaveBoxBridge {
    /** null if there is nothing to show any more. */
    read(): Promise<SavedVersion | null>;
    /** Gives what stops listening. */
    onShow(listener: (version: SavedVersion) => void): () => void;
    /** Gives what went wrong, or null. Waits for the version if it is still being made. */
    addMessage(versionId: string, message: string): Promise<string | null>;
    /** The box's height, in pixels. */
    resize(height: number): void;
    /** Ignored if the box now shows another version. */
    close(versionId: string): void;
}
