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
    changes: messages.map((message, index) => ({ type: "insert_volume_changed", insert_index: [0, 3, 4, null][index]!, insert_name: index === 1 ? "Vox" : null, slot_index: null, before: 0.5, after: 0.6, message })),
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
const PLAN: RestorePlan = { file: { path: "/Music/Song.flp", name: "Song.flp" }, folder: "~/Music", dawName: "FL Studio", openingHint: "Close its welcome window.", newer: null };
/** The project isn't on this computer. */
const NEW_FOLDER: RestorePlan = { ...PLAN, file: null, folder: "~/Projects/Song (V1)" };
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
/** The version picked, in the list. */
const row = () => screen.getAllByRole("listitem").find((item) => item.hasAttribute("data-shown"))!;
const picked = () => within(screen.getByRole("group", { name: "Arrangement" })).getAllByRole("button", { pressed: true }).map((clip) => clip.getAttribute("aria-label")!.split(",")[0]);

describe("a project's page", () => {
    it("shows its branches, and the last version of the one this computer has", async () => {
        await open();
        expect(await screen.findByText("1 variante · 3 versions · une par sauvegarde")).toBeTruthy();
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Night Drive");
        expect(picked()).toEqual(["V2 de Mix original"]);
        expect(within(detail()).getByText("V2 · Mix original")).toBeTruthy();
        expect(within(detail()).getByText("Mixeur · 2 changements depuis V1")).toBeTruthy();
        expect(within(detail()).getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual(["MasterVolume50\u00a0%60\u00a0%", "VoxVolume50\u00a0%60\u00a0%"]);
        expect(button("Ouvrir dans FL Studio")).toBeTruthy();
        // Opening it is enough, and its message is in the list.
        expect(button("Restaurer cette version")).toBeNull();
        expect(within(row()).getByText("Bass rewrite")).toBeTruthy();
        expect(within(detail()).queryByText("Bass rewrite")).toBeNull();
        // Quiet: nothing to do about it.
        expect(screen.queryByRole("region", { name: "État" })).toBeNull();
    });

    it("goes to another version, from the lanes or from the list, and to another branch", async () => {
        const { where } = await open();
        await click(/^V1 de Mix original/);
        expect(where()).toBe("/local/projects/p1?version=v1");
        expect(within(detail()).getByText(/rien à comparer/)).toBeTruthy();
        await click(/V2.*Bass rewrite/);
        expect(picked()).toEqual(["V2 de Mix original"]);
        await click("Variante : Mix original");
        await click("ideas");
        expect(where()).toBe("/local/projects/p1?branch=ideas");
        expect(within(detail()).getByText("V1 · ideas")).toBeTruthy();
        expect(within(detail()).getByText(/Même mixeur que V1 · Mix original/)).toBeTruthy();
        expect(button("Variante : ideas")!.getAttribute("aria-expanded")).toBe("false");
    });

    it("opens the file that holds the version shown, rather one still versioned", async () => {
        const holding = (path: string, more: Partial<ProjectFile>) => file({ file: path, ...more });
        shown = { ...shown, files: [holding("/listened.flp", { isListenOnly: true }), holding("/stopped.flp", { isStopped: true }), file()] };
        await open();
        doIt.mockResolvedValueOnce("FL Studio didn't open the project.");
        await click("Ouvrir dans FL Studio");
        expect(doIt).toHaveBeenLastCalledWith({ type: "open", file: "/Music/Song.flp" });
        expect(screen.getByText("FL Studio didn't open the project.")).toBeTruthy();
        await click(/^V1 de Mix original/);
        expect(button("Ouvrir dans FL Studio")).toBeNull();
        expect(button("Restaurer cette version")).toBeTruthy();
    });

    it.each([["what is left of a discarded version", { isOther: true }, "Modifié depuis V2 · Mix original"], ["a copy to listen to", { isListenOnly: true }, "V2 · Mix original · juste à écouter"]])("doesn't take %s for the version itself", async (_what, more, line) => {
        shown = { ...shown, files: [file(more)] };
        await open();
        expect(screen.getByText(line)).toBeTruthy();
        expect(button("Ouvrir dans FL Studio")).toBeNull();
        expect(button("Restaurer cette version")).toBeTruthy();
        expect(button("Arrêter le suivi") === null).toBe("isListenOnly" in more);
    });

    it("lists its files here, with what each one holds", async () => {
        shown = { ...shown, files: [file(), file({ file: "/Music/Old/Song.flp", folder: "Old", versionId: "v1", isThere: false }), file({ file: "/b.flp", name: "New.flp", versionId: null, missingSamples: ["kick.wav"] }), file({ file: "/c.flp", projectId: "p2" })] };
        await open();
        const here = within(screen.getByRole("region", { name: "Sur cet ordinateur" }));
        expect(here.getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual(["Song.flpMusicV2 · Mix originalOuvrir", "Song.flpOldIntrouvableLocaliser", "New.flpMusicPas encore de versionIl manque peut-être des samplesOuvrir"]);
        await click("Localiser");
        expect(doIt).toHaveBeenLastCalledWith({ type: "locate", file: "/Music/Old/Song.flp" });
        await click("Arrêter le suivi");
        expect(doIt).toHaveBeenLastCalledWith({ type: "stop", projectId: "p1" });
    });

    it("takes a file that isn't there off the list", async () => {
        shown = { ...shown, files: [file(), file({ file: "/Music/Old/Old.flp", name: "Old.flp", isThere: false })] };
        await open();
        expect(button("Retirer Song.flp de la liste")).toBeNull();
        await click("Retirer Old.flp de la liste");
        expect(doIt).toHaveBeenLastCalledWith({ type: "remove_file", file: "/Music/Old/Old.flp" });
    });

    it.each([[true, "/local/projects/p1"], [false, "/local"]])("once off the list, stays only if StemHub has it: %s", async (isOnStemHub, expected) => {
        const { where } = await open();
        shown = { ...shown, cards: [], files: [], elsewhere: isOnStemHub ? [{ projectId: "p1", name: "Night Drive", restoring: null }] : [] };
        await act(async () => change());
        await settle();
        expect(where()).toBe(expected);
    });

    it("says what is going on, without what the page offers elsewhere", async () => {
        shown = { ...shown, cards: [card({ state: { kind: "newer", author: "Maya", isMine: false }, missingSamples: ["kick.wav"] })] };
        await open();
        const state = () => within(screen.getByRole("region", { name: "État" }));
        expect(state().getByText("Nouvelle version de Maya")).toBeTruthy();
        expect(state().getByText("kick.wav")).toBeTruthy();
        expect(state().getAllByRole("button").map(({ textContent }) => textContent)).toEqual(["Restaurer la dernière"]);
        await click("Restaurer la dernière");
        expect(screen.getByRole("dialog").textContent).toMatch(/Song\.flp devient cette version\. Ce qu’il contient maintenant reste sur StemHub\. S’il est ouvert dans FL Studio, ferme-le d’abord/);
        expect(doIt).not.toHaveBeenCalled();
        await click("Restaurer");
        expect(doIt).toHaveBeenLastCalledWith({ type: "restore", projectId: "p1" });
        shown = { ...shown, cards: [card({ state: { kind: "stopped" } })], files: [file({ isStopped: true })] };
        await act(async () => change());
        expect(state().getByRole("button").textContent).toBe("Reprendre le suivi");
        expect(button("Arrêter le suivi")).toBeNull();
    });

    it("shows a project that isn't on this computer, and how far it is brought", async () => {
        const elsewhere = { projectId: "p1", name: "Night Drive", restoring: null };
        shown = { ...shown, cards: [], files: [], elsewhere: [elsewhere] };
        await open();
        expect(screen.getByText(/Pas encore ici/)).toBeTruthy();
        expect(button("Restaurer cette version")).toBeTruthy();
        shown = { ...shown, elsewhere: [{ ...elsewhere, restoring: { done: 1, total: 4 } }] };
        await act(async () => change());
        expect(screen.getByText("Restauration : 1 sur 4")).toBeTruthy();
        expect(button("Restaurer cette version")).toBeNull();
        await click("Annuler");
        expect(doIt).toHaveBeenLastCalledWith({ type: "cancel_restore", projectId: "p1" });
    });
});

describe("restoring a version", () => {
    const dialog = () => screen.getByRole("dialog");
    const type = (value: string) => act(async () => void fireEvent.change(within(dialog()).getByRole("textbox"), { target: { value } }));
    const requested = { projectId: "p1", versionId: "v1", number: 1 };

    it("puts an older one in the project's file, on the same branch", async () => {
        const { where } = await open("/local/projects/p1?version=v1");
        const opener = button("Restaurer cette version")!;
        opener.focus();
        await click("Restaurer cette version");
        expect(where()).toBe("/local/projects/p1?version=v1&restore=version");
        expect(within(dialog()).getByRole("heading", { name: "Restaurer V1" })).toBeTruthy();
        expect(plan).toHaveBeenCalledExactlyOnceWith(requested);
        expect(within(dialog()).getByText("Song.flp, dans ~/Music, devient V1. Ce qu’il contient maintenant reste sur StemHub.")).toBeTruthy();
        expect(within(dialog()).getByText(/ferme-le d’abord/)).toBeTruthy();
        expect(within(dialog()).getByText("Si tu sauvegardes ensuite, une nouvelle variante commence toute seule. Les versions d’après V1 restent sur le mix original.")).toBeTruthy();
        expect(button("Modifier")).toBeNull();
        expect(document.activeElement).toBe(button("Restaurer"));
        await click("Annuler");
        expect(document.activeElement).toBe(opener);
        await click("Restaurer cette version");
        await click("Restaurer");
        expect(doIt).toHaveBeenLastCalledWith({ type: "restore_version", ...requested, then: { kind: "continue", branchId: "main" }, file: "/Music/Song.flp", isOpened: true });
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(where()).toBe("/local/projects/p1?version=v1");
    });

    it("goes on with the branch from its last one, as the menu asks", async () => {
        await open("/local/projects/p1?version=i1&restore=version");
        expect(within(dialog()).getByText("Tes prochaines sauvegardes vont sur ideas.")).toBeTruthy();
        expect(within(dialog()).getByText("Close its welcome window.")).toBeTruthy();
        await act(async () => void fireEvent.click(within(dialog()).getByRole("checkbox", { name: "Ouvrir dans FL Studio une fois prête" })));
        expect(within(dialog()).queryByText("Close its welcome window.")).toBeNull();
        await click("Restaurer");
        expect(doIt).toHaveBeenLastCalledWith({ type: "restore_version", projectId: "p1", versionId: "i1", number: 1, then: { kind: "continue", branchId: "ideas" }, file: "/Music/Song.flp", isOpened: false });
    });

    it("goes in a new folder when the project isn't here, which can be another", async () => {
        plan.mockResolvedValue(NEW_FOLDER);
        await open("/local/projects/p1?version=v1&restore=version");
        expect(within(dialog()).getByText("~/Projects/Song (V1)")).toBeTruthy();
        expect(within(dialog()).queryByText(/reste sur StemHub/)).toBeNull();
        plan.mockResolvedValue({ ...NEW_FOLDER, folder: "~/Elsewhere/Song (V1)", dawName: null });
        await click("Modifier");
        expect(doIt).toHaveBeenLastCalledWith({ type: "choose_restore_folder", projectId: "p1" });
        expect(within(dialog()).getByText("~/Elsewhere/Song (V1)")).toBeTruthy();
        expect(within(dialog()).queryByRole("checkbox")).toBeNull();
        await click("Restaurer");
        expect(doIt).toHaveBeenLastCalledWith({ type: "restore_version", ...requested, then: { kind: "continue", branchId: "main" }, file: null, isOpened: false });
    });

    it("goes on with it on a new branch, with a name of its own", async () => {
        server.branches["variante"] = [];
        await open("/local/projects/p1?version=v1&restore=new_branch");
        expect((within(dialog()).getByRole("textbox") as HTMLInputElement).value).toBe("variante-2");
        for (const [name, isTaken] of [["Ideas", true], ["  ", false]] as const) {
            await type(name);
            expect(within(dialog()).queryByText(/a déjà une variante/) !== null).toBe(isTaken);
            expect(button("Créer")!.hasAttribute("disabled")).toBe(true);
        }
        await type(" drop ideas ");
        await act(async () => void fireEvent.keyDown(within(dialog()).getByRole("textbox"), { key: "Enter" }));
        expect(doIt).toHaveBeenLastCalledWith({ type: "restore_version", ...requested, then: { kind: "new_branch", name: "drop ideas" }, file: "/Music/Song.flp", isOpened: true });
    });

    it("warns when it comes from a later release of the DAW", async () => {
        plan.mockResolvedValue({ ...PLAN, newer: { saved: "FL Studio 2026", here: "FL Studio 2024" } });
        await open("/local/projects/p1?version=v1&restore=version");
        expect(within(dialog()).getByRole("alert").textContent).toMatch(/Enregistrée avec FL Studio 2026.*a FL Studio 2024/);
        expect(button("Restaurer")!.hasAttribute("disabled")).toBe(false);
    });

    it("says why it can't be, and tries again", async () => {
        plan.mockResolvedValueOnce({ problem: "Can't reach the StemHub server." }).mockRejectedValueOnce(new Error("gone"));
        const { where } = await open("/local/projects/p1?version=v1&restore=version");
        expect(within(dialog()).getByRole("alert").textContent).toMatch(/^Can't reach/);
        expect(button("Restaurer")!.hasAttribute("disabled")).toBe(true);
        await click("Réessayer");
        expect(within(dialog()).getByRole("alert").textContent).toMatch(/^Un problème est survenu/);
        await click("Réessayer");
        expect(button("Restaurer")!.hasAttribute("disabled")).toBe(false);
        await click("Annuler");
        expect(where()).toBe("/local/projects/p1?version=v1");
        expect(doIt).not.toHaveBeenCalled();
    });

    it("says where the next saves go once someone saved on the branch meanwhile", async () => {
        await open("/local/projects/p1?version=v2&restore=version");
        expect(within(dialog()).getByText("Tes prochaines sauvegardes vont sur le mix original.")).toBeTruthy();
        server.branches.main = [entry("v3", { author: MAYA }), ...server.branches.main!];
        await act(async () => void fireEvent.focus(window));
        await settle();
        expect(within(dialog()).getByText(/une nouvelle variante commence toute seule/)).toBeTruthy();
    });

    it("shows the folder chosen last, and starts anew for another version", async () => {
        const answers: ((told: RestorePlan) => void)[] = [];
        plan.mockResolvedValueOnce(NEW_FOLDER).mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
        const { router } = await open("/local/projects/p1?version=v1&restore=version");
        await click("Modifier");
        await click("Modifier");
        await act(async () => (answers[1]!({ ...NEW_FOLDER, folder: "~/New" }), answers[0]!({ ...NEW_FOLDER, folder: "~/Old" })));
        expect(within(dialog()).getByText("~/New")).toBeTruthy();
        await act(() => router.navigate("/local/projects/p1?version=v2&restore=version"));
        expect(within(dialog()).queryByText("~/New")).toBeNull();
        expect(button("Restaurer")!.hasAttribute("disabled")).toBe(true);
    });

    it("says that one is going on already, and doesn't open at its end", async () => {
        shown = { ...shown, cards: [card({ state: { kind: "restoring", done: 1, total: 3 } })] };
        const { where } = await open("/local/projects/p1?version=v1&restore=version");
        expect(screen.getByText(/déjà en cours de restauration/)).toBeTruthy();
        expect(where()).toBe("/local/projects/p1?version=v1");
    });

    it("on a new branch offers to open its file, before its first save", async () => {
        server.branches["drop-ideas"] = [];
        shown = { ...shown, files: [file({ branchId: "drop-ideas", versionId: "v1" })] };
        await open("/local/projects/p1?branch=drop-ideas");
        expect(screen.getByText("Pas encore de version sur drop-ideas. Ta prochaine sauvegarde crée la première.")).toBeTruthy();
        await click("Ouvrir dans FL Studio");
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
        await click(/^Variante : /);
        await click("Nouvelle variante");
    };

    it("starts a new one from the file's version, where the file is", async () => {
        const { where } = await open("/local/projects/p1?branch=main");
        await newBranch();
        expect(within(dialog()).getByRole("heading", { name: "Nouvelle variante" })).toBeTruthy();
        expect(within(dialog()).getByText("Part de V2 · Mix original.")).toBeTruthy();
        expect(within(dialog()).getByText(/^Song\.flp reste où il est, dans Music, et.* Le mix original reste tel quel\.$/)).toBeTruthy();
        expect(field().value).toBe("variante");
        expect(document.activeElement).toBe(field());
        await type("Ideas");
        expect(button("Créer")!.hasAttribute("disabled")).toBe(true);
        await type("ideas\u200b");
        expect(button("Créer")!.hasAttribute("disabled")).toBe(true);
        await type(" drop ideas ");
        doIt.mockResolvedValueOnce("You are offline.");
        await click("Créer");
        expect(within(dialog()).getByRole("alert").textContent).toBe("You are offline.");
        let end: (problem: null) => void = () => undefined;
        doIt.mockImplementationOnce(() => new Promise((resolve) => (end = resolve)));
        await act(async () => void fireEvent.keyDown(field(), { key: "Enter" }));
        // Its end has to be told.
        await act(async () => void fireEvent.keyDown(window, { key: "Escape" }));
        expect(button("Annuler")!.hasAttribute("disabled")).toBe(true);
        await act(async () => end(null));
        expect(doIt.mock.calls).toEqual(Array(2).fill([{ type: "new_branch", file: "/Music/Song.flp", versionId: "v2", name: "drop ideas" }]));
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(where()).toBe("/local/projects/p1");
    });

    it("starts a new one from a version no file here goes on with", async () => {
        const { where } = await open("/local/projects/p1?version=v1");
        await newBranch();
        expect(where()).toBe("/local/projects/p1?version=v1&restore=new_branch");
        expect(field().value).toBe("variante");
        await click("Annuler");
        // Nor from the last one, once the user stopped the project.
        shown = { ...shown, files: [file({ isStopped: true })] };
        await act(async () => change());
        await click(/^V2 de Mix original/);
        await newBranch();
        expect(field().value).toBe("variante");
    });

    it("can't start one from a version that isn't on StemHub yet", async () => {
        shown = { ...shown, files: [file({ versionId: "v3" })], waiting: [waits("v3")] };
        await open();
        await click(/^Variante : /);
        expect(button("Nouvelle variante")!.hasAttribute("disabled")).toBe(true);
        expect(document.getElementById(button("Nouvelle variante")!.getAttribute("aria-describedby")!)!.textContent).toBe("Une fois V3 sur StemHub.");
    });

    it("switches to another one in the same file", async () => {
        const { where } = await open();
        expect(button(/^Passer sur/)).toBeNull();
        await click("Variante : Mix original");
        expect(screen.getByRole("list", { name: "Variantes" }).textContent).toBe("Mix original Sur cet ordinateurideas ");
        await click("ideas");
        await click("Passer sur ideas");
        expect(where()).toBe("/local/projects/p1?branch=ideas&restore=switch");
        expect(within(dialog()).getByRole("heading", { name: "Passer sur ideas" })).toBeTruthy();
        expect(within(dialog()).getByText("V1 · Vocal chops · Night Drive")).toBeTruthy();
        expect(document.activeElement).toBe(button("Changer de variante"));
        await click("Changer de variante");
        expect(doIt).toHaveBeenLastCalledWith({ type: "restore_version", projectId: "p1", versionId: "i1", number: 1, then: { kind: "continue", branchId: "ideas" }, file: "/Music/Song.flp", isOpened: true });
        expect(where()).toBe("/local/projects/p1?branch=ideas");
        // Here by now.
        shown = { ...shown, files: [onIdeas(), file()] };
        await act(async () => change());
        await settle();
        expect(button(/^Passer sur/)).toBeNull();
        expect(button("Ouvrir dans FL Studio")).toBeTruthy();
    });

    it("switches to one without versions, from the one it starts from", async () => {
        server.branches.louder = [];
        starts = { louder: "v1" };
        await open("/local/projects/p1?branch=louder");
        await click("Passer sur louder");
        await click("Changer de variante");
        expect(doIt).toHaveBeenLastCalledWith({ type: "restore_version", ...{ projectId: "p1", versionId: "v1", number: 1 }, then: { kind: "continue", branchId: "louder" }, file: "/Music/Song.flp", isOpened: true });
    });

    it("can't switch to one that starts from nothing", async () => {
        server.branches.louder = [];
        await open("/local/projects/p1?branch=louder");
        expect(button(/^Passer sur/)).toBeNull();
    });

    it("leaves it to restoring when the user works on nothing here", async () => {
        shown = { ...shown, files: [file({ isListenOnly: true })] };
        await open("/local/projects/p1?branch=ideas");
        expect(button(/^Passer sur/)).toBeNull();
    });

    it("says when the version one starts from was deleted", async () => {
        server.branches.louder = [];
        starts = { louder: "gone" };
        await open("/local/projects/p1?branch=louder");
        expect(screen.getByText("Pas encore de version sur louder. La version dont elle part a été supprimée avec sa variante.")).toBeTruthy();
    });

    it("only takes the file of the branch shown, when others hold the same version", async () => {
        server.branches.louder = [];
        starts = { louder: "v2" };
        shown = { ...shown, files: [file({ file: "/Music/Louder.flp", branchId: "louder" }), file()] };
        await open("/local/projects/p1?branch=main");
        await click("Ouvrir dans FL Studio");
        expect(doIt).toHaveBeenLastCalledWith({ type: "open", file: "/Music/Song.flp" });
        await newBranch();
        await click("Créer");
        expect(doIt).toHaveBeenLastCalledWith({ type: "new_branch", file: "/Music/Song.flp", versionId: "v2", name: "variante" });
        // Its saves go on the other branch: main is switched to instead.
        shown = { ...shown, files: [file({ branchId: "louder" })] };
        await act(async () => change());
        await click(/^V2 de Mix original/);
        expect(button("Ouvrir dans FL Studio")).toBeNull();
        expect(button("Passer sur le mix original")).toBeTruthy();
    });

    it("goes with the file on its new branch, even when it isn't the project's main one", async () => {
        const copy = { file: "/Music/Copy.flp", versionId: "v1" };
        shown = { ...shown, files: [file(), file(copy)] };
        await open("/local/projects/p1?version=v1");
        await newBranch();
        server.branches.louder = [];
        starts = { louder: "v1" };
        shown = { ...shown, files: [file(), file({ ...copy, branchId: "louder" })] };
        await click("Créer");
        await act(async () => (change(), void fireEvent.focus(window)));
        await settle();
        expect(button("Variante : louder")).toBeTruthy();
    });

    it("tells where a file's next saves go, until its branch has its first version", async () => {
        server.branches.louder = [];
        shown = { ...shown, files: [file({ branchId: "louder" })] };
        await open();
        expect(screen.getByText("Prochaines sauvegardes sur louder")).toBeTruthy();
    });
});

describe("replacing main", () => {
    const dialog = () => screen.getByRole("dialog");
    const REPLACE = { type: "replace_main", projectId: "p1", branchId: "ideas", versionId: "i1", mainId: "main", mainVersionId: "v2" };
    const start = async () => {
        const opened = await open("/local/projects/p1?branch=ideas");
        await click("Remplacer le mix original");
        await settle();
        return opened;
    };

    it("gives it the branch's last version, then shows it", async () => {
        starts = { ideas: "v2" };
        shown = { ...shown, files: [file({ file: "/Music/Ideas.flp", name: "Ideas.flp", branchId: "ideas", versionId: "i1" }), file()] };
        const { where } = await start();
        expect(within(dialog()).getByText("Le mix original reçoit une nouvelle version, identique à V1 de la variante ideas. Tout ce qu’il avait avant reste dans son historique.")).toBeTruthy();
        expect(within(dialog()).getByText("Ideas.flp reste où il est, dans Music, et ses prochaines sauvegardes vont sur le mix original.")).toBeTruthy();
        expect(within(dialog()).getByText("Song.flp, dans Music, garde le mix original tel qu’il est maintenant. Sa prochaine sauvegarde commencera sa propre variante.")).toBeTruthy();
        expect(within(dialog()).queryByRole("alert")).toBeNull();
        // Not on what replaces it: the user has to read first.
        expect(document.activeElement).toBe(button("Annuler"));
        doIt.mockImplementationOnce(async () => {
            server.branches.main = [entry("v3"), ...server.branches.main!];
            return null;
        });
        await click("Remplacer");
        await settle();
        expect(doIt.mock.calls).toEqual([[REPLACE]]);
        expect(where()).toBe("/local/projects/p1?branch=main");
        // Though no file of this computer changed.
        expect(picked()).toEqual(["V3 de Mix original"]);
    });

    it("shows what changed after a refusal, before the user tries again", async () => {
        starts = { ideas: "v2" };
        await start();
        server.branches = { main: [entry("v3"), ...server.branches.main!], ideas: [entry("i2"), ...server.branches.ideas!] };
        doIt.mockResolvedValueOnce("Someone saved on main meanwhile.");
        await click("Remplacer");
        await settle();
        expect(within(dialog()).getAllByRole("alert").map(({ textContent }) => textContent)).toEqual([expect.stringMatching(/^1 version enregistrée sur le mix original depuis/), "Someone saved on main meanwhile."]);
        expect(within(dialog()).getByText(/identique à V2 de la variante ideas/)).toBeTruthy();
        await click("Remplacer");
        expect(doIt).toHaveBeenLastCalledWith({ ...REPLACE, versionId: "i2", mainVersionId: "v3" });
    });

    it("stays with its branch and tells how it ended, whatever the page shows by then", async () => {
        const ideas = file({ file: "/Music/Ideas.flp", name: "Ideas.flp", branchId: "ideas", versionId: "i1" });
        shown = { ...shown, cards: [card({ file: ideas.file })], files: [ideas] };
        await open();
        await click("Remplacer le mix original");
        await settle();
        let end: (problem: string) => void = () => undefined;
        doIt.mockImplementationOnce(() => new Promise((resolve) => (end = resolve)));
        await click("Remplacer");
        // Saved in the DAW, then on main.
        shown = { ...shown, waiting: [waits("i2", { branchId: "ideas" })], files: [{ ...ideas, branchId: "main", versionId: "v2" }] };
        await act(async () => change());
        await act(async () => end("main is replaced, but Ideas.flp was saved meanwhile."));
        expect(button("Variante : Mix original")).toBeTruthy();
        expect(within(dialog()).getByText("main is replaced, but Ideas.flp was saved meanwhile.")).toBeTruthy();
        await click("Annuler");
        await click("Variante : Mix original");
        await click(/^ideas/);
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("moves the files left behind when the answer was lost", async () => {
        merged = { v2: "i1" };
        shown = { ...shown, files: [file({ branchId: "ideas", versionId: "i1", isThere: false })] };
        await start();
        expect(within(dialog()).getByText("Le mix original est déjà identique à V1 de la variante ideas.")).toBeTruthy();
        expect(within(dialog()).getByText(/^Song\.flp reste où il est/)).toBeTruthy();
        await click("Continuer sur le mix original");
        expect(doIt).toHaveBeenLastCalledWith(REPLACE);
    });

    it("says that the branch is gone", async () => {
        await start();
        delete server.branches.ideas;
        doIt.mockResolvedValueOnce("This branch isn't in this project anymore.");
        await click("Remplacer");
        await settle();
        expect(within(dialog()).getByText("ideas n’existe plus.")).toBeTruthy();
        expect(button("Remplacer")!.hasAttribute("disabled")).toBe(true);
    });

    it("warns when nothing tells what the branch comes from", async () => {
        await start();
        expect(within(dialog()).getByRole("alert").textContent).toMatch(/^ideas ne part pas des dernières versions du mix original\./);
    });

    it("warns of what others saved on it since the branch started", async () => {
        starts = { ideas: "v1" };
        await start();
        expect(within(dialog()).getByRole("alert").textContent).toBe("1 version enregistrée sur le mix original depuis le début de ideas. Ses changements ne seront pas dans la nouvelle version.");
    });

    it("says when there is nothing to replace", async () => {
        merged = { v2: "i1" };
        await start();
        expect(within(dialog()).getByText("Le mix original est déjà identique à V1 de la variante ideas : il n’y a rien à remplacer.")).toBeTruthy();
        expect(button("Remplacer")!.hasAttribute("disabled")).toBe(true);
        await click("Annuler");
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("can't be done before main's versions are known", async () => {
        await open("/local/projects/p1?branch=ideas");
        server.problem = new Error("offline");
        await click("Remplacer le mix original");
        await settle();
        expect(button("Remplacer")!.hasAttribute("disabled")).toBe(true);
        server.problem = null;
        await click("Réessayer");
        await settle();
        expect(button("Remplacer")!.hasAttribute("disabled")).toBe(false);
    });

    it("is for the owner and the Admins, from another branch that has versions", async () => {
        role = "Editor";
        const { view } = await open("/local/projects/p1?branch=ideas");
        expect(button("Remplacer le mix original")).toBeNull();
        view.unmount();
        role = "Admin";
        await open("/local/projects/p1?branch=ideas");
        expect(button("Remplacer le mix original")).toBeTruthy();
        await click("Variante : ideas");
        await click("Mix original Sur cet ordinateur");
        expect(button("Remplacer le mix original")).toBeNull();
    });
});

describe("deleting a branch", () => {
    const dialog = () => screen.getByRole("dialog");

    it("is for one main was replaced with too, and goes back to main", async () => {
        merged = { v2: "i1" };
        shown = { ...shown, files: [file(), file({ file: "/Music/Ideas.flp", name: "Ideas.flp", branchId: "ideas", versionId: "i1" })] };
        const { where } = await open("/local/projects/p1?branch=ideas");
        await click("Variante : ideas");
        expect(button("Supprimer la variante main")).toBeNull();
        await click("Supprimer la variante ideas");
        expect(within(dialog()).getByText(/^ideas et sa version disparaissent de StemHub, pour tes collaborateurs aussi/)).toBeTruthy();
        expect(within(dialog()).getByText("Ideas.flp reste où il est, dans Music. Sa prochaine sauvegarde commencera une nouvelle variante.")).toBeTruthy();
        expect(document.activeElement).toBe(button("Annuler"));
        doIt.mockResolvedValueOnce("Not now.");
        await click("Supprimer");
        expect(within(dialog()).getByRole("alert").textContent).toBe("Not now.");
        doIt.mockImplementationOnce(async () => {
            delete server.branches.ideas;
            return null;
        });
        await click("Supprimer");
        await settle();
        expect(doIt).toHaveBeenLastCalledWith({ type: "delete_branch", projectId: "p1", branchId: "ideas" });
        expect(where()).toBe("/local/projects/p1?branch=main");
        expect(screen.queryByRole("dialog")).toBeNull();
        await click("Variante : Mix original");
        expect(button(/^ideas/)).toBeNull();
    });

    it("is for the owner only, as on StemHub", async () => {
        role = "Admin";
        await open();
        await click("Variante : Mix original");
        expect(button(/^ideas/)).toBeTruthy();
        expect(button("Supprimer la variante ideas")).toBeNull();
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
        expect(within(row()).getByText("From the corner box")).toBeTruthy();
    });

    const type = (value: string) => act(async () => void fireEvent.change(screen.getByRole("textbox"), { target: { value } }));

    it("is added to a version without one", async () => {
        await open("/local/projects/p1?version=v1");
        expect(button("Ajouter")!.hasAttribute("disabled")).toBe(true);
        await type("  808 slide ");
        await click("Ajouter");
        expect(doIt).toHaveBeenLastCalledWith({ type: "set_message", versionId: "v1", message: "808 slide" });
        expect(within(detail()).queryByText("808 slide")).toBeNull();
        expect(screen.queryByRole("textbox")).toBeNull();
        expect(button(/V1.*808 slide/)).toBeTruthy();
    });

    it("is changed or removed, and stays as typed when it can't be", async () => {
        await open();
        await click("Modifier le message");
        await click("Enregistrer");
        expect(doIt).not.toHaveBeenCalled();
        await click("Modifier le message");
        doIt.mockResolvedValueOnce("Can't reach the StemHub server.");
        await type("Bass");
        await click("Enregistrer");
        expect(screen.getByRole("alert").textContent).toBe("Can't reach the StemHub server.");
        expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("Bass");
        fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
        await click("Modifier le message");
        await type("");
        await click("Enregistrer");
        expect(doIt).toHaveBeenLastCalledWith({ type: "set_message", versionId: "v2", message: null });
        expect(within(row()).getByRole("textbox", { name: "Message de V2" })).toBeTruthy();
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
        const field = screen.getByRole("textbox", { name: "Message de V3" }) as HTMLInputElement;
        expect(field.value).toBe("808 sl");
        expect(document.activeElement).toBe(field);
        expect(button(/^V4 de Mix original/)).toBeTruthy();
    });

    it("gives the keyboard back to Edit", async () => {
        await open();
        await click("Modifier le message");
        fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
        await settle();
        expect(document.activeElement).toBe(button("Modifier le message"));
        await click(/^V1 de Mix original/);
        act(() => screen.getByRole("textbox").focus());
        await type("Intro");
        await click("Ajouter");
        await settle();
        expect(document.activeElement).toBe(button("Modifier le message"));
    });

    it("keeps the keyboard in the list when a version is picked there", async () => {
        await open();
        const pick = async (name: RegExp) => {
            act(() => button(name)!.focus());
            await click(name);
            await settle();
        };
        await pick(/^V1 · /);
        expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Message de V1" }));
        await pick(/^V2 · /);
        expect(document.activeElement).toBe(button(/^V2 · /));
        await click(/^V1 de Mix original/);
        await settle();
        expect(document.activeElement).not.toBe(screen.getByRole("textbox", { name: "Message de V1" }));
    });

    it("isn't changed for someone else", async () => {
        await open("/local/projects/p1?version=i1");
        expect(within(detail()).getByText(/par Maya/)).toBeTruthy();
        expect(button("Modifier le message")).toBeNull();
        expect(screen.queryByRole("textbox")).toBeNull();
    });
});

describe("the history", () => {
    it("has the versions not sent yet, and keeps them until StemHub's answer has them", async () => {
        shown = { ...shown, waiting: [waits("v3")], files: [file({ versionId: "v3" })] };
        await open();
        expect(picked()).toEqual(["V3 de Mix original"]);
        expect(within(detail()).getByText(/Pas encore sur StemHub/)).toBeTruthy();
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
        expect(picked()).toEqual(["V3 de Mix original"]);
        await act(async () => answer());
        await waitFor(() => expect(within(detail()).getByText("Mixeur · 1 changement depuis V2")).toBeTruthy());
        expect(asked("/branches/main/")).toBe(before + 1);
    });

    it("doesn't offer to restore a version only a lost file has", async () => {
        shown = { ...shown, waiting: [waits("v3")], files: [file({ versionId: "v3", isThere: false })] };
        await open();
        expect(picked()).toEqual(["V3 de Mix original"]);
        expect(button("Restaurer cette version")).toBeNull();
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
        expect(await screen.findByText("1 variante · 4 versions · une par sauvegarde")).toBeTruthy();
    });

    it("asks again for the versions it couldn't get, and keeps the one sent meanwhile", async () => {
        shown = { ...shown, waiting: [waits("v3")], files: [file({ versionId: "v3" })] };
        await open();
        server.historyProblem = new ApiError(403, "Not now.");
        server.branches.main = [entry("v3", { message: "sent", ...compared("v2") }), ...server.branches.main!];
        shown = { ...shown, waiting: [] };
        await act(async () => change());
        await settle();
        expect(picked()).toEqual(["V3 de Mix original"]);
        expect(screen.getByText(/^Not now\./)).toBeTruthy();
        server.historyProblem = null;
        await act(async () => void fireEvent.focus(window));
        await settle();
        expect(within(row()).getByText("sent")).toBeTruthy();
        expect(screen.queryByText(/^Not now\./)).toBeNull();
    });

    it("forgets a version once it is discarded", async () => {
        shown = { ...shown, waiting: [waits("v3")], files: [file({ versionId: "v3" })] };
        await open();
        shown = { ...shown, waiting: [], files: [file({ isOther: true })] };
        await act(async () => change());
        await settle();
        expect(picked()).toEqual(["V2 de Mix original"]);
    });

    it("says why it isn't there, and tries again", async () => {
        server.problem = new ApiError(403, "You can't see this project.");
        await open();
        expect(screen.getByText("Impossible de charger l’historique")).toBeTruthy();
        expect(screen.getByText("You can't see this project.")).toBeTruthy();
        // What this computer knows is still there.
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Night Drive");
        expect(screen.getByText("Music")).toBeTruthy();
        server.problem = null;
        await click("Réessayer");
        expect(await screen.findByText(/1 variante/)).toBeTruthy();
    });

    it("tells of one branch that couldn't be loaded", async () => {
        server.historyProblem = new ApiError(403, "no");
        await open();
        expect(screen.getAllByText("Échec du chargement")).toHaveLength(2);
        expect(screen.getByText("1 variante · une par sauvegarde")).toBeTruthy();
        server.historyProblem = null;
        await click("Recharger Mix original");
        await settle();
        expect(picked()).toEqual(["V2 de Mix original"]);
    });

    it("shows the versions only this computer has, when the history isn't there", async () => {
        server.problem = new ApiError(403, "no");
        shown = { ...shown, waiting: [waits("w1", { message: "808" }), waits("w2"), waits("other", { projectId: "p2", message: "elsewhere" })] };
        await open();
        const list = within(screen.getByRole("region", { name: /pas encore sur StemHub/i }));
        expect(list.getAllByRole("listitem").map((item) => item.querySelector("p")!.textContent)).toEqual(["Sans message", "808"]);
        await click("Ajouter un message");
        fireEvent.change(screen.getByRole("textbox"), { target: { value: "snare" } });
        await click("Enregistrer");
        expect(doIt).toHaveBeenLastCalledWith({ type: "set_message", versionId: "w2", message: "snare" });
        await settle();
        expect(document.activeElement).toBe(button("Ajouter un message"));
        server.problem = null;
        await click("Réessayer");
        await settle();
        expect(screen.queryByRole("region", { name: /pas encore sur StemHub/i })).toBeNull();
    });

    it("keeps the message being written when the history comes back, or its version is sent", async () => {
        server.problem = new ApiError(403, "no");
        shown = { ...shown, waiting: [waits("w1")] };
        await open();
        await click("Ajouter un message");
        fireEvent.change(screen.getByRole("textbox"), { target: { value: "808 sli" } });
        shown = { ...shown, waiting: [] };
        await act(async () => change());
        // The history is asked for again by itself when a version is sent: it still fails.
        await settle();
        server.problem = null;
        await click("Réessayer");
        await settle();
        const field = () => within(screen.getByRole("region", { name: "Le message que tu écrivais" }));
        expect(field().getByRole<HTMLInputElement>("textbox").value).toBe("808 sli");
        await act(async () => void fireEvent.click(field().getByRole("button", { name: "Enregistrer" })));
        expect(doIt).toHaveBeenLastCalledWith({ type: "set_message", versionId: "w1", message: "808 sli" });
        expect(screen.queryByRole("region", { name: "Le message que tu écrivais" })).toBeNull();
    });

    it("leads to the branch its saves were meant for", async () => {
        shown = { ...shown, cards: [card({ state: { kind: "own_branch", name: "main", from: "ideas", fromId: "ideas" } })] };
        const { where, view } = await open();
        await click("Voir ideas");
        expect(where()).toBe("/local/projects/p1?branch=ideas");
        await click("Compris");
        expect(doIt).toHaveBeenLastCalledWith({ type: "seen_own_branch", projectId: "p1" });
        view.unmount();
        shown = { ...shown, cards: [card({ state: { kind: "own_branch", name: "main", from: "old", fromId: "deleted" } })] };
        await open();
        expect(button("Voir old")).toBeNull();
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
        expect(screen.getByText("Pas à jour")).toBeTruthy();
        expect(picked()).toEqual(["V2 de Mix original"]);
    });

    it("has nothing yet, or nothing on one branch", async () => {
        server.branches = { main: [] };
        const { view } = await open();
        // Only the history says so: which version the file holds isn't known.
        expect(screen.getAllByText("Pas encore de version")).toHaveLength(1);
        expect(button(/^Restaurer/)).toBeNull();
        view.unmount();
        server.branches = { main: [entry("v1")], ideas: [] };
        await open("/local/projects/p1?branch=ideas");
        expect(screen.getByText("Pas encore de version sur ideas.")).toBeTruthy();
    });

    it("shows the weeks too, and which branch is proposed", async () => {
        server.pullRequests = [{ status: "OPEN", source_branch_id: "ideas" }, { status: "MERGED", source_branch_id: "main" }];
        await open();
        expect(screen.getAllByText("Proposée")).toHaveLength(1);
        await act(async () => void fireEvent.click(screen.getByRole("radio", { name: "Semaines" })));
        expect(screen.getByText("CETTE SEM.")).toBeTruthy();
    });
});

describe("the projects beside", () => {
    it("lead to one another", async () => {
        const other = card({ id: "p2", projectId: "p2", name: "Old Beat", state: { kind: "missing", drive: null, folder: "~" } });
        shown = { ...shown, cards: [card({ id: "/x.flp", projectId: null, name: "Asked" }), card(), other, card({ id: "/copy.flp", name: "Copy" }), card({ id: "p3", projectId: "p3", name: "Quiet" })] };
        const { where } = await open("/local/projects/p1?version=v1");
        const links = within(screen.getByRole("navigation", { name: "Projets" })).getAllByRole("link");
        expect(links.map(({ textContent }) => textContent)).toEqual(["StemHub", "Night Drivev2 · à l’instant", "Old BeatFichier projet introuvable", "QuietÀ jour", "Tous les projets", "Réglages"]);
        expect(links.filter((link) => link.getAttribute("aria-current") === "page").map(({ textContent }) => textContent)).toEqual(["Night Drivev2 · à l’instant"]);
        await act(async () => void fireEvent.click(links[2]!));
        expect(where()).toBe("/local/projects/p2");
        await act(async () => void fireEvent.click(screen.getByText("Tous les projets")));
        expect(where()).toBe("/local");
    });

    it("wait for the app core", async () => {
        window.stemhub.projects.read = async () => null;
        await open();
        expect(screen.getByRole("status").textContent).toBe("Chargement du projet");
    });
});
