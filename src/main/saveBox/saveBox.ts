// The box in the corner of the screen at each save in the DAW: which version it
// shows, and the message given there. It opens before the version is made, as that
// takes a few seconds. `boxWindow.ts` is its window.
import type { AutoSaved, SavingVersion } from "../autosave";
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
const GONE = "Cette version n’est plus celle affichée.";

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
    /** A version is about to be made. `saved` or `notSaved` follows. */
    saving(saving: SavingVersion): void;
    /** `problem` says why, or null: there was nothing to save. */
    notSaved(versionId: string, problem: string | null): void;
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
    /** The versions being made. Each gives why it wasn't, or null once it is there. */
    const making = new Map<string, PromiseWithResolvers<string | null>>();
    /** The last one made, while the box waits for the next: it goes back to it if there is nothing to save. */
    let previous: SavedVersion | null = null;

    const show = (next: SavedVersion) => {
        version = next;
        window ??= openWindow(() => {
            window = null;
            version = null;
            previous = null;
        });
        window.send(SAVE_BOX_CHANNELS.show, next);
    };
    const versionOf = (save: Save, ownBranch: SavedVersion["ownBranch"], asked: number | null, keptBy?: string): SavedVersion => ({
        versionId: save.version.version_id,
        projectName: fileNameOf(save.project_file),
        number: null,
        ownBranch,
        message: save.version.message,
        asked,
        ...(keptBy !== undefined && { keptBy }),
    });
    const showSave = (save: Save, ownBranch: SavedVersion["ownBranch"], asked: number | null, keptBy?: string) => {
        const shown = versionOf(save, ownBranch, asked, keptBy);
        show(shown);
        // It can take a moment, or never come offline: the box doesn't wait for it.
        void core.nameOf(save).then((name) => {
            if (version === shown) show({ ...shown, ...name });
            else if (previous === shown) previous = { ...shown, ...name };
        });
    };
    /** Made while the box waits for a newer one. */
    const keep = (save: Save) => {
        const kept = versionOf(save, null, null);
        previous = kept;
        void core.nameOf(save).then((name) => {
            if (previous === kept) previous = { ...kept, ...name };
            else if (version?.versionId === kept.versionId && version.number === null) show({ ...version, ...name });
        });
    };

    const fromApp = ({ senderFrame }: BoxEvent) => senderFrame !== null && isAppUrl(senderFrame.url, appOrigin);
    ipc.handle(SAVE_BOX_CHANNELS.read, (event) => (fromApp(event) ? version : null));
    ipc.handle(SAVE_BOX_CHANNELS.addMessage, async (event, versionId, message) => {
        if (!fromApp(event) || typeof message !== "string" || message.length > MAX_MESSAGE_LENGTH) return "Ce message ne peut pas être ajouté.";
        if (!version || versionId !== version.versionId) return GONE;
        if (version.problem !== undefined) return version.problem;
        const coming = making.get(versionId);
        try {
            if (coming) {
                // The user is done: the DAW gets the keyboard back without waiting.
                window?.blur();
                const problem = await coming.promise;
                if (problem !== null) return problem;
            }
            await core.setMessage(versionId, message);
            if (!coming) window?.blur();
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
            previous = null;
            for (const { resolve } of making.values()) resolve(GONE);
            making.clear();
            version = null;
            window?.close();
        },
        saving({ versionId, file, dawName }) {
            const wanted = afterSave();
            if (wanted === "nothing") return;
            // Still there if the box already waits for another.
            if (version && !version.isSaving && version.problem === undefined) previous = version;
            making.set(versionId, Promise.withResolvers());
            const asked = wanted === "ask" ? (asks += 1) : null;
            const keptBy = wanted === "box" && isFirst() ? dawName : undefined;
            show({ versionId, projectName: fileNameOf(file), number: null, ownBranch: null, message: null, asked, isSaving: true, ...(keptBy !== undefined && { keptBy }) });
            if (asked !== null) window?.focus();
        },
        notSaved(versionId, problem) {
            const coming = making.get(versionId);
            if (!coming) return;
            making.delete(versionId);
            coming.resolve(problem ?? "Rien n’a changé dans ce projet depuis sa dernière version.");
            if (version?.versionId !== versionId) return;
            if (problem !== null) show({ ...version, isSaving: false, problem });
            else if (previous) show({ ...previous, asked: version.asked });
            else window?.close();
        },
        ask(wanted) {
            show({ ...wanted, ownBranch: null, asked: (asks += 1) });
            window?.focus();
        },
        saved({ save, savedAt }) {
            const versionId = save.version.version_id;
            const coming = making.get(versionId);
            if (coming) {
                making.delete(versionId);
                coming.resolve(null);
                if (version?.versionId === versionId) showSave(save, null, version.asked, version.keptBy);
                // Otherwise the user closed it, or saved again since.
                else if (version?.isSaving) keep(save);
                return;
            }
            if (Date.now() - savedAt > RECENT_MS) return;
            const wanted = afterSave();
            if (wanted === "nothing") return;
            // What the user writes there is for the newer one.
            if (version?.isSaving) return keep(save);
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
