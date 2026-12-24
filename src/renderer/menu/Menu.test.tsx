import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LastSave, MenuBridge, MenuState } from "../../shared/menu";
import { Menu } from "./Menu";

const PAUSE_END = new Date(2026, 11, 23, 17, 42).getTime();
const V16: LastSave = { versionId: "a", projectName: "Night Drive", number: 16, dawName: "Some DAW", message: null, savedAt: new Date(2026, 11, 23, 16, 42).getTime(), isSent: true };
const STATE: MenuState = { isSignedIn: true, pausedUntil: null, waiting: { count: 0, problem: null }, refused: { count: 0, problem: null }, notSaved: [], lastSave: V16, activity: null, opensAtLogin: false, update: null };
const ITEM = {
    item: {
        id: "version_saved:1",
        type: "version_saved" as const,
        occurred_at: new Date().toISOString(),
        actor: { id: "maya", username: "maya" },
        branch: { id: "b", name: "main", is_deleted: false },
        version: null,
        pull_request: null,
    },
    projectId: "late",
    projectName: "Late Night",
};

let change: (state: MenuState) => void;
const bridge = { pause: vi.fn(), openAtLogin: vi.fn(), writeMessage: vi.fn(), open: vi.fn(), installUpdate: vi.fn(), quit: vi.fn(), resize: vi.fn(), close: vi.fn() };
const open = async (state: Partial<MenuState> = {}) => {
    window.menu = {
        ...bridge,
        read: async () => ({ ...STATE, ...state }),
        onChange: (listener) => {
            change = listener;
            return vi.fn();
        },
    } satisfies MenuBridge;
    await act(async () => void render(<Menu />));
};
const click = (name: string | RegExp, role = "button") => fireEvent.click(screen.getByRole(role, { name }));

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("ResizeObserver", class {
        constructor(private readonly tell: () => void) {}
        observe() {
            this.tell();
        }
        disconnect() {}
    });
});

describe("the menu's page", () => {
    it("shows the last version, and lets its message be written", async () => {
        await open();
        expect(bridge.resize).toHaveBeenCalled();
        expect(screen.getByText("Auto-save on")).toBeTruthy();
        expect(screen.getByText("Last save in Some DAW")).toBeTruthy();
        expect(screen.getByText("v16 saved automatically")).toBeTruthy();
        expect(screen.getByText("16:42")).toBeTruthy();
        click("Add a message to v16");
        expect(bridge.writeMessage).toHaveBeenCalledOnce();
        act(() => change({ ...STATE, lastSave: { ...V16, number: null, message: "808", isSent: false } }));
        expect(screen.getByText("Saved on this computer")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Change the message of this version" })).toBeTruthy();
    });

    it("tells what is late, and why", async () => {
        await open({ lastSave: null, waiting: { count: 1, problem: "Can't reach StemHub." }, notSaved: [{ fileName: "Song", problem: "Can't be read." }] });
        expect(screen.getByText(/Save a project in your DAW/)).toBeTruthy();
        expect(screen.getByText("1 version waiting to be sent. Can't reach StemHub.")).toBeTruthy();
        expect(screen.getByText("Song isn't saved yet. Can't be read.")).toBeTruthy();
        act(() => change({ ...STATE, waiting: { count: 3, problem: null }, refused: { count: 1, problem: "Too big." } }));
        expect(screen.getByText(/3 versions waiting/)).toBeTruthy();
        expect(screen.getByText("1 version not sent, kept on this computer. Too big.")).toBeTruthy();
        act(() => change({ ...STATE, refused: { count: 2, problem: null } }));
        expect(screen.getByText(/2 versions not sent.*outside the project/)).toBeTruthy();
    });

    it("pauses, and says until when", async () => {
        await open();
        click(/Pause auto-save/, "checkbox");
        expect(bridge.pause).toHaveBeenLastCalledWith(true);
        act(() => change({ ...STATE, pausedUntil: PAUSE_END }));
        expect(screen.getByText("Paused until 17:42")).toBeTruthy();
        expect(screen.getByRole("checkbox", { name: /Pause/ }).getAttribute("aria-checked")).toBe("true");
        click(/Pause auto-save/, "checkbox");
        expect(bridge.pause).toHaveBeenLastCalledWith(false);
    });

    it("opens with the computer, where that can be chosen", async () => {
        await open();
        click(/computer starts/, "checkbox");
        expect(bridge.openAtLogin).toHaveBeenCalledExactlyOnceWith(true);
        act(() => change({ ...STATE, opensAtLogin: null }));
        expect(screen.queryByRole("checkbox", { name: /computer starts/ })).toBeNull();
    });

    it("leads to the app, its settings, and what the others did", async () => {
        await open({ activity: [ITEM] });
        click("Open StemHub");
        click("Settings");
        expect(screen.getByText("Late Night · just now")).toBeTruthy();
        click(/maya saved a version on Original Mix/);
        expect(bridge.open.mock.calls).toEqual([[{ page: "home" }], [{ page: "settings" }], [{ page: "project", projectId: "late" }]]);
        click("Quit StemHub");
        expect(bridge.quit).toHaveBeenCalledOnce();
        fireEvent.keyDown(window, { key: "a" });
        expect(bridge.close).not.toHaveBeenCalled();
        fireEvent.keyDown(window, { key: "Escape" });
        expect(bridge.close).toHaveBeenCalledOnce();
    });

    it("restores a version someone saved", async () => {
        await open({ activity: [ITEM] });
        expect(screen.queryByRole("button", { name: /^Restore/ })).toBeNull();
        act(() => change({ ...STATE, activity: [{ ...ITEM, item: { ...ITEM.item, version: { id: "v4", message: null } } }] as never }));
        click("Restore the version maya saved in Late Night");
        expect(bridge.open).toHaveBeenCalledExactlyOnceWith({ page: "restore", projectId: "late", versionId: "v4" });
    });

    it("asks to sign in, and shows nothing of anyone", async () => {
        await open({ isSignedIn: false, activity: [ITEM] });
        expect(screen.getByText("Signed out")).toBeTruthy();
        expect(screen.queryByText("Activity")).toBeNull();
        expect(screen.queryByText("Night Drive")).toBeNull();
        click("Sign in");
        expect(bridge.open).toHaveBeenCalledExactlyOnceWith({ page: "home" });
    });
});

it("offers the app's new version", async () => {
    await open({ update: { version: "2.0.0", isReady: true } });
    fireEvent.click(screen.getByRole("button", { name: "Restart to update to 2.0.0" }));
    expect(bridge.installUpdate).toHaveBeenCalledOnce();
    act(() => change({ ...STATE, update: { version: "2.0.0", isReady: false } }));
    expect(screen.getByRole("button", { name: "Download StemHub 2.0.0" })).toBeTruthy();
});
