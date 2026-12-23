// @vitest-environment node
import { expect, it, vi } from "vitest";
import { openAtLogin } from "./openAtLogin";

const appWith = (settings: Record<string, boolean>, isPackaged = true) =>
    ({ isPackaged, getLoginItemSettings: vi.fn(() => settings), setLoginItemSettings: vi.fn() }) as unknown as Parameters<typeof openAtLogin>[0];

it("asks macOS, which tells when it opened the app", () => {
    const app = appWith({ openAtLogin: true, wasOpenedAtLogin: true });
    const login = openAtLogin(app, "darwin", []);
    expect(login.isOn()).toBe(true);
    expect(login.isOpenedByIt()).toBe(true);
    login.set(false);
    expect(app.setLoginItemSettings).toHaveBeenCalledExactlyOnceWith({ openAtLogin: false });
    expect(openAtLogin(appWith({ wasOpenedAtLogin: false }), "darwin", ["--hidden"]).isOpenedByIt()).toBe(false);
});

it("gives Windows an argument, to know it again", () => {
    const app = appWith({ openAtLogin: true, executableWillLaunchAtLogin: true });
    const login = openAtLogin(app, "win32", ["StemHub.exe"]);
    expect(login.isOn()).toBe(true);
    expect(app.getLoginItemSettings).toHaveBeenCalledWith({ args: ["--hidden"] });
    expect(login.isOpenedByIt()).toBe(false);
    login.set(true);
    expect(app.setLoginItemSettings).toHaveBeenCalledExactlyOnceWith({ openAtLogin: true, args: ["--hidden"] });
    expect(openAtLogin(app, "win32", ["StemHub.exe", "--hidden"]).isOpenedByIt()).toBe(true);
});

it("is off once turned off in the Task Manager of Windows", () => {
    expect(openAtLogin(appWith({ openAtLogin: true, executableWillLaunchAtLogin: false }), "win32", []).isOn()).toBe(false);
});

it("does nothing while developing", () => {
    const app = appWith({ openAtLogin: true, wasOpenedAtLogin: true }, false);
    const login = openAtLogin(app, "darwin", []);
    login.set(true);
    expect(login.isOn()).toBeNull();
    expect(login.isOpenedByIt()).toBe(false);
    expect(app.setLoginItemSettings).not.toHaveBeenCalled();
});
