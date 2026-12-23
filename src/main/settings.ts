// The settings of this computer: kept in a file of the app's, except opening at login, which the system keeps.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { AFTER_SAVE, SETTINGS_CHANNELS, type AfterSave, type AppSettings, type SettingsChange } from "../shared/settings";
import { codeOf } from "./files/disk";
import type { OpenAtLogin } from "./menu";
import { isAppUrl } from "./routes";

const afterSaveSchema = z.enum(AFTER_SAVE);
const recordSchema = z.object({ format: z.literal(1), after_save: afterSaveSchema });
const changeSchema: z.ZodType<SettingsChange> = z.union([z.strictObject({ afterSave: afterSaveSchema }), z.strictObject({ opensAtLogin: z.boolean() })]);

export class Preferences {
    private current: AfterSave;

    constructor(private readonly file: string) {
        this.current = read(file);
    }

    get afterSave(): AfterSave {
        return this.current;
    }

    set(afterSave: AfterSave): void {
        this.current = afterSave;
        try {
            mkdirSync(dirname(this.file), { recursive: true });
            writeFileSync(`${this.file}.part`, JSON.stringify({ format: 1, after_save: afterSave }), { mode: 0o600 });
            renameSync(`${this.file}.part`, this.file);
        } catch (error) {
            // Kept until the app quits.
            console.error("Couldn't record the settings:", error);
        }
    }
}

function read(file: string): AfterSave {
    try {
        return recordSchema.parse(JSON.parse(readFileSync(file, "utf8"))).after_save;
    } catch (error) {
        if (codeOf(error) !== "ENOENT") console.error("Couldn't read the settings:", error);
        return "box";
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
}

export interface ServedSettings {
    /** Something they show may have changed elsewhere. */
    refresh(): void;
}

/** Opens them to the app's own pages. */
export function serveSettings({ ipc, appOrigin, send, preferences, login, appVersion }: Options): ServedSettings {
    const fromApp = ({ senderFrame }: SettingsEvent) => senderFrame !== null && isAppUrl(senderFrame.url, appOrigin);
    const settings = (): AppSettings => ({ afterSave: preferences.afterSave, opensAtLogin: login.isOn(), appVersion });
    const refresh = () => send(SETTINGS_CHANNELS.changed, settings());

    ipc.handle(SETTINGS_CHANNELS.read, (event) => (fromApp(event) ? settings() : null));
    ipc.on(SETTINGS_CHANNELS.change, (event, value) => {
        const change = changeSchema.safeParse(value);
        if (!fromApp(event) || !change.success) return;
        if ("afterSave" in change.data) preferences.set(change.data.afterSave);
        else login.set(change.data.opensAtLogin);
        refresh();
    });
    return { refresh };
}
