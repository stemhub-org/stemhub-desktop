// The settings of this computer: kept in a file of the app's, except opening at login, which the system keeps.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { AFTER_SAVE, SETTINGS_CHANNELS, type AfterSave, type AppSettings, type SettingsChange } from "../shared/settings";
import { codeOf } from "./files/disk";
import type { OpenAtLogin } from "./menu";
import { isAppUrl } from "./routes";

const afterSaveSchema = z.enum(AFTER_SAVE);
const recordSchema = z.object({ format: z.literal(1), after_save: afterSaveSchema, set_up: z.boolean().default(false), box_known: z.boolean().default(false) });
const changeSchema: z.ZodType<SettingsChange> = z.union([
    z.strictObject({ afterSave: afterSaveSchema }),
    z.strictObject({ opensAtLogin: z.boolean() }),
    z.strictObject({ isSetUp: z.literal(true) }),
]);

interface Kept {
    afterSave: AfterSave;
    /** The user went through the first launch. */
    isSetUp: boolean;
    /** The corner box was shown once. */
    isBoxKnown: boolean;
}

export class Preferences {
    private current: Kept;

    constructor(private readonly file: string) {
        this.current = read(file);
    }

    get afterSave(): AfterSave {
        return this.current.afterSave;
    }

    get isSetUp(): boolean {
        return this.current.isSetUp;
    }

    /** true once: the user is told how the box works. */
    isFirstBox(): boolean {
        if (this.current.isBoxKnown) return false;
        this.change({ isBoxKnown: true });
        return true;
    }

    change(change: Partial<Kept>): void {
        this.current = { ...this.current, ...change };
        const { afterSave, isSetUp, isBoxKnown } = this.current;
        try {
            mkdirSync(dirname(this.file), { recursive: true });
            writeFileSync(`${this.file}.part`, JSON.stringify({ format: 1, after_save: afterSave, set_up: isSetUp, box_known: isBoxKnown }), { mode: 0o600 });
            renameSync(`${this.file}.part`, this.file);
        } catch (error) {
            // Kept until the app quits.
            console.error("Couldn't record the settings:", error);
        }
    }
}

function read(file: string): Kept {
    try {
        const { after_save, set_up, box_known } = recordSchema.parse(JSON.parse(readFileSync(file, "utf8")));
        return { afterSave: after_save, isSetUp: set_up, isBoxKnown: box_known };
    } catch (error) {
        if (codeOf(error) !== "ENOENT") console.error("Couldn't read the settings:", error);
        return { afterSave: "box", isSetUp: false, isBoxKnown: false };
    }
}

interface SettingsEvent {
    senderFrame: { url: string } | null;
}

interface Options {
    ipc: {
        handle(channel: string, listener: (event: SettingsEvent, ...args: unknown[]) => unknown): unknown;
        on(channel: string, listener: (event: SettingsEvent, ...args: unknown[]) => void): unknown;
    };
    appOrigin: string;
    /** Sends to the app's window. */
    send(channel: string, settings: AppSettings): void;
    preferences: Preferences;
    login: Pick<OpenAtLogin, "isOn" | "set">;
    appVersion: string;
    /** The user has just gone through the first launch. */
    onSetUp: () => void;
    showLog: () => void;
}

export interface ServedSettings {
    /** Something they show may have changed elsewhere. */
    refresh(): void;
}

/** Opens them to the app's own pages. */
export function serveSettings({ ipc, appOrigin, send, preferences, login, appVersion, onSetUp, showLog }: Options): ServedSettings {
    const fromApp = ({ senderFrame }: SettingsEvent) => senderFrame !== null && isAppUrl(senderFrame.url, appOrigin);
    const settings = (): AppSettings => ({ afterSave: preferences.afterSave, opensAtLogin: login.isOn(), isSetUp: preferences.isSetUp, appVersion });
    const refresh = () => send(SETTINGS_CHANNELS.changed, settings());

    ipc.handle(SETTINGS_CHANNELS.read, (event) => (fromApp(event) ? settings() : null));
    ipc.on(SETTINGS_CHANNELS.change, (event, value) => {
        const change = changeSchema.safeParse(value);
        if (!fromApp(event) || !change.success) return;
        if ("opensAtLogin" in change.data) login.set(change.data.opensAtLogin);
        else preferences.change(change.data);
        if ("isSetUp" in change.data) onSetUp();
        refresh();
    });
    ipc.on(SETTINGS_CHANNELS.showLog, (event) => {
        if (fromApp(event)) showLog();
    });
    return { refresh };
}
