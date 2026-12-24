// The menu of the icon in the menu bar (macOS) or the notification area (Windows): what
// auto-save does, and the few things to do without opening the app.
import { z } from "zod";
import { ApiError } from "../api/errors";
import type { Core } from "../core";
import type { PanelWindow } from "../panelWindow";
import type { Updates } from "../updates";
import { isAppUrl } from "../routes";
import { fileNameOf } from "../versionNames";
import { MENU_CHANNELS, type MenuState, type MenuTarget } from "../../shared/menu";
import type { LastSaveKeeper } from "./lastSave";
import type { OpenAtLogin } from "./openAtLogin";

export const PAUSE_MS = 60 * 60_000;
/** A click on the icon closes the menu first, as a click elsewhere: it isn't meant to open it again. */
const REOPEN_MS = 250;
const MAX_HEIGHT = 1_000;

const targetSchema = z.union([z.object({ page: z.enum(["home", "settings"]) }), z.object({ page: z.literal("project"), projectId: z.guid() }), z.object({ page: z.literal("restore"), projectId: z.guid(), versionId: z.guid() })]);

interface MenuEvent {
    senderFrame: { url: string } | null;
}

export interface MenuOptions {
    ipc: {
        handle(channel: string, listener: (event: MenuEvent, ...args: unknown[]) => unknown): unknown;
        on(channel: string, listener: (event: MenuEvent, ...args: unknown[]) => void): unknown;
    };
    appOrigin: string;
    openWindow: (onClosed: () => void) => PanelWindow;
    core: { activity: Core["activity"]; autoSave: Pick<Core["autoSave"], "pausedUntil" | "pause" | "list">; queue: Pick<Core["queue"], "list"> };
    isSignedIn: () => boolean;
    lastSave: Pick<LastSaveKeeper, "get">;
    login: Pick<OpenAtLogin, "isOn" | "set">;
    updates: Updates;
    openApp: (target: MenuTarget) => void;
    writeMessage: () => void;
    quit: () => void;
}

export interface Menu {
    /** The icon was clicked. */
    toggle(): void;
    /** Something it shows may have changed. */
    refresh(): void;
    /** Another user, or none: what the others did isn't for them. */
    forget(): void;
}

export function serveMenu({ ipc, appOrigin, openWindow, core, isSignedIn, lastSave, login, updates, openApp, writeMessage, quit }: MenuOptions): Menu {
    let window: PanelWindow | null = null;
    let closedAt = 0;
    let activity: MenuState["activity"] = null;
    /** Changes with the user. */
    let user = 0;

    const state = (): MenuState => {
        // Another user's go out once they sign in again.
        const queued = core.queue.list().filter((one) => one.state !== "other_account");
        const isRefused = (one: (typeof queued)[number]) => one.state === "failed" || one.state === "needs_approval";
        const summary = (some: typeof queued) => ({ count: some.length, problem: some.find(({ problem }) => problem !== null)?.problem ?? null });
        const notSaved = core.autoSave.list().flatMap(({ file, problem, state: step }) => (step === "waiting" && problem !== null ? [{ fileName: fileNameOf(file), problem }] : []));
        return {
            isSignedIn: isSignedIn(),
            pausedUntil: core.autoSave.pausedUntil,
            waiting: summary(queued.filter((one) => !isRefused(one))),
            refused: summary(queued.filter(isRefused)),
            notSaved,
            lastSave: lastSave.get(),
            activity,
            opensAtLogin: login.isOn(),
            update: updates.get(),
        };
    };
    const refresh = () => window?.send(MENU_CHANNELS.changed, state());
    const readActivity = async () => {
        if (!isSignedIn()) return;
        const asker = user;
        try {
            const latest = await core.activity();
            if (asker !== user) return;
            activity = latest;
            refresh();
        } catch (error) {
            // Offline: what was known stays.
            if (!(error instanceof ApiError)) console.error("Couldn't read the activity:", error);
        }
    };
    /** Closes the menu, then does what was chosen. */
    const choose = (action: () => void) => {
        window?.close();
        action();
    };

    const fromApp = ({ senderFrame }: MenuEvent) => senderFrame !== null && isAppUrl(senderFrame.url, appOrigin);
    const on = (channel: string, listener: (value: unknown) => void) =>
        ipc.on(channel, (event, value) => {
            if (fromApp(event)) listener(value);
        });
    ipc.handle(MENU_CHANNELS.read, (event) => (fromApp(event) ? state() : null));
    on(MENU_CHANNELS.pause, (isPaused) => core.autoSave.pause(isPaused === true ? Date.now() + PAUSE_MS : null));
    on(MENU_CHANNELS.openAtLogin, (isOn) => {
        login.set(isOn === true);
        refresh();
    });
    on(MENU_CHANNELS.writeMessage, () => choose(writeMessage));
    on(MENU_CHANNELS.open, (value) => {
        const target = targetSchema.safeParse(value);
        if (target.success) choose(() => openApp(target.data));
    });
    on(MENU_CHANNELS.installUpdate, () => choose(updates.install));
    on(MENU_CHANNELS.quit, () => choose(quit));
    on(MENU_CHANNELS.close, () => window?.close());
    on(MENU_CHANNELS.resize, (height) => {
        if (typeof height === "number" && height > 0) window?.resize(Math.min(Math.ceil(height), MAX_HEIGHT));
    });

    return {
        refresh,
        forget() {
            user += 1;
            activity = null;
            refresh();
        },
        toggle() {
            if (window) return window.close();
            if (Date.now() - closedAt < REOPEN_MS) return;
            window = openWindow(() => {
                window = null;
                closedAt = Date.now();
            });
            window.focus();
            void readActivity();
        },
    };
}
