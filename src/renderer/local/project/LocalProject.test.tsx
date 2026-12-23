import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ToastProvider";
import { ApiError, apiFetch } from "@/lib/api";
import { createQueryClient } from "@/lib/queryClient";
import type { VersionDiffHistoryEntry } from "@/types/project";
import type { LocalProjects, ProjectAction, ProjectCard, ProjectFile, WaitingVersion } from "../../../shared/projects";
import { LocalProject } from "./LocalProject";

vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), apiFetch: vi.fn() }));

const ME = { id: "me", username: "Erwan" };
const MAYA = { id: "maya", username: "Maya" };
const entry = (id: string, more: Partial<VersionDiffHistoryEntry> & { message?: string | null; author?: typeof ME; at?: string } = {}): VersionDiffHistoryEntry => {
    const { message = null, author = ME, at = "2026-12-08T10:00:00Z", ...rest } = more;
    return { version: { id, message, created_at: at, branch_name: "main", author, source_daw: "FL Studio", source_project_filename: "Song.flp" }, compared_to_version_id: null, status: "initial", status_message: null, summary: null, changes: [], ...rest };
};
const compared = (to: string, ...messages: string[]) => ({
    status: "compared" as const,
    compared_to_version_id: to,
    summary: { total_changes: messages.length, inserts_changed: 0, slots_changed: 0, parameter_changes: 0 },
    changes: messages.map((message, index) => ({ type: "x", insert_index: [0, 3, 4, null][index]!, insert_name: index === 1 ? "Vox" : null, slot_index: null, before: null, after: null, message })),
});
const card = (more: Partial<ProjectCard> = {}): ProjectCard => ({ id: "p1", projectId: "p1", name: "Night Drive", file: "/Music/Song.flp", dawName: "FL Studio", state: { kind: "up_to_date" }, version: { number: 2, savedAt: new Date().toISOString() }, missingSamples: [], ...more });
const file = (more: Partial<ProjectFile> = {}): ProjectFile => ({ file: "/Music/Song.flp", name: "Song.flp", folder: "Music", projectId: "p1", branchId: "main", versionId: "v2", isOther: false, dawName: "FL Studio", isThere: true, isStopped: false, ...more });
const waits = (versionId: string, more: Partial<WaitingVersion> = {}): WaitingVersion => ({ versionId, projectId: "p1", branchId: "main", message: null, savedAt: "2026-12-09T10:00:00Z", dawName: "FL Studio", fileName: "Song.flp", ...more });

let shown: LocalProjects;
let change: () => void;
let server: { branches: Record<string, VersionDiffHistoryEntry[]>; problem: Error | null; historyProblem: Error | null; pullRequests: object[] };
const doIt = vi.fn<(action: ProjectAction) => Promise<string | null>>();
const asked = (path: string) => vi.mocked(apiFetch).mock.calls.filter(([url]) => String(url).startsWith(path)).length;

beforeEach(() => {
    vi.clearAllMocks();
    doIt.mockResolvedValue(null);
    shown = { cards: [card()], elsewhere: [], files: [file()], waiting: [], messages: {}, folders: [], isChecked: true, problem: null };
    server = { branches: { main: [entry("v2", { message: "Bass rewrite", ...compared("v1", "Volume lowered", "EQ added in slot 2") }), entry("v1")], ideas: [entry("i1", { author: MAYA, message: "Vocal chops", ...compared("v1") })] }, problem: null, historyProblem: null, pullRequests: [] };
    vi.mocked(apiFetch).mockImplementation(async (url) => {
        const path = String(url);
        if (path === "/auth/me") return ME as never;
        if (server.problem) throw server.problem;
        if (path.endsWith("/pull-requests")) return server.pullRequests as never;
        if (path.endsWith("/stats/activity")) return { total_versions: Object.values(server.branches).flat().length } as never;
        const branch = /^\/branches\/(\w+)\//.exec(path)?.[1];
        if (branch && server.historyProblem) throw server.historyProblem;
        if (branch) return server.branches[branch] as never;
        return { project: { id: "p1", name: "Night Drive" }, branches: Object.keys(server.branches).map((id) => ({ id, name: id, created_at: "2026-12-01T10:00:00Z" })) } as never;
    });
    window.stemhub.projects = { read: async () => shown, refresh: vi.fn(), act: doIt, onChange: (listener) => ((change = listener), vi.fn()) };
});

/** The project, then its branches, then their versions: each asks for the next. */
async function settle() {
    for (let step = 0; step < 5; step++) await act(() => new Promise((resolve) => setTimeout(resolve)));
}

async function open(path = "/local/projects/p1") {
    const router = createMemoryRouter([{ path: "/local/projects/:projectId", element: <LocalProject /> }, { path: "*", element: <p>another page</p> }], { initialEntries: [path] });
    const view = render(
        <QueryClientProvider client={createQueryClient()}>
            <ToastProvider>
                <RouterProvider router={router} />
            </ToastProvider>
        </QueryClientProvider>,
    );
    await settle();
    return { view, where: () => router.state.location.pathname + router.state.location.search };
}
const click = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const button = (name: string | RegExp) => screen.queryByRole("button", { name });
const detail = () => screen.getByRole("region", { name: screen.getAllByRole("heading", { level: 2 }).find(({ id }) => id === "version-detail")!.textContent! });
const picked = () => within(screen.getByRole("group", { name: "Arrangement" })).getAllByRole("button", { pressed: true }).map((clip) => clip.getAttribute("aria-label")!.split(",")[0]);

describe("a project's page", () => {
    it("shows its branches, and the last version of the one this computer has", async () => {
        await open();
        expect(await screen.findByText("2 branches · 3 versions · one per save")).toBeTruthy();
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Night Drive");
        expect(picked()).toEqual(["V2 on main"]);
        expect(within(detail()).getByText("V2 · main")).toBeTruthy();
        expect(within(detail()).getByText("Mixer · 2 changes since V1")).toBeTruthy();
        expect(within(detail()).getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual(["MasterVolume lowered", "VoxEQ added in slot 2"]);
        expect(button("Open in FL Studio")).toBeTruthy();
        // Quiet: nothing to do about it.
        expect(screen.queryByRole("region", { name: "State" })).toBeNull();
    });

    it("goes to another version, from the lanes or from the list, and to another branch", async () => {
        const { where } = await open();
        await click(/^V1 on main/);
        expect(where()).toBe("/local/projects/p1?version=v1");
        expect(within(detail()).getByText(/nothing to compare it with/)).toBeTruthy();
        await click(/V2.*Bass rewrite/);
        expect(picked()).toEqual(["V2 on main"]);
        await click("Branch: main");
        await click("ideas");
        expect(where()).toBe("/local/projects/p1?branch=ideas");
        expect(within(detail()).getByText("V1 · ideas")).toBeTruthy();
        expect(within(detail()).getByText(/Same mixer as V1 · main/)).toBeTruthy();
        expect(button("Branch: ideas")!.getAttribute("aria-expanded")).toBe("false");
    });

    it("opens a version in its own folder when no file here holds it", async () => {
        await open("/local/projects/p1?version=v1");
        expect(within(detail()).getByText(/Opening V1 puts it in a new folder/)).toBeTruthy();
        await click("Open V1 in FL Studio");
        expect(doIt).toHaveBeenLastCalledWith({ type: "open_version", projectId: "p1", versionId: "v1" });
        await click(/V2.*Bass rewrite/);
        expect(within(detail()).queryByText(/new folder/)).toBeNull();
        doIt.mockResolvedValueOnce("FL Studio didn't open the project.");
        await click("Open in FL Studio");
        expect(doIt).toHaveBeenLastCalledWith({ type: "open_version", projectId: "p1", versionId: "v2" });
        expect(screen.getByText("FL Studio didn't open the project.")).toBeTruthy();
    });

    it("doesn't take what is left of a discarded version for the one before", async () => {
        shown = { ...shown, files: [file({ isOther: true })] };
        await open();
        expect(screen.getByText("Changed since V2 · main")).toBeTruthy();
        expect(button("Open V2 in FL Studio")).toBeTruthy();
    });

    it("lists its files here, with what each one holds", async () => {
        shown = { ...shown, files: [file(), file({ file: "/Music/Old/Song.flp", folder: "Old", versionId: "v1", isThere: false }), file({ file: "/b.flp", name: "New.flp", versionId: null }), file({ file: "/c.flp", projectId: "p2" })] };
        await open();
        const here = within(screen.getByRole("region", { name: "On this computer" }));
        expect(here.getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual(["Song.flpMusicV2 · mainOpen", "Song.flpOldMissingLocate", "New.flpMusicNo version yetOpen"]);
        await click("Locate");
        expect(doIt).toHaveBeenLastCalledWith({ type: "locate", file: "/Music/Old/Song.flp" });
        await click("Stop versioning");
        expect(doIt).toHaveBeenLastCalledWith({ type: "stop", projectId: "p1" });
    });

    it("says what is going on, without what the page offers elsewhere", async () => {
        shown = { ...shown, cards: [card({ state: { kind: "newer", author: "Maya", isMine: false }, missingSamples: ["kick.wav"] })] };
        await open();
        const state = () => within(screen.getByRole("region", { name: "State" }));
        expect(state().getByText("New version from Maya")).toBeTruthy();
        expect(state().getByText("kick.wav")).toBeTruthy();
        expect(state().getAllByRole("button").map(({ textContent }) => textContent)).toEqual(["Restore to this computer"]);
        shown = { ...shown, cards: [card({ state: { kind: "stopped" } })], files: [file({ isStopped: true })] };
        await act(async () => change());
        expect(state().getByRole("button").textContent).toBe("Start again");
        expect(button("Stop versioning")).toBeNull();
    });

    it("shows a project that isn't on this computer, and how far it is brought", async () => {
        const elsewhere = { projectId: "p1", name: "Night Drive", restoring: null };
        shown = { ...shown, cards: [], files: [], elsewhere: [elsewhere] };
        await open();
        expect(screen.getByText(/Not here yet/)).toBeTruthy();
        expect(button("Open V2 in FL Studio")).toBeTruthy();
        shown = { ...shown, elsewhere: [{ ...elsewhere, restoring: { done: 1, total: 4 } }] };
        await act(async () => change());
        expect(screen.getByText("Restoring 1 of 4")).toBeTruthy();
        expect(button("Open V2 in FL Studio")).toBeNull();
        await click("Cancel");
        expect(doIt).toHaveBeenLastCalledWith({ type: "cancel_restore", projectId: "p1" });
    });
});

describe("a version's message", () => {
    // As the app core does.
    beforeEach(() => {
        doIt.mockImplementation(async (action) => {
            if (action.type === "set_message") shown = { ...shown, messages: { ...shown.messages, [action.versionId]: action.message } };
            change();
            return null;
        });
    });

    it("shows when another window changed it, whatever StemHub said before", async () => {
        await open();
        shown = { ...shown, messages: { v2: "From the corner box" } };
        await act(async () => change());
        expect(within(detail()).getByRole("heading", { level: 2 }).textContent).toBe("From the corner box");
    });

    const type = (value: string) => act(async () => void fireEvent.change(screen.getByRole("textbox"), { target: { value } }));

    it("is added to a version without one", async () => {
        await open("/local/projects/p1?version=v1");
        expect(button("Add message")!.hasAttribute("disabled")).toBe(true);
        await type("  808 slide ");
        await click("Add message");
        expect(doIt).toHaveBeenLastCalledWith({ type: "set_message", versionId: "v1", message: "808 slide" });
        expect(within(detail()).getByRole("heading", { level: 2 }).textContent).toBe("808 slide");
        expect(screen.queryByRole("textbox")).toBeNull();
        expect(button(/V1.*808 slide/)).toBeTruthy();
    });

    it("is changed or removed, and stays as typed when it can't be", async () => {
        await open();
        await click("Edit");
        await click("Save");
        expect(doIt).not.toHaveBeenCalled();
        await click("Edit");
        doIt.mockResolvedValueOnce("Can't reach the StemHub server.");
        await type("Bass");
        await click("Save");
        expect(screen.getByRole("alert").textContent).toBe("Can't reach the StemHub server.");
        expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("Bass");
        fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
        await click("Edit");
        await type("");
        await click("Save");
        expect(doIt).toHaveBeenLastCalledWith({ type: "set_message", versionId: "v2", message: null });
        expect(within(detail()).getByRole("heading", { level: 2 }).textContent).toBe("No message");
    });

    it("isn't lost while it is typed, when its version is sent or another one is saved", async () => {
        shown = { ...shown, waiting: [waits("v3")], files: [file({ versionId: "v3" })] };
        await open();
        act(() => screen.getByRole("textbox").focus());
        await type("808 sl");
        server.branches.main = [entry("v3", compared("v2")), ...server.branches.main!];
        shown = { ...shown, waiting: [waits("v4")], files: [file({ versionId: "v4" })] };
        await act(async () => change());
        await settle();
        const field = screen.getByRole("textbox", { name: "Message of V3" }) as HTMLInputElement;
        expect(field.value).toBe("808 sl");
        expect(document.activeElement).toBe(field);
        expect(button(/^V4 on main/)).toBeTruthy();
    });

    it("gives the keyboard back to Edit", async () => {
        await open();
        await click("Edit");
        fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
        await settle();
        expect(document.activeElement).toBe(button("Edit"));
        await click(/^V1 on main/);
        act(() => screen.getByRole("textbox").focus());
        await type("Intro");
        await click("Add message");
        await settle();
        expect(document.activeElement).toBe(button("Edit"));
    });

    it("isn't changed for someone else", async () => {
        await open("/local/projects/p1?version=i1");
        expect(within(detail()).getByText(/^Maya/)).toBeTruthy();
        expect(button("Edit")).toBeNull();
        expect(screen.queryByRole("textbox")).toBeNull();
    });
});

describe("the history", () => {
    it("has the versions not sent yet, and keeps them until StemHub's answer has them", async () => {
        shown = { ...shown, waiting: [waits("v3")], files: [file({ versionId: "v3" })] };
        await open();
        expect(picked()).toEqual(["V3 on main"]);
        expect(within(detail()).getByText(/Not on StemHub yet/)).toBeTruthy();
        // Sent: StemHub is asked again, once.
        const before = asked("/branches/main/");
        let answer: () => void = () => undefined;
        const usual = vi.mocked(apiFetch).getMockImplementation()!;
        vi.mocked(apiFetch).mockImplementation(async (url, ...more) => {
            if (String(url).startsWith("/branches/main/")) await new Promise<void>((resolve) => (answer = resolve));
            return usual(url, ...more);
        });
        server.branches.main = [entry("v3", { message: "sent", ...compared("v2", "New insert") }), ...server.branches.main!];
        shown = { ...shown, waiting: [] };
        await act(async () => change());
        await waitFor(() => expect(asked("/branches/main/")).toBe(before + 1));
        expect(picked()).toEqual(["V3 on main"]);
        await act(async () => answer());
        await waitFor(() => expect(within(detail()).getByText("Mixer · 1 change since V2")).toBeTruthy());
        expect(asked("/branches/main/")).toBe(before + 1);
    });

    it("doesn't offer to open a version only a lost file has", async () => {
        shown = { ...shown, waiting: [waits("v3")], files: [file({ versionId: "v3", isThere: false })] };
        await open();
        expect(picked()).toEqual(["V3 on main"]);
        expect(button(/^Open V3/)).toBeNull();
    });

    it("compares the versions again only when there are new ones", async () => {
        await open();
        const [histories, projects] = [asked("/branches/"), asked("/projects/p1/summary")];
        await act(async () => void fireEvent.focus(window));
        await waitFor(() => expect(asked("/projects/p1/summary")).toBeGreaterThan(projects));
        await act(async () => undefined);
        expect(asked("/branches/")).toBe(histories);
        server.branches.ideas = [entry("i2", { author: MAYA }), ...server.branches.ideas!];
        await act(async () => void fireEvent.focus(window));
        expect(await screen.findByText("2 branches · 4 versions · one per save")).toBeTruthy();
    });

    it("asks again for the versions it couldn't get, and keeps the one sent meanwhile", async () => {
        shown = { ...shown, waiting: [waits("v3")], files: [file({ versionId: "v3" })] };
        await open();
        server.historyProblem = new ApiError(403, "Not now.");
        server.branches.main = [entry("v3", { message: "sent", ...compared("v2") }), ...server.branches.main!];
        shown = { ...shown, waiting: [] };
        await act(async () => change());
        await settle();
        expect(picked()).toEqual(["V3 on main"]);
        expect(screen.getByText(/^Not now\./)).toBeTruthy();
        server.historyProblem = null;
        await act(async () => void fireEvent.focus(window));
        await settle();
        expect(within(detail()).getByRole("heading", { level: 2 }).textContent).toBe("sent");
        expect(screen.queryByText(/^Not now\./)).toBeNull();
    });

    it("forgets a version once it is discarded", async () => {
        shown = { ...shown, waiting: [waits("v3")], files: [file({ versionId: "v3" })] };
        await open();
        shown = { ...shown, waiting: [], files: [file({ isOther: true })] };
        await act(async () => change());
        await settle();
        expect(picked()).toEqual(["V2 on main"]);
    });

    it("says why it isn't there, and tries again", async () => {
        server.problem = new ApiError(403, "You can't see this project.");
        await open();
        expect(screen.getByText("Couldn't load the history")).toBeTruthy();
        expect(screen.getByText("You can't see this project.")).toBeTruthy();
        // What this computer knows is still there.
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Night Drive");
        expect(screen.getByText("Music")).toBeTruthy();
        server.problem = null;
        await click("Try again");
        expect(await screen.findByText(/2 branches/)).toBeTruthy();
    });

    it("tells of one branch that couldn't be loaded", async () => {
        server.historyProblem = new ApiError(403, "no");
        await open();
        expect(screen.getAllByText("Couldn't load")).toHaveLength(2);
        expect(screen.getByText("2 branches · one per save")).toBeTruthy();
        server.historyProblem = null;
        await click("Load main again");
        await settle();
        expect(picked()).toEqual(["V2 on main"]);
    });

    it("stays as last known offline", async () => {
        await open();
        shown = { ...shown, problem: "Can't reach the StemHub server." };
        await act(async () => change());
        expect(screen.getByText("Not up to date")).toBeTruthy();
        expect(picked()).toEqual(["V2 on main"]);
    });

    it("has nothing yet, or nothing on one branch", async () => {
        server.branches = { main: [] };
        const { view } = await open();
        // Only the history says so: which version the file holds isn't known.
        expect(screen.getAllByText("No version yet")).toHaveLength(1);
        expect(button(/^Open V/)).toBeNull();
        view.unmount();
        server.branches = { main: [entry("v1")], ideas: [] };
        await open("/local/projects/p1?branch=ideas");
        expect(screen.getByText("No version on ideas yet.")).toBeTruthy();
    });

    it("shows the weeks too, and which branch is proposed", async () => {
        server.pullRequests = [{ status: "OPEN", source_branch_id: "ideas" }, { status: "MERGED", source_branch_id: "main" }];
        await open();
        expect(screen.getAllByText("Proposed")).toHaveLength(1);
        await act(async () => void fireEvent.click(screen.getByRole("radio", { name: "Weeks" })));
        expect(screen.getByText("THIS WEEK")).toBeTruthy();
    });
});

describe("the projects beside", () => {
    it("lead to one another", async () => {
        const other = card({ id: "p2", projectId: "p2", name: "Old Beat", state: { kind: "missing", drive: null, folder: "~" } });
        shown = { ...shown, cards: [card({ id: "/x.flp", projectId: null, name: "Asked" }), card(), other, card({ id: "/copy.flp", name: "Copy" }), card({ id: "p3", projectId: "p3", name: "Quiet" })] };
        const { where } = await open("/local/projects/p1?version=v1");
        const links = within(screen.getByRole("navigation", { name: "Projects" })).getAllByRole("link");
        expect(links.map(({ textContent }) => textContent)).toEqual(["StemHub®", "Night Drivev2 · just now", "Old BeatProject file missing", "QuietUp to date", "All projects", "Settings"]);
        expect(links.filter((link) => link.getAttribute("aria-current") === "page").map(({ textContent }) => textContent)).toEqual(["Night Drivev2 · just now"]);
        await act(async () => void fireEvent.click(links[2]!));
        expect(where()).toBe("/local/projects/p2");
        await act(async () => void fireEvent.click(screen.getByText("All projects")));
        expect(where()).toBe("/local");
    });

    it("wait for the app core", async () => {
        window.stemhub.projects.read = async () => null;
        await open();
        expect(screen.getByRole("status").textContent).toBe("Loading the project");
    });
});
