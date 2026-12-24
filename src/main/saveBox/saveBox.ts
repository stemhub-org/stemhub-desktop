// The box in the corner of the screen after each save in the DAW: which version it
// shows, and the message given there. `boxWindow.ts` is its window.
import type { AutoSaved } from "../autosave";
import { ApiError } from "../api/errors";
import type { Core } from "../core";
import type { PanelWindow } from "../panelWindow";
import { isAppUrl } from "../routes";
import type { Save, Sent } from "../saves";
import { MAX_MESSAGE_LENGTH, SAVE_BOX_CHANNELS, type SavedVersion } from "../../shared/saveBox";
import type { AfterSave } from "../../shared/settings";
import { fileNameOf } from "../versionNames";

/** An older save, found at the start or that had to wait, isn't what the user is doing. */
const RECENT_MS = 60_000;
const MAX_HEIGHT = 400;

interface BoxEvent {
    senderFrame: { url: string } | null;
}

export interface SaveBoxOptions {
    ipc: {
        handle(channel: string, listener: (event: BoxEvent, ...args: unknown[]) => unknown): unknown;
        on(channel: string, listener: (event: BoxEvent, ...args: unknown[]) => void): unknown;
    };
    appOrigin: string;
    openWindow: (onClosed: () => void) => PanelWindow;
    core: Pick<Core, "nameOf" | "setMessage">;
    /** As the user chose. */
    afterSave: () => AfterSave;
    /** true the first time the box shows. */
    isFirst: () => boolean;
}

export interface SaveBox {
    saved(saved: Pick<AutoSaved, "save" | "savedAt">): void;
    sent(sent: Sent): void;
    /** Opens it on a version, with the keyboard: the user asked to write its message. */
    ask(version: Pick<SavedVersion, "versionId" | "projectName" | "number" | "message">): void;
    /** Another user signs in, or nobody: it was the one before's. */
    forget(): void;
}

export function serveSaveBox({ ipc, appOrigin, openWindow, core, afterSave, isFirst }: SaveBoxOptions): SaveBox {
    let version: SavedVersion | null = null;
    let window: PanelWindow | null = null;
    let asks = 0;
    /** The branch made for a save, until the user is told. */
    let untold: Save["own_branch"] = null;

    const show = (next: SavedVersion) => {
        version = next;
        window ??= openWindow(() => {
            window = null;
            version = null;
        });
        window.send(SAVE_BOX_CHANNELS.show, next);
    };
    const showSave = (save: Save, ownBranch: SavedVersion["ownBranch"], asked: number | null, keptBy?: string) => {
        const shown: SavedVersion = {
            versionId: save.version.version_id,
            projectName: fileNameOf(save.project_file),
            number: null,
            ownBranch,
            message: save.version.message,
            asked,
            ...(keptBy !== undefined && { keptBy }),
        };
        show(shown);
        // It can take a moment, or never come offline: the box doesn't wait for it.
        void core.nameOf(save).then((name) => {
            if (version === shown) show({ ...shown, ...name });
        });
    };

    const fromApp = ({ senderFrame }: BoxEvent) => senderFrame !== null && isAppUrl(senderFrame.url, appOrigin);
    ipc.handle(SAVE_BOX_CHANNELS.read, (event) => (fromApp(event) ? version : null));
    ipc.handle(SAVE_BOX_CHANNELS.addMessage, async (event, versionId, message) => {
        if (!fromApp(event) || typeof message !== "string" || message.length > MAX_MESSAGE_LENGTH) return "Ce message ne peut pas être ajouté.";
        if (!version || versionId !== version.versionId) return "Cette version n’est plus celle affichée.";
        try {
            await core.setMessage(version.versionId, message);
            window?.blur();
            return null;
        } catch (error) {
            if (error instanceof ApiError) return error.message;
            console.error("Couldn't add a message:", error);
            return "Un problème est survenu. Réessaie.";
        }
    });
    ipc.on(SAVE_BOX_CHANNELS.resize, (event, height) => {
        if (fromApp(event) && typeof height === "number" && height > 0) window?.resize(Math.min(Math.ceil(height), MAX_HEIGHT));
    });
    ipc.on(SAVE_BOX_CHANNELS.close, (event, versionId) => {
        if (fromApp(event) && versionId === version?.versionId) window?.close();
    });

    return {
        forget() {
            untold = null;
            version = null;
            window?.close();
        },
        ask(wanted) {
            show({ ...wanted, ownBranch: null, asked: (asks += 1) });
            window?.focus();
        },
        saved({ save, savedAt }) {
            if (Date.now() - savedAt > RECENT_MS) return;
            const wanted = afterSave();
            if (wanted === "nothing") return;
            if (wanted === "box") return showSave(save, null, null, isFirst() ? save.version.manifest.daw.name : undefined);
            showSave(save, null, (asks += 1));
            window?.focus();
        },
        sent({ save }) {
            if (save.own_branch) untold = save.own_branch;
            if (!untold || untold.id !== save.branch_id) return;
            // Told even if the box is gone. While it shows another save, this waits for the next one sent to that branch.
            if (version && version.versionId !== save.version.version_id) return;
            const { name, from } = untold;
            untold = null;
            // The user may be writing in it.
            showSave(save, { name, from }, version?.asked ?? null);
        },
    };
}
