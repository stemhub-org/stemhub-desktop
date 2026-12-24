import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ToastProvider";
import type { LocalProjects } from "../../shared/projects";
import type { StemhubBridge } from "../../shared/bridge";
import type { AppSettings } from "../../shared/settings";
import { LocalSettings } from "./LocalSettings";

const PROJECTS: LocalProjects = { cards: [], elsewhere: [], files: [], waiting: [], messages: {}, folders: [{ path: "/a", label: "~/Projects", dawName: "Some DAW", isOn: true, projectCount: 2 }], isChecked: true, problem: null };
const SETTINGS: AppSettings = { afterSave: "box", opensAtLogin: false, isSetUp: true, appVersion: "1.2.3" };

let told: (settings: AppSettings) => void;
const change = vi.fn();
const showLog = vi.fn();
const stop = vi.fn();
const doIt = vi.fn(async () => null);
async function open(read: () => Promise<AppSettings | null> = async () => SETTINGS) {
    window.stemhub.settings = { read, change, showLog, onChange: (listener) => ((told = listener), stop) };
    window.stemhub.projects = { ...window.stemhub.projects, act: doIt, read: async () => PROJECTS };
    const view = render(<ToastProvider><MemoryRouter initialEntries={["/local/settings"]}><LocalSettings /></MemoryRouter></ToastProvider>);
    await act(async () => undefined);
    return view;
}
const picked = () => screen.getAllByRole<HTMLInputElement>("radio").filter(({ checked }) => checked).map((radio) => radio.closest("label")!.textContent);

beforeEach(() => vi.clearAllMocks());

it("shows what this computer does, and changes it", async () => {
    const view = await open();
    expect(screen.getByRole("link", { name: "Réglages" }).getAttribute("aria-current")).toBe("page");
    expect(within(screen.getByRole("main")).getByText("~/Projects")).toBeTruthy();
    expect(screen.getByText("Tu as StemHub 1.2.3.")).toBeTruthy();
    expect(picked()).toEqual([expect.stringContaining("Afficher la fenêtre")]);
    fireEvent.click(screen.getByRole("radio", { name: /Demander un message/ }));
    expect(change).toHaveBeenLastCalledWith({ afterSave: "ask" });
    act(() => told({ ...SETTINGS, afterSave: "ask" }));
    expect(picked()).toEqual([expect.stringContaining("Demander un message")]);
    fireEvent.click(screen.getByRole("switch", { name: "Ouvrir StemHub au démarrage de l’ordinateur" }));
    expect(change).toHaveBeenLastCalledWith({ opensAtLogin: true });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Ajouter un dossier" })));
    expect(doIt).toHaveBeenCalledExactlyOnceWith({ type: "add_folder" });
    view.unmount();
    expect(stop).toHaveBeenCalledOnce();
});

it("shows the log to send", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Afficher le journal" }));
    expect(showLog).toHaveBeenCalledOnce();
});

it("looks for a new version, and installs it", async () => {
    await open();
    let tell: Parameters<StemhubBridge["updates"]["onChange"]>[0] = () => undefined;
    vi.mocked(window.stemhub.updates.onChange).mock.calls.forEach(([listener]) => (tell = listener));
    vi.mocked(window.stemhub.updates.check).mockResolvedValueOnce("StemHub is up to date.");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Chercher une mise à jour" })));
    expect(screen.getByText("StemHub is up to date.")).toBeTruthy();
    act(() => tell({ version: "2.0.0", isReady: false }));
    expect(screen.queryByText("StemHub is up to date.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Télécharger" }));
    act(() => tell({ version: "2.0.0", isReady: true }));
    expect(screen.getByText(/2\.0\.0 est prêt/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Redémarrer et installer" }));
    expect(window.stemhub.updates.install).toHaveBeenCalledTimes(2);
});

it("leads to the account's own, on the website", async () => {
    await open();
    expect(screen.getByRole("link", { name: "Réglages du compte" }).getAttribute("href")).toBe("/dashboard/settings");
});

it("hides what can't be chosen here", async () => {
    await open(async () => ({ ...SETTINGS, opensAtLogin: null }));
    expect(screen.queryByRole("switch")).toBeNull();
});

it("keeps what was told while it asked", async () => {
    let answer: (settings: AppSettings) => void = () => undefined;
    await open(() => new Promise((resolve) => (answer = resolve)));
    expect(screen.getByRole("status").textContent).toBe("Chargement des réglages");
    act(() => told({ ...SETTINGS, afterSave: "nothing" }));
    await act(async () => answer(SETTINGS));
    expect(picked()).toEqual([expect.stringContaining("Rien")]);
});
