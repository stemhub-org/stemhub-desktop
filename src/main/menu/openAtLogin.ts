// Whether the app opens with the computer: auto-save only works while it runs.
import type { App } from "electron";

/** Given by Windows at login, so that the app starts without its window. macOS tells by itself. */
const HIDDEN = "--hidden";

type LoginApp = Pick<App, "isPackaged" | "getLoginItemSettings" | "setLoginItemSettings">;

export interface OpenAtLogin {
    /** null while developing: the system would open Electron itself. */
    isOn(): boolean | null;
    set(isOn: boolean): void;
    /** Whether the system, not the user, has just opened the app. */
    isOpenedByIt(): boolean;
}

export function openAtLogin(app: LoginApp, platform: NodeJS.Platform, argv: readonly string[]): OpenAtLogin {
    const args = platform === "win32" ? { args: [HIDDEN] } : {};
    return {
        isOn() {
            if (!app.isPackaged) return null;
            const { openAtLogin: isAsked, executableWillLaunchAtLogin: isAllowed } = app.getLoginItemSettings(args);
            // Windows: the user can turn it off in the Task Manager too.
            return isAsked && (platform !== "win32" || isAllowed);
        },
        set(isOn) {
            if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: isOn, ...args });
        },
        isOpenedByIt: () => (platform === "win32" ? argv.includes(HIDDEN) : app.isPackaged && app.getLoginItemSettings().wasOpenedAtLogin),
    };
}
