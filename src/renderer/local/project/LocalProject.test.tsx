import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ToastProvider";
import { ApiError, apiFetch } from "@/lib/api";
import { createQueryClient } from "@/lib/queryClient";
import type { VersionDiffHistoryEntry } from "@/types/project";
import type { LocalProjects, ProjectAction, ProjectCard, ProjectFile, ProjectsBridge, RestorePlan, WaitingVersion } from "../../../shared/projects";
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
const file = (more: Partial<ProjectFile> = {}): ProjectFile => ({ file: "/Music/Song.flp", name: "Song.flp", folder: "Music", projectId: "p1", branchId: "main", versionId: "v2", isOther: false, dawName: "FL Studio", isThere: true, isStopped: false, isListenOnly: false, missingSamples: [], ...more });
const waits = (versionId: string, more: Partial<WaitingVersion> = {}): WaitingVersion => ({ versionId, projectId: "p1", branchId: "main", message: null, savedAt: "2026-12-09T10:00:00Z", dawName: "FL Studio", fileName: "Song.flp", ...more });

let shown: LocalProjects;
let change: () => void;
let server: { branches: Record<string, VersionDiffHistoryEntry[]>; problem: Error | null; historyProblem: Error | null; pullRequests: object[] };
/** The versions branches start from. */
let starts: Record<string, string>;
/** What main's versions were made from. */
let merged: Record<string, string>;
let role: string | null;
const doIt = vi.fn<(action: ProjectAction) => Promise<string | null>>();
const plan = vi.fn<ProjectsBridge["planRestore"]>();
const PLAN: RestorePlan = { folder: "~/Projects/Song (V1)", dawName: "FL Studio", openingHint: "Close its welcome window.", newer: null };
const asked = (path: string) => vi.mocked(apiFetch).mock.calls.filter(([url]) => String(url).startsWith(path)).length;

beforeEach(() => {
    vi.clearAllMocks();
    doIt.mockResolvedValue(null);
    plan.mockResolvedValue(PLAN);
    starts = {};
    merged = {};
    role = null;
    shown = { cards: [card()], elsewhere: [], files: [file()], waiting: [], messages: {}, folders: [], isChecked: true, problem: null };
    server = { branches: { main: [entry("v2", { message: "Bass rewrite", ...compared("v1", "Volume lowered", "EQ added in slot 2") }), entry("v1")], ideas: [entry("i1", { author: MAYA, message: "Vocal chops", ...compared("v1") })] }, problem: null, historyProblem: null, pullRequests: [] };
    vi.mocked(apiFetch).mockImplementation(async (url) => {
        const path = String(url);
        if (path === "/auth/me") return ME as never;
        if (server.problem) throw server.problem;
        if (path.endsWith("/pull-requests")) return server.pullRequests as never;
        if (path.endsWith("/collaborators/")) return (role ? [{ user_id: ME.id, role }] : []) as never;
        if (path.includes("/versions/?limit=")) return server.branches.main!.map(({ version: { id } }) => ({ id, merged_version_id: merged[id] ?? null })) as never;
        if (path.endsWith("/stats/activity")) return { total_versions: Object.values(server.branches).flat().length } as never;
        const branch = /^\/branches\/([\w-]+)\//.exec(path)?.[1];
        if (branch && server.historyProblem) throw server.historyProblem;
        if (branch) return server.branches[branch] as never;
        return { project: { id: "p1", name: "Night Drive", owner: { id: role ? "someone" : ME.id } }, branches: Object.keys(server.branches).map((id) => ({ id, name: id, created_at: "2026-12-01T10:00:00Z", start_version_id: starts[id] ?? null })) } as never;
    });
    window.stemhub.projects = { planRestore: plan, found: vi.fn(), read: async () => shown, refresh: vi.fn(), act: doIt, onChange: (listener) => ((change = listener), vi.fn()) };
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
    return { view, router, where: () => router.state.location.pathname + router.state.location.search };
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
        expect(picked()).toEqual(["V2 on Original Mix"]);
        expect(within(detail()).getByText("V2 · main")).toBeTruthy();
        expect(within(detail()).getByText("Mixer · 2 changes since V1")).toBeTruthy();
        expect(within(detail()).getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual(["MasterVolume lowered", "VoxEQ added in slot 2"]);
        expect(button("Open in FL Studio")).toBeTruthy();
        // Quiet: nothing to do about it.
        expect(screen.queryByRole("region", { name: "State" })).toBeNull();
    });

    it("goes to another version, from the lanes or from the list, and to another branch", async () => {
        const { where } = await open();
        await click(/^V1 on Original Mix/);
        expect(where()).toBe("/local/projects/p1?version=v1");
        expect(within(detail()).getByText(/nothing to compare it with/)).toBeTruthy();
        await click(/V2.*Bass rewrite/);
        expect(picked()).toEqual(["V2 on Original Mix"]);
        await click("Branch: main");
        await click("ideas");
        expect(where()).toBe("/local/projects/p1?branch=ideas");
        expect(within(detail()).getByText("V1 · ideas")).toBeTruthy();
        expect(within(detail()).getByText(/Same mixer as V1 · main/)).toBeTruthy();
        expect(button("Branch: ideas")!.getAttribute("aria-expanded")).toBe("false");
    });

    it("opens the file that holds the version shown, rather one still versioned", async () => {
        const holding = (path: string, more: Partial<ProjectFile>) => file({ file: path, ...more });
        shown = { ...shown, files: [holding("/listened.flp", { isListenOnly: true }), holding("/stopped.flp", { isStopped: true }), file()] };
        await open();
        doIt.mockResolvedValueOnce("FL Studio didn't open the project.");
        await click("Open in FL Studio");
        expect(doIt).toHaveBeenLastCalledWith({ type: "open", file: "/Music/Song.flp" });
        expect(screen.getByText("FL Studio didn't open the project.")).toBeTruthy();
        await click(/^V1 on Original Mix/);
        expect(button("Open in FL Studio")).toBeNull();
        expect(button("Restore this version")).toBeTruthy();
    });

    it.each([["what is left of a discarded version", { isOther: true }, "Changed since V2 · main"], ["a copy to listen to", { isListenOnly: true }, "V2 · main · just to listen"]])("doesn't take %s for the version itself", async (_what, more, line) => {
        shown = { ...shown, files: [file(more)] };
        await open();
        expect(screen.getByText(line)).toBeTruthy();
        expect(button("Open in FL Studio")).toBeNull();
        expect(button("Restore this version")).toBeTruthy();
        expect(button("Stop versioning") === null).toBe("isListenOnly" in more);
    });

    it("lists its files here, with what each one holds", async () => {
        shown = { ...shown, files: [file(), file({ file: "/Music/Old/Song.flp", folder: "Old", versionId: "v1", isThere: false }), file({ file: "/b.flp", name: "New.flp", versionId: null, missingSamples: ["kick.wav"] }), file({ file: "/c.flp", projectId: "p2" })] };
        await open();
        const here = within(screen.getByRole("region", { name: "On this computer" }));
        expect(here.getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual(["Song.flpMusicV2 · mainOpen", "Song.flpOldMissingLocate", "New.flpMusicNo version yetSamples may be missingOpen"]);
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
        expect(button("Restore this version")).toBeTruthy();
        shown = { ...shown, elsewhere: [{ ...elsewhere, restoring: { done: 1, total: 4 } }] };
        await act(async () => change());
        expect(screen.getByText("Restoring 1 of 4")).toBeTruthy();
        expect(button("Restore this version")).toBeNull();
        await click("Cancel");
        expect(doIt).toHaveBeenLastCalledWith({ type: "cancel_restore", projectId: "p1" });
    });
});

describe("restoring a version", () => {
    const dialog = () => screen.getByRole("dialog");
    const picks = () => within(dialog()).getAllByRole("radio").map((radio) => [radio.closest("label")!.querySelector(".font-bold")!.textContent, (radio as HTMLInputElement).checked]);
    const pick = (name: RegExp) => act(async () => void fireEvent.click(within(dialog()).getByRole("radio", { name })));
    const type = (value: string) => act(async () => void fireEvent.change(within(dialog()).getByRole("textbox"), { target: { value } }));
    const requested = { projectId: "p1", versionId: "v1", number: 1 };

    it("goes on from an older one on a new branch", async () => {
        server.branches["main-alt"] = [];
        const { where } = await open("/local/projects/p1?version=v1");
        await click("Restore this version");
        expect(where()).toBe("/local/projects/p1?version=v1&restore=version");
        expect(within(dialog()).getByRole("heading", { name: "Restore V1" })).toBeTruthy();
        expect(plan).toHaveBeenCalledExactlyOnceWith(requested);
        expect(within(dialog()).getByText("~/Projects/Song (V1)")).toBeTruthy();
        expect(within(dialog()).getByText("Close its welcome window.")).toBeTruthy();
        expect(picks()).toEqual([["Keep working from it on a new branch", true], ["Just listen or take a part from it", false]]);
        expect((within(dialog()).getByRole("textbox") as HTMLInputElement).value).toBe("main-alt-2");
        for (const [name, isTaken] of [["Ideas", true], ["  ", false]] as const) {
            await type(name);
            expect(within(dialog()).queryByText(/already has a branch/) !== null).toBe(isTaken);
            expect(button("Restore")!.hasAttribute("disabled")).toBe(true);
        }
        await type(" drop ideas ");
        await act(async () => void fireEvent.keyDown(within(dialog()).getByRole("textbox"), { key: "Enter" }));
        expect(doIt).toHaveBeenLastCalledWith({ type: "restore_version", ...requested, then: { kind: "new_branch", name: "drop ideas" }, isOpened: true });
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(where()).toBe("/local/projects/p1?version=v1");
    });

    it("goes on with the branch from its last one, as the menu asks", async () => {
        await open("/local/projects/p1?version=i1&restore=version");
        expect(picks()[0]).toEqual(["Keep working on ideas", true]);
        await act(async () => void fireEvent.click(within(dialog()).getByRole("checkbox", { name: "Open in FL Studio when ready" })));
        expect(within(dialog()).queryByText("Close its welcome window.")).toBeNull();
        await click("Restore");
        expect(doIt).toHaveBeenLastCalledWith({ type: "restore_version", projectId: "p1", versionId: "i1", number: 1, then: { kind: "continue", branchId: "ideas" }, isOpened: false });
    });

    it("can be just to listen to it, in another folder", async () => {
        await open("/local/projects/p1?version=v1");
        const opener = button("Restore this version")!;
        opener.focus();
        await click("Restore this version");
        await click("Cancel");
        expect(document.activeElement).toBe(opener);
        await click("Restore this version");
        await pick(/Just listen/);
        expect(within(dialog()).queryByRole("textbox")).toBeNull();
        plan.mockResolvedValue({ ...PLAN, folder: "~/Elsewhere/Song (V1)", dawName: null });
        await click("Change");
        expect(doIt).toHaveBeenLastCalledWith({ type: "choose_restore_folder", projectId: "p1" });
        expect(within(dialog()).getByText("~/Elsewhere/Song (V1)")).toBeTruthy();
        expect(within(dialog()).queryByRole("checkbox")).toBeNull();
        await click("Restore");
        expect(doIt).toHaveBeenLastCalledWith({ type: "restore_version", ...requested, then: { kind: "listen" }, isOpened: false });
    });

    it("warns when it comes from a later release of the DAW", async () => {
        plan.mockResolvedValue({ ...PLAN, newer: { saved: "FL Studio 2026", here: "FL Studio 2024" } });
        await open("/local/projects/p1?version=v1&restore=version");
        expect(within(dialog()).getByRole("alert").textContent).toMatch(/Saved with FL Studio 2026.*has FL Studio 2024/);
        expect(button("Restore")!.hasAttribute("disabled")).toBe(false);
    });

    it("says why it can't be, and tries again", async () => {
        plan.mockResolvedValueOnce({ problem: "Can't reach the StemHub server." }).mockRejectedValueOnce(new Error("gone"));
        const { where } = await open("/local/projects/p1?version=v1&restore=version");
        expect(within(dialog()).getByRole("alert").textContent).toMatch(/^Can't reach/);
        expect(button("Restore")!.hasAttribute("disabled")).toBe(true);
        await click("Try again");
        expect(within(dialog()).getByRole("alert").textContent).toMatch(/^Something went wrong/);
        await click("Try again");
        expect(button("Restore")!.hasAttribute("disabled")).toBe(false);
        await click("Cancel");
        expect(where()).toBe("/local/projects/p1?version=v1");
        expect(doIt).not.toHaveBeenCalled();
    });

    it("goes on a new branch once someone saved on the branch meanwhile", async () => {
        await open("/local/projects/p1?version=v2&restore=version");
        expect(picks()[0]).toEqual(["Keep working on main", true]);
        server.branches.main = [entry("v3", { author: MAYA }), ...server.branches.main!];
        await act(async () => void fireEvent.focus(window));
        await settle();
        expect(picks()[0]).toEqual(["Keep working from it on a new branch", true]);
    });

    it("shows the folder chosen last, and starts anew for another version", async () => {
        const answers: ((told: RestorePlan) => void)[] = [];
        plan.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
        const { router } = await open("/local/projects/p1?version=v1&restore=version");
        expect(document.activeElement).toBe(within(dialog()).getByRole("radio", { name: /new branch/ }));
        await click("Change");
        await act(async () => (answers[1]!({ ...PLAN, folder: "~/New" }), answers[0]!({ ...PLAN, folder: "~/Old" })));
        expect(within(dialog()).getByText("~/New")).toBeTruthy();
        await pick(/Just listen/);
        await act(() => router.navigate("/local/projects/p1?version=v2&restore=version"));
        expect(within(dialog()).queryByText("~/New")).toBeNull();
        expect(picks()[0]).toEqual(["Keep working on main", true]);
    });

    it("says that one is going on already, and doesn't open at its end", async () => {
        shown = { ...shown, cards: [card({ state: { kind: "restoring", done: 1, total: 3 } })] };
        const { where } = await open("/local/projects/p1?version=v1&restore=version");
        expect(screen.getByText(/being restored already/)).toBeTruthy();
        expect(where()).toBe("/local/projects/p1?version=v1");
    });

    it("on a new branch offers to open its file, before its first save", async () => {
        server.branches["drop-ideas"] = [];
        shown = { ...shown, files: [file({ branchId: "drop-ideas", versionId: "v1" })] };
        await open("/local/projects/p1?branch=drop-ideas");
        expect(screen.getByText("No version on drop-ideas yet. Your next save makes its first.")).toBeTruthy();
        await click("Open in FL Studio");
        expect(doIt).toHaveBeenLastCalledWith({ type: "open", file: "/Music/Song.flp" });
    });

    it("isn't offered for another version than the one asked for", async () => {
        await open("/local/projects/p1?version=deleted&restore=version");
        expect(screen.queryByRole("dialog")).toBeNull();
    });
});

describe("branches", () => {
    const dialog = () => screen.getByRole("dialog");
    const field = () => within(dialog()).getByRole("textbox") as HTMLInputElement;
    const type = (value: string) => act(async () => void fireEvent.change(field(), { target: { value } }));
    const onIdeas = () => file({ file: "/Music/Ideas.flp", branchId: "ideas", versionId: "i1" });
    const newBranch = async () => {
        await click(/^Branch: /);
        await click("New branch");
    };

    it("starts a new one from the file's version, where the file is", async () => {
        const { where } = await open("/local/projects/p1?branch=main");
        await newBranch();
        expect(within(dialog()).getByRole("heading", { name: "New branch" })).toBeTruthy();
        expect(within(dialog()).getByText("Starts from V2 · main.")).toBeTruthy();
        expect(within(dialog()).getByText(/^Song\.flp stays where it is, in Music, and.* main stays as it is now\.$/)).toBeTruthy();
        expect(field().value).toBe("main-alt");
        expect(document.activeElement).toBe(field());
        await type("Ideas");
        expect(button("Create")!.hasAttribute("disabled")).toBe(true);
        await type("ideas\u200b");
        expect(button("Create")!.hasAttribute("disabled")).toBe(true);
        await type(" drop ideas ");
        doIt.mockResolvedValueOnce("You are offline.");
        await click("Create");
        expect(within(dialog()).getByRole("alert").textContent).toBe("You are offline.");
        let end: (problem: null) => void = () => undefined;
        doIt.mockImplementationOnce(() => new Promise((resolve) => (end = resolve)));
        await act(async () => void fireEvent.keyDown(field(), { key: "Enter" }));
        // Its end has to be told.
        await act(async () => void fireEvent.keyDown(window, { key: "Escape" }));
        expect(button("Cancel")!.hasAttribute("disabled")).toBe(true);
        await act(async () => end(null));
        expect(doIt.mock.calls).toEqual(Array(2).fill([{ type: "new_branch", file: "/Music/Song.flp", versionId: "v2", name: "drop ideas" }]));
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(where()).toBe("/local/projects/p1");
    });

    it("starts a new one in a new folder from a version no file here goes on with", async () => {
        const { where } = await open("/local/projects/p1?version=v1");
        await newBranch();
        expect(where()).toBe("/local/projects/p1?version=v1&restore=new_branch");
        expect((within(dialog()).getByRole("radio", { name: /new branch/ }) as HTMLInputElement).checked).toBe(true);
        await click("Cancel");
        // Nor from the last one, once the user stopped the project.
        shown = { ...shown, files: [file({ isStopped: true })] };
        await act(async () => change());
        await click(/^V2 on Original Mix/);
        await newBranch();
        expect((within(dialog()).getByRole("radio", { name: /new branch/ }) as HTMLInputElement).checked).toBe(true);
    });

    it("can't start one from a version that isn't on StemHub yet", async () => {
        shown = { ...shown, files: [file({ versionId: "v3" })], waiting: [waits("v3")] };
        await open();
        await click(/^Branch: /);
        expect(button("New branch")!.hasAttribute("disabled")).toBe(true);
        expect(document.getElementById(button("New branch")!.getAttribute("aria-describedby")!)!.textContent).toBe("Once V3 is on StemHub.");
    });

    it("switches to another one in a folder of its own", async () => {
        const { where } = await open();
        expect(button(/^Switch to/)).toBeNull();
        await click("Branch: main");
        expect(screen.getByRole("list", { name: "Branches" }).textContent).toBe("main On this computerideas ");
        await click("ideas");
        await click("Switch to ideas");
        expect(where()).toBe("/local/projects/p1?branch=ideas&restore=switch");
        expect(within(dialog()).getByRole("heading", { name: "Switch to ideas" })).toBeTruthy();
        expect(within(dialog()).getByText("V1 · Vocal chops · Night Drive")).toBeTruthy();
        expect(within(dialog()).queryByRole("radio")).toBeNull();
        expect(document.activeElement).toBe(button("Switch"));
        await click("Switch");
        expect(doIt).toHaveBeenLastCalledWith({ type: "restore_version", projectId: "p1", versionId: "i1", number: 1, then: { kind: "continue", branchId: "ideas" }, isOpened: true });
        expect(where()).toBe("/local/projects/p1?branch=ideas");
        // Here by now.
        shown = { ...shown, files: [onIdeas(), file()] };
        await act(async () => change());
        await settle();
        expect(button(/^Switch to/)).toBeNull();
        expect(button("Open in FL Studio")).toBeTruthy();
    });

    it("switches to one without versions, from the one it starts from", async () => {
        server.branches.louder = [];
        starts = { louder: "v1" };
        await open("/local/projects/p1?branch=louder");
        await click("Switch to louder");
        await click("Switch");
        expect(doIt).toHaveBeenLastCalledWith({ type: "restore_version", ...{ projectId: "p1", versionId: "v1", number: 1 }, then: { kind: "continue", branchId: "louder" }, isOpened: true });
    });

    it("can't switch to one that starts from nothing", async () => {
        server.branches.louder = [];
        await open("/local/projects/p1?branch=louder");
        expect(button(/^Switch to/)).toBeNull();
    });

    it("leaves it to restoring when the user works on nothing here", async () => {
        shown = { ...shown, files: [file({ isListenOnly: true })] };
        await open("/local/projects/p1?branch=ideas");
        expect(button(/^Switch to/)).toBeNull();
    });

    it("says when the version one starts from was deleted", async () => {
        server.branches.louder = [];
        starts = { louder: "gone" };
        await open("/local/projects/p1?branch=louder");
        expect(screen.getByText("No version on louder yet. The version it starts from was deleted with its branch.")).toBeTruthy();
    });

    it("only takes the file of the branch shown, when others hold the same version", async () => {
        server.branches.louder = [];
        starts = { louder: "v2" };
        shown = { ...shown, files: [file({ file: "/Music/Louder.flp", branchId: "louder" }), file()] };
        await open("/local/projects/p1?branch=main");
        await click("Open in FL Studio");
        expect(doIt).toHaveBeenLastCalledWith({ type: "open", file: "/Music/Song.flp" });
        await newBranch();
        await click("Create");
        expect(doIt).toHaveBeenLastCalledWith({ type: "new_branch", file: "/Music/Song.flp", versionId: "v2", name: "main-alt" });
        // Its saves go on the other branch: main is switched to instead.
        shown = { ...shown, files: [file({ branchId: "louder" })] };
        await act(async () => change());
        await click(/^V2 on Original Mix/);
        expect(button("Open in FL Studio")).toBeNull();
        expect(button("Switch to main")).toBeTruthy();
    });

    it("goes with the file on its new branch, even when it isn't the project's main one", async () => {
        const copy = { file: "/Music/Copy.flp", versionId: "v1" };
        shown = { ...shown, files: [file(), file(copy)] };
        await open("/local/projects/p1?version=v1");
        await newBranch();
        server.branches.louder = [];
        starts = { louder: "v1" };
        shown = { ...shown, files: [file(), file({ ...copy, branchId: "louder" })] };
        await click("Create");
        await act(async () => (change(), void fireEvent.focus(window)));
        await settle();
        expect(button("Branch: louder")).toBeTruthy();
    });

    it("tells where a file's next saves go, until its branch has its first version", async () => {
        server.branches.louder = [];
        shown = { ...shown, files: [file({ branchId: "louder" })] };
        await open();
        expect(screen.getByText("Next saves go on louder")).toBeTruthy();
    });
});

describe("replacing main", () => {
    const dialog = () => screen.getByRole("dialog");
    const REPLACE = { type: "replace_main", projectId: "p1", branchId: "ideas", versionId: "i1", mainId: "main", mainVersionId: "v2" };
    const start = async () => {
        const opened = await open("/local/projects/p1?branch=ideas");
        await click("Replace main");
        await settle();
        return opened;
    };

    it("gives it the branch's last version, then shows it", async () => {
        starts = { ideas: "v2" };
        shown = { ...shown, files: [file({ file: "/Music/Ideas.flp", name: "Ideas.flp", branchId: "ideas", versionId: "i1" }), file()] };
        const { where } = await start();
        expect(within(dialog()).getByText("main gets a new version, the same as V1 of ideas. Everything saved on main before stays in its history.")).toBeTruthy();
        expect(within(dialog()).getByText("Ideas.flp stays where it is, in Music, and its next saves go on main.")).toBeTruthy();
        expect(within(dialog()).getByText("Song.flp, in Music, keeps main as it is now. Its next save will start a branch of its own.")).toBeTruthy();
        expect(within(dialog()).queryByRole("alert")).toBeNull();
        // Not on what replaces it: the user has to read first.
        expect(document.activeElement).toBe(button("Cancel"));
        doIt.mockImplementationOnce(async () => {
            server.branches.main = [entry("v3"), ...server.branches.main!];
            return null;
        });
        await click("Replace");
        await settle();
        expect(doIt.mock.calls).toEqual([[REPLACE]]);
        expect(where()).toBe("/local/projects/p1?branch=main");
        // Though no file of this computer changed.
        expect(picked()).toEqual(["V3 on Original Mix"]);
    });

    it("shows what changed after a refusal, before the user tries again", async () => {
        starts = { ideas: "v2" };
        await start();
        server.branches = { main: [entry("v3"), ...server.branches.main!], ideas: [entry("i2"), ...server.branches.ideas!] };
        doIt.mockResolvedValueOnce("Someone saved on main meanwhile.");
        await click("Replace");
        await settle();
        expect(within(dialog()).getAllByRole("alert").map(({ textContent }) => textContent)).toEqual([expect.stringMatching(/^1 version was saved on main since/), "Someone saved on main meanwhile."]);
        expect(within(dialog()).getByText(/the same as V2 of ideas/)).toBeTruthy();
        await click("Replace");
        expect(doIt).toHaveBeenLastCalledWith({ ...REPLACE, versionId: "i2", mainVersionId: "v3" });
    });

    it("stays with its branch and tells how it ended, whatever the page shows by then", async () => {
        const ideas = file({ file: "/Music/Ideas.flp", name: "Ideas.flp", branchId: "ideas", versionId: "i1" });
        shown = { ...shown, cards: [card({ file: ideas.file })], files: [ideas] };
        await open();
        await click("Replace main");
        await settle();
        let end: (problem: string) => void = () => undefined;
        doIt.mockImplementationOnce(() => new Promise((resolve) => (end = resolve)));
        await click("Replace");
        // Saved in the DAW, then on main.
        shown = { ...shown, waiting: [waits("i2", { branchId: "ideas" })], files: [{ ...ideas, branchId: "main", versionId: "v2" }] };
        await act(async () => change());
        await act(async () => end("main is replaced, but Ideas.flp was saved meanwhile."));
        expect(button("Branch: main")).toBeTruthy();
        expect(within(dialog()).getByText("main is replaced, but Ideas.flp was saved meanwhile.")).toBeTruthy();
        await click("Cancel");
        await click("Branch: main");
        await click(/^ideas/);
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("moves the files left behind when the answer was lost", async () => {
        merged = { v2: "i1" };
        shown = { ...shown, files: [file({ branchId: "ideas", versionId: "i1", isThere: false })] };
        await start();
        expect(within(dialog()).getByText("main is already the same as V1 of ideas.")).toBeTruthy();
        expect(within(dialog()).getByText(/^Song\.flp stays where it is/)).toBeTruthy();
        await click("Go on with main");
        expect(doIt).toHaveBeenLastCalledWith(REPLACE);
    });

    it("says that the branch is gone", async () => {
        await start();
        delete server.branches.ideas;
        doIt.mockResolvedValueOnce("This branch isn't in this project anymore.");
        await click("Replace");
        await settle();
        expect(within(dialog()).getByText("ideas isn't there anymore.")).toBeTruthy();
        expect(button("Replace")!.hasAttribute("disabled")).toBe(true);
    });

    it("warns when nothing tells what the branch comes from", async () => {
        await start();
        expect(within(dialog()).getByRole("alert").textContent).toMatch(/^ideas doesn't come from the last versions of main\./);
    });

    it("warns of what others saved on it since the branch started", async () => {
        starts = { ideas: "v1" };
        await start();
        expect(within(dialog()).getByRole("alert").textContent).toBe("1 version was saved on main since ideas started. What it changed won't be in the new version.");
    });

    it("says when there is nothing to replace", async () => {
        merged = { v2: "i1" };
        await start();
        expect(within(dialog()).getByText("main is already the same as V1 of ideas: there is nothing to replace.")).toBeTruthy();
        expect(button("Replace")!.hasAttribute("disabled")).toBe(true);
        await click("Cancel");
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("can't be done before main's versions are known", async () => {
        await open("/local/projects/p1?branch=ideas");
        server.problem = new Error("offline");
        await click("Replace main");
        await settle();
        expect(button("Replace")!.hasAttribute("disabled")).toBe(true);
        server.problem = null;
        await click("Try again");
        await settle();
        expect(button("Replace")!.hasAttribute("disabled")).toBe(false);
    });

    it("is for the owner and the Admins, from another branch that has versions", async () => {
        role = "Editor";
        const { view } = await open("/local/projects/p1?branch=ideas");
        expect(button("Replace main")).toBeNull();
        view.unmount();
        role = "Admin";
        await open("/local/projects/p1?branch=ideas");
        expect(button("Replace main")).toBeTruthy();
        await click("Branch: ideas");
        await click("main On this computer");
        expect(button("Replace main")).toBeNull();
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
        expect(button(/^V4 on Original Mix/)).toBeTruthy();
    });

    it("gives the keyboard back to Edit", async () => {
        await open();
        await click("Edit");
        fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
        await settle();
        expect(document.activeElement).toBe(button("Edit"));
        await click(/^V1 on Original Mix/);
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
        expect(picked()).toEqual(["V3 on Original Mix"]);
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
        expect(picked()).toEqual(["V3 on Original Mix"]);
        await act(async () => answer());
        await waitFor(() => expect(within(detail()).getByText("Mixer · 1 change since V2")).toBeTruthy());
        expect(asked("/branches/main/")).toBe(before + 1);
    });

    it("doesn't offer to restore a version only a lost file has", async () => {
        shown = { ...shown, waiting: [waits("v3")], files: [file({ versionId: "v3", isThere: false })] };
        await open();
        expect(picked()).toEqual(["V3 on Original Mix"]);
        expect(button("Restore this version")).toBeNull();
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
        expect(picked()).toEqual(["V3 on Original Mix"]);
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
        expect(picked()).toEqual(["V2 on Original Mix"]);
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
        await click("Load Original Mix again");
        await settle();
        expect(picked()).toEqual(["V2 on Original Mix"]);
    });

    it("shows the versions only this computer has, when the history isn't there", async () => {
        server.problem = new ApiError(403, "no");
        shown = { ...shown, waiting: [waits("w1", { message: "808" }), waits("w2"), waits("other", { projectId: "p2", message: "elsewhere" })] };
        await open();
        const list = within(screen.getByRole("region", { name: /not on StemHub yet/i }));
        expect(list.getAllByRole("listitem").map((item) => item.querySelector("p")!.textContent)).toEqual(["No message", "808"]);
        await click("Add message");
        fireEvent.change(screen.getByRole("textbox"), { target: { value: "snare" } });
        await click("Save");
        expect(doIt).toHaveBeenLastCalledWith({ type: "set_message", versionId: "w2", message: "snare" });
        await settle();
        expect(document.activeElement).toBe(button("Add message"));
        server.problem = null;
        await click("Try again");
        await settle();
        expect(screen.queryByRole("region", { name: /not on StemHub yet/i })).toBeNull();
    });

    it("keeps the message being written when the history comes back, or its version is sent", async () => {
        server.problem = new ApiError(403, "no");
        shown = { ...shown, waiting: [waits("w1")] };
        await open();
        await click("Add message");
        fireEvent.change(screen.getByRole("textbox"), { target: { value: "808 sli" } });
        shown = { ...shown, waiting: [] };
        await act(async () => change());
        // The history is asked for again by itself when a version is sent: it still fails.
        await settle();
        server.problem = null;
        await click("Try again");
        await settle();
        const field = () => within(screen.getByRole("region", { name: "The message you were writing" }));
        expect(field().getByRole<HTMLInputElement>("textbox").value).toBe("808 sli");
        await act(async () => void fireEvent.click(field().getByRole("button", { name: "Save" })));
        expect(doIt).toHaveBeenLastCalledWith({ type: "set_message", versionId: "w1", message: "808 sli" });
        expect(screen.queryByRole("region", { name: "The message you were writing" })).toBeNull();
    });

    it("leads to the branch its saves were meant for", async () => {
        shown = { ...shown, cards: [card({ state: { kind: "own_branch", name: "main", from: "ideas", fromId: "ideas" } })] };
        const { where, view } = await open();
        await click("See ideas");
        expect(where()).toBe("/local/projects/p1?branch=ideas");
        await click("Got it");
        expect(doIt).toHaveBeenLastCalledWith({ type: "seen_own_branch", projectId: "p1" });
        view.unmount();
        shown = { ...shown, cards: [card({ state: { kind: "own_branch", name: "main", from: "old", fromId: "deleted" } })] };
        await open();
        expect(button("See old")).toBeNull();
    });

    it("goes with its file when that becomes a new project", async () => {
        const { where } = await open();
        shown = { ...shown, cards: [card({ id: "p9", projectId: "p9" })], files: [file({ projectId: "p9" })] };
        await act(async () => change());
        await settle();
        expect(where()).toBe("/local/projects/p9");
    });

    it("stays as last known offline", async () => {
        await open();
        shown = { ...shown, problem: "Can't reach the StemHub server." };
        await act(async () => change());
        expect(screen.getByText("Not up to date")).toBeTruthy();
        expect(picked()).toEqual(["V2 on Original Mix"]);
    });

    it("has nothing yet, or nothing on one branch", async () => {
        server.branches = { main: [] };
        const { view } = await open();
        // Only the history says so: which version the file holds isn't known.
        expect(screen.getAllByText("No version yet")).toHaveLength(1);
        expect(button(/^Restore/)).toBeNull();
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
