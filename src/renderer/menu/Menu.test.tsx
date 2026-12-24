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
        expect(screen.getByText("Auto activé")).toBeTruthy();
        expect(screen.getByText("Dernière sauvegarde dans Some DAW")).toBeTruthy();
        expect(screen.getByText("v16 enregistrée automatiquement")).toBeTruthy();
        expect(screen.getByText("16:42")).toBeTruthy();
        click("Ajouter un message à v16");
        expect(bridge.writeMessage).toHaveBeenCalledOnce();
        act(() => change({ ...STATE, lastSave: { ...V16, number: null, message: "808", isSent: false } }));
        expect(screen.getByText("Version enregistrée sur cet ordinateur")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Modifier le message de cette version" })).toBeTruthy();
    });

    it("tells what is late, and why", async () => {
        await open({ lastSave: null, waiting: { count: 1, problem: "Can't reach StemHub." }, notSaved: [{ fileName: "Song", problem: "Can't be read." }] });
        expect(screen.getByText(/Sauvegarde un projet dans ton logiciel/)).toBeTruthy();
        expect(screen.getByText("1 version en attente d’envoi. Can't reach StemHub.")).toBeTruthy();
        expect(screen.getByText("Song n’a pas encore de version. Can't be read.")).toBeTruthy();
        act(() => change({ ...STATE, waiting: { count: 3, problem: null }, refused: { count: 1, problem: "Too big." } }));
        expect(screen.getByText(/3 versions en attente/)).toBeTruthy();
        expect(screen.getByText("1 version non envoyée, gardée sur cet ordinateur. Too big.")).toBeTruthy();
        act(() => change({ ...STATE, refused: { count: 2, problem: null } }));
        expect(screen.getByText(/2 versions non envoyées.*en dehors du dossier/)).toBeTruthy();
    });

    it("pauses, and says until when", async () => {
        await open();
        click(/Mettre en pause/, "switch");
        expect(bridge.pause).toHaveBeenLastCalledWith(true);
        act(() => change({ ...STATE, pausedUntil: PAUSE_END }));
        expect(screen.getByText("En pause jusqu’à 17:42")).toBeTruthy();
        expect(screen.getByRole("switch", { name: /pause/ }).getAttribute("aria-checked")).toBe("true");
        click(/Mettre en pause/, "switch");
        expect(bridge.pause).toHaveBeenLastCalledWith(false);
    });

    it("opens with the computer, where that can be chosen", async () => {
        await open();
        click(/démarrage/, "switch");
        expect(bridge.openAtLogin).toHaveBeenCalledExactlyOnceWith(true);
        act(() => change({ ...STATE, opensAtLogin: null }));
        expect(screen.queryByRole("switch", { name: /démarrage/ })).toBeNull();
    });

    it("leads to the app, its settings, and what the others did", async () => {
        await open({ activity: [ITEM] });
        click("Ouvrir StemHub");
        click("Réglages");
        expect(screen.getByText("Late Night · à l’instant")).toBeTruthy();
        click(/maya a enregistré/);
        expect(bridge.open.mock.calls).toEqual([[{ page: "home" }], [{ page: "settings" }], [{ page: "project", projectId: "late" }]]);
        click("Quitter StemHub");
        expect(bridge.quit).toHaveBeenCalledOnce();
        fireEvent.keyDown(window, { key: "a" });
        expect(bridge.close).not.toHaveBeenCalled();
        fireEvent.keyDown(window, { key: "Escape" });
        expect(bridge.close).toHaveBeenCalledOnce();
    });

    it("restores a version someone saved", async () => {
        await open({ activity: [ITEM] });
        expect(screen.queryByRole("button", { name: /^Restaurer/ })).toBeNull();
        act(() => change({ ...STATE, activity: [{ ...ITEM, item: { ...ITEM.item, version: { id: "v4", message: null } } }] as never }));
        click("Restaurer la version enregistrée par maya dans Late Night");
        expect(bridge.open).toHaveBeenCalledExactlyOnceWith({ page: "restore", projectId: "late", versionId: "v4" });
    });

    it("asks to sign in, and shows nothing of anyone", async () => {
        await open({ isSignedIn: false, activity: [ITEM] });
        expect(screen.getByText("Connexion requise")).toBeTruthy();
        expect(screen.queryByText("Activité")).toBeNull();
        expect(screen.queryByText("Night Drive")).toBeNull();
        click("Se connecter");
        expect(bridge.open).toHaveBeenCalledExactlyOnceWith({ page: "home" });
    });
});

it("offers the app's new version", async () => {
    await open({ update: { version: "2.0.0", isReady: true } });
    fireEvent.click(screen.getByRole("button", { name: "Redémarrer pour installer 2.0.0" }));
    expect(bridge.installUpdate).toHaveBeenCalledOnce();
    act(() => change({ ...STATE, update: { version: "2.0.0", isReady: false } }));
    expect(screen.getByRole("button", { name: "Télécharger StemHub 2.0.0" })).toBeTruthy();
});
