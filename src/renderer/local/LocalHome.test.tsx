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
const buttons = () => within(screen.getByRole("list", { name: "Sur cet ordinateur" })).queryAllByRole("button").map(({ textContent }) => textContent);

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
        expect(screen.getByRole("status").textContent).toBe("Recherche de tes projets");
        shown = { ...EMPTY, isChecked: false };
        await act(async () => change());
        expect(screen.getByText("0 projet")).toBeTruthy();
        expect(screen.getByRole("status").textContent).toBe("Recherche de tes projets");
        shown = EMPTY;
        await act(async () => change());
        expect(screen.getByText("Pas encore de projet ici")).toBeTruthy();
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
        expect(screen.getByText("1 projet")).toBeTruthy();
    });

    it("puts the last project saved on a screen, and leads to it", async () => {
        const version = { number: 16, savedAt: new Date(Date.now() - 2 * 60_000).toISOString() };
        await open({ cards: [card({ kind: "up_to_date" }, { version }), card({ kind: "up_to_date" }, { id: "p2", projectId: "p2", name: "Summer Tape", version })] });
        expect(screen.getAllByText(/^v16 enregistrée il y a 2/)).toHaveLength(1);
        expect(screen.getByText("Dernière sauvegarde")).toBeTruthy();
        expect(screen.getByText("À jour")).toBeTruthy();
        fireEvent.click(screen.getByRole("link", { name: "Night Drive" }));
        expect(screen.getByTestId("where").textContent).toBe("/local/projects/p1");
    });

    it("tells when StemHub can't be reached", async () => {
        await open({ problem: "Can't reach the StemHub server.", cards: [card({ kind: "unchecked" }, { version: { number: null, savedAt: new Date().toISOString() } })] });
        expect(screen.getByRole("status").textContent).toMatch(/Can't reach the StemHub server\. Tes sauvegardes ont quand même leurs versions/);
        expect(screen.getByText("Pas comparé avec StemHub")).toBeTruthy();
    });

    it("chooses the folders to follow", async () => {
        await open({ folders: [{ path: "/Docs/Projects", label: "~/Docs/Projects", dawName: "Some DAW", isOn: true, projectCount: 0 }, { path: "/Beats", label: "/Beats", dawName: null, isOn: true, projectCount: 0 }, { path: "/Off", label: "/Off", dawName: "Some DAW", isOn: false, projectCount: 0 }] });
        expect(within(screen.getByRole("list", { name: "Dossiers surveillés" })).getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual(["~/Docs/Projects", "/Beats"]);
        await click("Ne plus surveiller /Beats");
        expect(doIt).toHaveBeenLastCalledWith({ type: "remove_folder", path: "/Beats" });
        await click("Ne plus surveiller ~/Docs/Projects");
        expect(doIt).toHaveBeenLastCalledWith({ type: "remove_folder", path: "/Docs/Projects" });
        doIt.mockResolvedValueOnce("StemHub already follows this folder.");
        await click("Ajouter un dossier");
        expect((await screen.findByRole("alert")).textContent).toContain("already follows");
    });

    it("brings back the projects that are only on StemHub", async () => {
        const project = { projectId: "p9", name: "Club Edit", restoring: null };
        await open({ elsewhere: [project] });
        await click("Restaurer ici");
        expect(doIt).toHaveBeenLastCalledWith({ type: "restore", projectId: "p9" });
        shown = { ...EMPTY, elsewhere: [{ ...project, restoring: { done: 0, total: 0 } }] };
        await act(async () => change());
        expect(screen.getByText("Restauration")).toBeTruthy();
        shown = { ...EMPTY, elsewhere: [{ ...project, restoring: { done: 3, total: 9 } }] };
        await act(async () => change());
        expect(screen.getByText("Restauration : 3 sur 9")).toBeTruthy();
        await click("Annuler");
        expect(doIt).toHaveBeenLastCalledWith({ type: "cancel_restore", projectId: "p9" });
    });
});

describe("a project's card", () => {
    const FL = "Ouvrir dans FL Studio";
    it.each<[string, ProjectState, string[]]>([
        ["Restauration : 1 sur 4", { kind: "restoring", done: 1, total: 4 }, ["Annuler"]],
        ["Fichier projet introuvable", { kind: "missing", drive: "SSD Music", folder: "/x" }, ["Localiser", "Restaurer la dernière", "Retirer de la liste"]],
        ["C’est quel projet ?", { kind: "unsure", candidates }, ["Ajouter à Late Night", "Ajouter à Late Night (partagé avec toi)", "Un nouveau projet", "Pas maintenant"]],
        ["Version non envoyée", { kind: "refused", versionId: "v", problem: "Too big." }, ["Réessayer", "La supprimer"]],
        ["Envoyer aussi ces samples ?", { kind: "needs_approval", versionId: "v", samples: [] }, ["Les envoyer", "Supprimer cette version"]],
        ["Sauvegarde sans version", { kind: "not_saved", problem: "The disk is full." }, []],
        ["Envoi : 2 sur 5", { kind: "sending", versionId: "v", done: 2, total: 5 }, ["La supprimer"]],
        ["Pas encore sur StemHub", { kind: "waiting", problem: null }, []],
        ["Suivi arrêté", { kind: "stopped" }, ["Reprendre le suivi"]],
        ["Copie restaurée", { kind: "restored_copy" }, [FL]],
        ["Copie à écouter", { kind: "listen_only" }, ["Restaurer ici", FL]],
        ["N’est plus sur StemHub", { kind: "gone", unsent: 0, isFollowed: true }, ["En faire un nouveau projet", "Retirer de la liste", FL]],
        ["N’est plus sur StemHub", { kind: "gone", unsent: 0, isFollowed: false }, ["Retirer de la liste", FL]],
        ["Sur sa propre variante", { kind: "own_branch", name: "main 2", from: "main", fromId: "m" }, ["Compris", FL]],
        ["Variante supprimée", { kind: "branch_gone" }, [FL]],
        ["Pas encore de version", { kind: "empty" }, [FL]],
        ["Nouveau projet · envoyé", { kind: "new_project" }, ["Arrêter le suivi", FL]],
        ["Nouvelle version de Maya", { kind: "newer", author: "Maya", isMine: false }, ["Restaurer la dernière", FL]],
        ["Nouvelle version de quelqu’un d’autre", { kind: "newer", author: null, isMine: false }, ["Restaurer la dernière", FL]],
        ["Version plus récente sur StemHub", { kind: "newer", author: null, isMine: true }, ["Restaurer la dernière", FL]],
        ["À jour", { kind: "up_to_date" }, [FL]],
    ])("%s", async (label, state, expected) => {
        await open({ cards: [card(state)] });
        expect(screen.getByText(label)).toBeTruthy();
        expect(buttons()).toEqual(expected);
    });

    it("says it is being checked at first", async () => {
        await open({ isChecked: false, cards: [card({ kind: "unchecked" })] });
        expect(screen.getByText("Vérification")).toBeTruthy();
    });

    it("tells where the missing file was", async () => {
        await open({ cards: [card({ kind: "missing", drive: "SSD Music", folder: "/x" }), card({ kind: "missing", drive: null, folder: "~/Music" }, { id: "p2" })] });
        expect(screen.getByText("Était sur le disque « SSD Music », non branché.")).toBeTruthy();
        expect(screen.getByText("Il n’est plus dans ~/Music.")).toBeTruthy();
    });

    it("asks which project a file belongs to", async () => {
        const stranger = { id: "/Music/Late.flp", projectId: null, name: "Late", file: "/Music/Late.flp" };
        await open({ cards: [card({ kind: "unsure", candidates }, stranger), card({ kind: "unsure", candidates: [] }, { ...stranger, id: "/b.flp", file: "/b.flp", name: "B" })] });
        expect(screen.queryAllByRole("link").map(({ textContent }) => textContent)).toEqual([]);
        await click("Ajouter à Late Night");
        expect(doIt).toHaveBeenLastCalledWith({ type: "answer", file: "/Music/Late.flp", projectId: "p7" });
        expect(screen.getByText("Il a été sauvegardé pendant que StemHub était fermé.")).toBeTruthy();
    });

    it("lists every sample the user agrees to upload", async () => {
        const samples = ["a", "b", "c", "d", "e"].map((name) => ({ name, source: `/Packs/${name}.wav` }));
        await open({ cards: [card({ kind: "needs_approval", versionId: "v", samples }, { missingSamples: ["kick.wav"] })] });
        const [outside, missing] = screen.getAllByRole("list", { name: "Samples" });
        expect(within(outside!).getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual(samples.map(({ source }) => source));
        // A long list scrolls, with the keyboard too.
        expect([outside!.tabIndex, missing!.tabIndex]).toEqual([0, -1]);
        expect(screen.getByText("Il manque peut-être un sample :")).toBeTruthy();
    });

    it("discards a version only once that is confirmed", async () => {
        await open({ cards: [card({ kind: "refused", versionId: "v3", problem: "Too big." })] });
        await click("La supprimer");
        expect(within(screen.getByRole("dialog")).getByText(/tu ne pourras pas la récupérer/)).toBeTruthy();
        await click("La garder");
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(doIt).not.toHaveBeenCalled();
        await click("La supprimer");
        await click("Supprimer");
        expect(doIt).toHaveBeenCalledExactlyOnceWith({ type: "discard", versionId: "v3" });
    });

    it("takes a project off the list, at once when only its file is gone", async () => {
        const view = await open({ cards: [card({ kind: "missing", drive: null, folder: "~/Music" })] });
        await click("Retirer de la liste");
        expect(doIt).toHaveBeenCalledExactlyOnceWith({ type: "remove_project", projectId: "p1", unsent: 0 });
        view.unmount();
        doIt.mockClear();
        await open({ cards: [card({ kind: "gone", unsent: 1, isFollowed: true })] });
        await click("Retirer de la liste");
        expect(within(screen.getByRole("dialog")).getByText(/Tes fichiers restent sur cet ordinateur.*elle sera supprimée/)).toBeTruthy();
        expect(doIt).not.toHaveBeenCalled();
        await click("Retirer");
        expect(doIt).toHaveBeenCalledExactlyOnceWith({ type: "remove_project", projectId: "p1", unsent: 1 });
    });

    it("asks before taking off the list a project whose drive isn't plugged in", async () => {
        await open({ cards: [card({ kind: "missing", drive: "SSD Music", folder: "/x" })] });
        await click("Retirer de la liste");
        expect(within(screen.getByRole("dialog")).getByText(/encore sur le disque « SSD Music »/)).toBeTruthy();
        expect(doIt).not.toHaveBeenCalled();
        await click("Retirer");
        expect(doIt).toHaveBeenCalledExactlyOnceWith({ type: "remove_project", projectId: "p1", unsent: 0 });
    });

    it("makes a new project from one that is gone, telling first what is lost", async () => {
        const view = await open({ cards: [card({ kind: "gone", unsent: 0, isFollowed: true })] });
        await click("En faire un nouveau projet");
        expect(doIt).toHaveBeenCalledExactlyOnceWith({ type: "new_project", file: "/Music/Song.flp", unsent: 0 });
        view.unmount();
        doIt.mockClear();
        await open({ cards: [card({ kind: "gone", unsent: 2, isFollowed: true })] });
        expect(screen.getByText(/Tes 2 dernières versions n’ont pas pu être envoyées/)).toBeTruthy();
        await click("En faire un nouveau projet");
        expect(within(screen.getByRole("dialog")).getByText(/Les 2 versions qui n’ont pas pu être envoyées.* supprimées/)).toBeTruthy();
        expect(doIt).not.toHaveBeenCalled();
        await click("Créer le projet");
        expect(doIt).toHaveBeenCalledExactlyOnceWith({ type: "new_project", file: "/Music/Song.flp", unsent: 2 });
    });
});
