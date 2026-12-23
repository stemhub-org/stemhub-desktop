import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ToastProvider";
import { apiFetch } from "@/lib/api";
import { MAX_FOUND, type FoundFile, type LocalProjects, type ProjectAction, type WatchedFolder } from "../../shared/projects";
import type { AppSettings, SettingsChange } from "../../shared/settings";
import { SETUP_PATHS } from "../modes";
import { Setup } from "./Setup";
import { SetupGate } from "./SetupGate";

vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), apiFetch: vi.fn() }));

const USUAL: WatchedFolder = { path: "/Docs/Projects", label: "~/Docs/Projects", dawName: "Some DAW", isOn: true, projectCount: 0 };
const BEATS: WatchedFolder = { path: "/Beats", label: "/Beats", dawName: null, isOn: true, projectCount: 0 };
const EMPTY: LocalProjects = { cards: [], elsewhere: [], files: [], waiting: [], messages: {}, folders: [USUAL], isChecked: true, problem: null };
const fileOf = (name: string, more: Partial<FoundFile> = {}): FoundFile => ({ file: `${USUAL.path}/${name}`, name, watchedIn: USUAL.path, kind: "new", projectName: null, ...more });

let settings: AppSettings;
let projects: LocalProjects | null;
let changeProjects: () => void;
const doIt = vi.fn<(action: ProjectAction) => Promise<string | null>>();
const found = vi.fn<() => Promise<readonly FoundFile[] | null>>();
const changed = vi.fn<(change: SettingsChange) => void>();

async function open(path: string = SETUP_PATHS.projects) {
    const tellers = new Set<(settings: AppSettings) => void>();
    window.stemhub.settings = { showLog: vi.fn(),
        read: async () => settings,
        onChange: (listener) => (tellers.add(listener), () => void tellers.delete(listener)),
        change: (change) => {
            changed(change);
            settings = { ...settings, ...change };
            for (const tell of [...tellers]) tell(settings);
        },
    };
    window.stemhub.projects = { ...window.stemhub.projects, read: async () => projects, act: doIt, found, onChange: (listener) => ((changeProjects = listener), vi.fn()) };
    const router = createMemoryRouter([
        { path: "/local", element: <SetupGate><Outlet /></SetupGate>, children: [{ index: true, element: <p>home</p> }, { path: "settings", element: <p>settings</p> }, { path: "/local/setup/:step?", element: <Setup /> }] },
        { path: "/login", element: <p>sign in</p> },
    ], { initialEntries: [path] });
    render(<QueryClientProvider client={new QueryClient()}><ToastProvider><RouterProvider router={router} /></ToastProvider></QueryClientProvider>);
    await act(async () => undefined);
    return { where: () => router.state.location.pathname };
}
const click = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const tick = (name: string) => act(async () => void fireEvent.click(screen.getByRole("checkbox", { name })));
const ticked = () => screen.getAllByRole<HTMLInputElement>("checkbox", { name: /^Upload/ }).filter(({ checked }) => checked).map((box) => box.getAttribute("aria-label"));
const folders = () => within(screen.getByRole("list", { name: "Folders" })).getAllByRole("listitem").map(({ textContent }) => textContent);

beforeEach(() => {
    vi.clearAllMocks();
    settings = { afterSave: "box", opensAtLogin: false, isSetUp: false, appVersion: "1.0.0" };
    projects = EMPTY;
    doIt.mockResolvedValue(null);
    found.mockResolvedValue([]);
    vi.mocked(apiFetch).mockResolvedValue(null);
});

describe("the first launch", () => {
    it("comes before the app's own pages, once", async () => {
        expect((await open("/local/settings")).where()).toBe(SETUP_PATHS.projects);
        settings = { ...settings, isSetUp: true };
        expect((await open(SETUP_PATHS.afterSave)).where()).toBe("/local");
        expect((await open("/local/settings")).where()).toBe("/local/settings");
    });

    it("starts with the folders and files the user chose, and leads home", async () => {
        found.mockResolvedValue([fileOf("Idea.flp"), fileOf("Night Drive.flp", { kind: "known", projectName: "Night Drive" }), fileOf("Tape_2.flp", { kind: "alike", projectName: "Tape" }), fileOf("Old.flp")]);
        const { where } = await open();
        expect(folders()).toEqual(["~/Docs/ProjectsSome DAW default · 4 project files"]);
        expect(screen.getByText("4 project files found")).toBeTruthy();
        expect(screen.getByText("Already on StemHub")).toBeTruthy();
        expect(screen.getByText('Looks like your project "Tape"')).toBeTruthy();
        expect(ticked()).toEqual(["Upload Idea.flp to StemHub", "Upload Tape_2.flp to StemHub", "Upload Old.flp to StemHub"]);
        await tick("Upload Old.flp to StemHub");
        await click("Continue");
        expect(where()).toBe(SETUP_PATHS.afterSave);
        // What was ticked is still there.
        await click("Back");
        expect(ticked()).toHaveLength(2);
        await click("Continue");
        await act(async () => void fireEvent.click(screen.getByRole("radio", { name: /Ask for a message/ })));
        await click("Start using StemHub");
        expect(doIt).toHaveBeenCalledExactlyOnceWith({ type: "send_files", files: ["/Docs/Projects/Idea.flp", "/Docs/Projects/Tape_2.flp"] });
        expect(changed.mock.calls).toEqual([[{ afterSave: "ask" }], [{ isSetUp: true }]]);
        expect(where()).toBe("/local");
    });

    it("ticks the last ten at first, and all or none at once", async () => {
        found.mockResolvedValue(Array.from({ length: 12 }, (_, index) => fileOf(`${index}.flp`)));
        await open();
        expect(ticked()).toHaveLength(10);
        await click("Tick all");
        expect(ticked()).toHaveLength(12);
        await click("Untick all");
        expect(ticked()).toEqual([]);
        await click("Continue");
        await click("Start using StemHub");
        expect(doIt).not.toHaveBeenCalled();
        expect(settings.isSetUp).toBe(true);
    });

    it("says when there are more files than it shows", async () => {
        found.mockResolvedValue(Array.from({ length: MAX_FOUND }, (_, index) => fileOf(`${index}.flp`, { kind: "known" })));
        await open();
        expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(`The last ${MAX_FOUND} project files saved`);
    });

    it("stays when the files can't be sent, saying why", async () => {
        found.mockResolvedValue([fileOf("Idea.flp")]);
        const { where } = await open(SETUP_PATHS.afterSave);
        doIt.mockResolvedValueOnce("You are signed out.");
        await click("Start using StemHub");
        expect(screen.getByRole("alert").textContent).toBe("You are signed out.");
        expect(where()).toBe(SETUP_PATHS.afterSave);
        expect(changed).not.toHaveBeenCalled();
        await click("Start using StemHub");
        expect(where()).toBe("/local");
    });

    it("looks again once it is known who signed in", async () => {
        projects = { ...EMPTY, isChecked: false };
        found.mockResolvedValueOnce(null);
        await open();
        expect(screen.getByRole("status").textContent).toBe("Looking for your project files");
        found.mockResolvedValue([fileOf("Idea.flp")]);
        projects = EMPTY;
        await act(async () => changeProjects());
        expect(screen.getByText("1 project file found")).toBeTruthy();
    });

    it("doesn't start before the files are known", async () => {
        projects = null;
        await open(SETUP_PATHS.afterSave);
        expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start using StemHub" }).disabled).toBe(true);
        found.mockRejectedValueOnce(new Error("no answer"));
        projects = EMPTY;
        await act(async () => changeProjects());
        expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start using StemHub" }).disabled).toBe(false);
    });
});

describe("the folders to start with", () => {
    it("can be left out, added and removed, and the files are looked for again", async () => {
        projects = { ...EMPTY, folders: [USUAL, BEATS] };
        await open();
        expect(found).toHaveBeenCalledOnce();
        await tick("~/Docs/Projects");
        expect(doIt).toHaveBeenLastCalledWith({ type: "remove_folder", path: USUAL.path });
        projects = { ...EMPTY, folders: [{ ...USUAL, isOn: false }, BEATS] };
        await act(async () => changeProjects());
        expect(found).toHaveBeenCalledTimes(2);
        expect(folders()).toEqual(["~/Docs/ProjectsSome DAW default", "/Beats0 project files"]);
        await tick("~/Docs/Projects");
        expect(doIt).toHaveBeenLastCalledWith({ type: "follow_folder", path: USUAL.path });
        await click("Stop following /Beats");
        expect(doIt).toHaveBeenLastCalledWith({ type: "remove_folder", path: BEATS.path });
        await click("Add another folder");
        expect(doIt).toHaveBeenLastCalledWith({ type: "add_folder" });
        await act(async () => changeProjects());
        expect(found).toHaveBeenCalledTimes(2);
    });

    it("are asked for when none was found", async () => {
        projects = { ...EMPTY, folders: [], problem: "Can't reach the StemHub server." };
        await open();
        expect(screen.getByText(/didn't find where your DAW saves/)).toBeTruthy();
        expect(screen.getByText(/Each time your DAW saves/)).toBeTruthy();
        expect(screen.getByRole("button", { name: "Add a folder" })).toBeTruthy();
        expect(screen.getByRole("status").textContent).toBe("Can't reach the StemHub server.");
    });

    it("can be another user's", async () => {
        const { where } = await open();
        await click("Use another account");
        expect(vi.mocked(apiFetch)).toHaveBeenCalledWith("/auth/logout", expect.anything());
        expect(where()).toBe("/login");
        expect(settings.isSetUp).toBe(false);
    });
});

describe("what shows after each save", () => {
    it.each([["MacIntel", "⌘S"], ["Win32", "Ctrl+S"]])("is told with the keys of %s", async (platform, keys) => {
        vi.stubGlobal("navigator", { ...navigator, platform });
        await open(SETUP_PATHS.afterSave);
        expect(screen.getByText(`Press ${keys} in Some DAW: StemHub saves a version`)).toBeTruthy();
    });

    it("is drawn as chosen", async () => {
        await open(SETUP_PATHS.afterSave);
        const preview = () => screen.getByTestId("preview").textContent;
        expect(preview()).toContain("Some DAW keeps the keyboard");
        expect(screen.getByText("Recommended")).toBeTruthy();
        await act(async () => void fireEvent.click(screen.getByRole("radio", { name: /Ask for a message/ })));
        expect(preview()).toContain("Type right away");
        await act(async () => void fireEvent.click(screen.getByRole("radio", { name: /^Nothing/ })));
        expect(preview()).toBe("Nothing shows");
    });

    it("comes with opening when the computer starts, where it can", async () => {
        await open(SETUP_PATHS.afterSave);
        await tick("Open StemHub when the computer starts Saves only become versions while StemHub runs.".replace("starts Saves", "startsSaves"));
        expect(changed).toHaveBeenCalledExactlyOnceWith({ opensAtLogin: true });
    });

    it("leaves that out where it can't", async () => {
        settings = { ...settings, opensAtLogin: null };
        await open(SETUP_PATHS.afterSave);
        expect(screen.queryByRole("checkbox")).toBeNull();
    });
});
