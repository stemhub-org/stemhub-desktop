// The last version saved from this computer, for the menu.
import type { AutoSaved } from "../autosave";
import type { Save, Sent } from "../saves";
import type { LastSave } from "../../shared/menu";
import { fileNameOf, type VersionName } from "../versionNames";

export interface LastSaveKeeper {
    get(): LastSave | null;
    saved(saved: Pick<AutoSaved, "save" | "savedAt">): void;
    sent(sent: Sent): void;
    described(versionId: string, message: string | null): void;
    clear(): void;
}

export function keepLastSave(nameOf: (save: Save) => Promise<VersionName>, onChange: () => void): LastSaveKeeper {
    let last: LastSave | null = null;
    const change = (versionId: string, next: Partial<LastSave>) => {
        if (last?.versionId !== versionId) return;
        last = { ...last, ...next };
        onChange();
    };
    const name = async (save: Save) => change(save.version.version_id, await nameOf(save));

    return {
        get: () => last,
        saved({ save, savedAt }) {
            const { version_id: versionId, message, manifest } = save.version;
            last = { versionId, projectName: fileNameOf(save.project_file), number: null, dawName: manifest.daw.name, message, savedAt, isSent: false };
            onChange();
            void name(save);
        },
        sent({ save, version }) {
            change(version.id, { isSent: true, message: version.message });
            // Its number is another one on a new branch, and wasn't known if it was saved offline.
            if (save.own_branch || last?.number === null) void name(save);
        },
        described: (versionId, message) => change(versionId, { message: message?.trim() || null }),
        clear() {
            last = null;
            onChange();
        },
    };
}
