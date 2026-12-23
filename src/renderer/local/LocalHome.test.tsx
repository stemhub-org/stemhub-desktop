import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ToastProvider";
import type { LocalProjects, ProjectAction, ProjectCard, ProjectState } from "../../shared/projects";
import { LocalHome } from "./LocalHome";

const EMPTY: LocalProjects = { cards: [], elsewhere: [], files: [], waiting: [], messages: {}, folders: [], isChecked: true, problem: null };
const card = (state: ProjectState, more: Partial<ProjectCard> = {}): ProjectCard => ({ id: "p1", projectId: "p1", name: "Night Drive", file: "/Music/Song.flp", dawName: "FL Studio", state, version: null, missingSamples: [], ...more });
const candidates = [{ projectId: "p7", projectName: "Late Night", isShared: false }, { projectId: "p8", projectName: "Late Night", isShared: true }];

let shown: LocalProjects | null;
let change: () => void;
const stop = vi.fn();
const doIt = vi.fn<(action: ProjectAction) => Promise<string | null>>();
const refresh = vi.fn();
const read = vi.fn(async () => shown);

const Where = () => <p data-testid="where">{useLocation().pathname + useLocation().search}</p>;
async function open(projects: Partial<LocalProjects> | null) {
    shown = projects && { ...EMPTY, ...projects };
    const view = render(
        <ToastProvider>
            <MemoryRouter initialEntries={["/local"]}>
                <Routes>
                    <Route path="/local" element={<LocalHome />} />
                    <Route path="*" element={<Where />} />
                </Routes>
            </MemoryRouter>
        </ToastProvider>,
    );
    await act(async () => undefined);
    return view;
}
const click = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const buttons = () => within(screen.getByRole("list", { name: "On this computer" })).queryAllByRole("button").map(({ textContent }) => textContent);

beforeEach(() => {
    vi.clearAllMocks();
    doIt.mockResolvedValue(null);
    window.stemhub.projects = { planRestore: vi.fn(), found: vi.fn(),
        read,
        refresh,
        act: doIt,
        onChange: (listener) => {
            change = listener;
            return stop;
        },
    };
});

describe("the Local home", () => {
    it("waits for the app core, then for StemHub", async () => {
        await open(null);
        expect(screen.getByRole("status").textContent).toBe("Looking for your projects");
        shown = { ...EMPTY, isChecked: false };
        await act(async () => change());
        expect(screen.getByText("0 projects")).toBeTruthy();
        expect(screen.getByRole("status").textContent).toBe("Looking for your projects");
        shown = EMPTY;
        await act(async () => change());
        expect(screen.getByText("No project here yet")).toBeTruthy();
    });

    it("asks what is new when it opens, when the window comes back, and regularly", async () => {
        vi.useFakeTimers();
        const view = await open({});
        expect(refresh).toHaveBeenCalledOnce();
        fireEvent.focus(window);
        fireEvent(window, new Event("online"));
        await vi.advanceTimersByTimeAsync(60_000);
        expect(refresh).toHaveBeenCalledTimes(4);
        view.unmount();
        expect(stop).toHaveBeenCalledOnce();
        fireEvent.focus(window);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(refresh).toHaveBeenCalledTimes(4);
        vi.useRealTimers();
    });

    it("reads again for what changed meanwhile, one at a time", async () => {
        await open({});
        let answer: (value: LocalProjects) => void = () => undefined;
        read.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
        const before = read.mock.calls.length;
        for (let times = 0; times < 3; times += 1) await act(async () => change());
        expect(read.mock.calls.length).toBe(before + 1);
        shown = { ...EMPTY, cards: [card({ kind: "up_to_date" })] };
        await act(async () => answer(EMPTY));
        expect(read.mock.calls.length).toBe(before + 2);
        expect(screen.getByText("1 project")).toBeTruthy();
    });

    it("puts the last project saved on a screen, and leads to it", async () => {
        const version = { number: 16, savedAt: new Date(Date.now() - 2 * 60_000).toISOString() };
        await open({ cards: [card({ kind: "up_to_date" }, { version }), card({ kind: "up_to_date" }, { id: "p2", projectId: "p2", name: "Summer Tape", version })] });
        expect(screen.getAllByText("v16 saved 2m ago")).toHaveLength(1);
        expect(screen.getByText("Last saved")).toBeTruthy();
        expect(screen.getByText("Up to date")).toBeTruthy();
        fireEvent.click(screen.getByRole("link", { name: "Night Drive" }));
        expect(screen.getByTestId("where").textContent).toBe("/local/projects/p1");
    });

    it("tells when StemHub can't be reached", async () => {
        await open({ problem: "Can't reach the StemHub server.", cards: [card({ kind: "unchecked" }, { version: { number: null, savedAt: new Date().toISOString() } })] });
        expect(screen.getByRole("status").textContent).toMatch(/Can't reach the StemHub server\. Your saves still get versions/);
        expect(screen.getByText("Not compared with StemHub")).toBeTruthy();
    });

    it("chooses the folders to follow", async () => {
        await open({ folders: [{ path: "/Docs/Projects", label: "~/Docs/Projects", dawName: "Some DAW", isOn: true, projectCount: 0 }, { path: "/Beats", label: "/Beats", dawName: null, isOn: true, projectCount: 0 }, { path: "/Off", label: "/Off", dawName: "Some DAW", isOn: false, projectCount: 0 }] });
        expect(within(screen.getByRole("list", { name: "Folders" })).getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual(["~/Docs/Projects", "/Beats"]);
        await click("Stop following /Beats");
        expect(doIt).toHaveBeenLastCalledWith({ type: "remove_folder", path: "/Beats" });
        await click("Stop following ~/Docs/Projects");
        expect(doIt).toHaveBeenLastCalledWith({ type: "remove_folder", path: "/Docs/Projects" });
        doIt.mockResolvedValueOnce("StemHub already follows this folder.");
        await click("Add folder");
        expect((await screen.findByRole("alert")).textContent).toContain("already follows");
    });

    it("brings back the projects that are only on StemHub", async () => {
        const project = { projectId: "p9", name: "Club Edit", restoring: null };
        await open({ elsewhere: [project] });
        await click("Restore to this computer");
        expect(doIt).toHaveBeenLastCalledWith({ type: "restore", projectId: "p9" });
        shown = { ...EMPTY, elsewhere: [{ ...project, restoring: { done: 0, total: 0 } }] };
        await act(async () => change());
        expect(screen.getByText("Restoring")).toBeTruthy();
        shown = { ...EMPTY, elsewhere: [{ ...project, restoring: { done: 3, total: 9 } }] };
        await act(async () => change());
        expect(screen.getByText("Restoring 3 of 9")).toBeTruthy();
        await click("Cancel");
        expect(doIt).toHaveBeenLastCalledWith({ type: "cancel_restore", projectId: "p9" });
    });
});

describe("a project's card", () => {
    const FL = "Open in FL Studio";
    it.each<[string, ProjectState, string[]]>([
        ["Restoring 1 of 4", { kind: "restoring", done: 1, total: 4 }, ["Cancel"]],
        ["Project file missing", { kind: "missing", drive: "SSD Music", folder: "/x" }, ["Locate file", "Restore latest"]],
        ["Which project is this?", { kind: "unsure", candidates }, ["Add to Late Night", "Add to Late Night (shared with you)", "A new project", "Not now"]],
        ["Version not sent", { kind: "refused", versionId: "v", problem: "Too big." }, ["Try again", "Discard it"]],
        ["Upload these samples too?", { kind: "needs_approval", versionId: "v", samples: [] }, ["Upload them", "Discard this version"]],
        ["Save not versioned", { kind: "not_saved", problem: "The disk is full." }, []],
        ["Uploading 2 of 5", { kind: "sending", versionId: "v", done: 2, total: 5 }, ["Discard it"]],
        ["Not on StemHub yet", { kind: "waiting", problem: null }, []],
        ["Versioning stopped", { kind: "stopped" }, ["Start again"]],
        ["Restored copy", { kind: "restored_copy" }, [FL]],
        ["Copy to listen to", { kind: "listen_only" }, ["Restore to this computer", FL]],
        ["No longer on StemHub", { kind: "gone", unsent: 0 }, ["Make it a new project", FL]],
        ["On a branch of its own", { kind: "own_branch", name: "main 2", from: "main", fromId: "m" }, ["Got it", FL]],
        ["Branch deleted", { kind: "branch_gone" }, [FL]],
        ["No version yet", { kind: "empty" }, [FL]],
        ["New project · Uploaded", { kind: "new_project" }, ["Stop versioning", FL]],
        ["New version from Maya", { kind: "newer", author: "Maya", isMine: false }, ["Restore to this computer", FL]],
        ["New version from someone else", { kind: "newer", author: null, isMine: false }, ["Restore to this computer", FL]],
        ["Newer version on StemHub", { kind: "newer", author: null, isMine: true }, ["Restore to this computer", FL]],
        ["Up to date", { kind: "up_to_date" }, [FL]],
    ])("%s", async (label, state, expected) => {
        await open({ cards: [card(state)] });
        expect(screen.getByText(label)).toBeTruthy();
        expect(buttons()).toEqual(expected);
    });

    it("says it is being checked at first", async () => {
        await open({ isChecked: false, cards: [card({ kind: "unchecked" })] });
        expect(screen.getByText("Checking")).toBeTruthy();
    });

    it("tells where the missing file was", async () => {
        await open({ cards: [card({ kind: "missing", drive: "SSD Music", folder: "/x" }), card({ kind: "missing", drive: null, folder: "~/Music" }, { id: "p2" })] });
        expect(screen.getByText('Was on the drive "SSD Music", not plugged in.')).toBeTruthy();
        expect(screen.getByText("It isn't in ~/Music any more.")).toBeTruthy();
    });

    it("asks which project a file belongs to", async () => {
        const stranger = { id: "/Music/Late.flp", projectId: null, name: "Late", file: "/Music/Late.flp" };
        await open({ cards: [card({ kind: "unsure", candidates }, stranger), card({ kind: "unsure", candidates: [] }, { ...stranger, id: "/b.flp", file: "/b.flp", name: "B" })] });
        expect(screen.getAllByRole("link").map(({ textContent }) => textContent)).toEqual(["Settings"]);
        await click("Add to Late Night");
        expect(doIt).toHaveBeenLastCalledWith({ type: "answer", file: "/Music/Late.flp", projectId: "p7" });
        expect(screen.getByText("It was saved while StemHub was closed.")).toBeTruthy();
    });

    it("lists every sample the user agrees to upload", async () => {
        const samples = ["a", "b", "c", "d", "e"].map((name) => ({ name, source: `/Packs/${name}.wav` }));
        await open({ cards: [card({ kind: "needs_approval", versionId: "v", samples }, { missingSamples: ["kick.wav"] })] });
        const [outside, missing] = screen.getAllByRole("list", { name: "Samples" });
        expect(within(outside!).getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual(samples.map(({ source }) => source));
        // A long list scrolls, with the keyboard too.
        expect([outside!.tabIndex, missing!.tabIndex]).toEqual([0, -1]);
        expect(screen.getByText("A sample may be missing:")).toBeTruthy();
    });

    it("discards a version only once that is confirmed", async () => {
        await open({ cards: [card({ kind: "refused", versionId: "v3", problem: "Too big." })] });
        await click("Discard it");
        expect(within(screen.getByRole("dialog")).getByText(/can't be brought back/)).toBeTruthy();
        await click("Keep it");
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(doIt).not.toHaveBeenCalled();
        await click("Discard it");
        await click("Discard");
        expect(doIt).toHaveBeenCalledExactlyOnceWith({ type: "discard", versionId: "v3" });
    });

    it("makes a new project from one that is gone, telling first what is lost", async () => {
        const view = await open({ cards: [card({ kind: "gone", unsent: 0 })] });
        await click("Make it a new project");
        expect(doIt).toHaveBeenCalledExactlyOnceWith({ type: "new_project", file: "/Music/Song.flp", unsent: 0 });
        view.unmount();
        doIt.mockClear();
        await open({ cards: [card({ kind: "gone", unsent: 2 })] });
        expect(screen.getByText(/Your last 2 versions couldn't be sent/)).toBeTruthy();
        await click("Make it a new project");
        expect(within(screen.getByRole("dialog")).getByText(/The 2 versions that couldn't be sent.* discarded/)).toBeTruthy();
        expect(doIt).not.toHaveBeenCalled();
        await click("Make it");
        expect(doIt).toHaveBeenCalledExactlyOnceWith({ type: "new_project", file: "/Music/Song.flp", unsent: 2 });
    });
});
