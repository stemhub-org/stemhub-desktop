import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SavedVersion } from "../../shared/saveBox";
import { SaveBox } from "./SaveBox";

const V16: SavedVersion = { versionId: "a", projectName: "Night Drive", number: 16, ownBranch: null, message: null, asked: null };
let show: (version: SavedVersion) => void;
const addMessage = vi.fn<(id: string, message: string) => Promise<string | null>>();
const close = vi.fn();
const resize = vi.fn();

const open = async (version: SavedVersion | null = V16) => {
    window.saveBox = {
        read: async () => version,
        onShow: (listener) => {
            show = listener;
            return vi.fn();
        },
        addMessage,
        resize,
        close,
    };
    await act(async () => void render(<SaveBox />));
};
const field = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Message" });
const write = (text: string) => {
    act(() => field().focus());
    fireEvent.change(field(), { target: { value: text } });
};
const submit = () => act(async () => void fireEvent.submit(field().closest("form")!));
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("ResizeObserver", class {
        constructor(private readonly tell: () => void) {}
        observe() {
            this.tell();
        }
        disconnect() {}
    });
    addMessage.mockReset().mockResolvedValue(null);
    close.mockReset();
    resize.mockReset();
});
afterEach(() => void vi.useRealTimers());

describe("the corner box's page", () => {
    it("says what was saved, and goes away by itself", async () => {
        await open();
        expect(screen.getByText("Enregistré : v16 · Night Drive")).toBeTruthy();
        expect(resize).toHaveBeenCalled();
        // The DAW keeps the keyboard.
        expect(document.activeElement).toBe(document.body);
        expect(screen.queryByRole("button", { name: /Ajouter/ })).toBeNull();
        // The name React listens to where animations don't exist, as in jsdom.
        fireEvent(screen.getByTestId("time"), new Event("webkitAnimationEnd", { bubbles: true }));
        expect(close).not.toHaveBeenCalled();
        await pass(200);
        expect(close).toHaveBeenCalledExactlyOnceWith("a");
    });

    it("shows nothing without a version, nor a number it doesn't know", async () => {
        await open(null);
        expect(document.body.textContent).toBe("");
        act(() => show({ ...V16, number: null }));
        expect(screen.getByText("Enregistré · Night Drive")).toBeTruthy();
        act(() => show(V16));
        expect(screen.getByText("Enregistré : v16 · Night Drive")).toBeTruthy();
    });

    it("stays while the user writes, then adds the message and goes", async () => {
        await open();
        fireEvent.click(screen.getByText(/Enregistré : /));
        expect(document.activeElement).toBe(field());
        expect(screen.queryByTestId("time")).toBeNull();
        write(" 808 slide ");
        act(() => field().blur());
        expect(screen.queryByTestId("time")).toBeNull();
        await submit();
        expect(addMessage).toHaveBeenCalledExactlyOnceWith("a", "808 slide");
        expect(screen.getByRole("status").textContent).toBe("Message ajouté à v16");
        await pass(1_900);
        expect(close).not.toHaveBeenCalled();
        await pass(100);
        await pass(200);
        expect(close).toHaveBeenCalledExactlyOnceWith("a");
    });

    it("counts again when the user leaves without writing", async () => {
        await open();
        act(() => field().focus());
        expect(screen.getByRole("button", { name: /Ajouter/ })).toBeTruthy();
        fireEvent.blur(field(), { relatedTarget: screen.getByRole("button", { name: /Ajouter/ }) });
        expect(screen.queryByTestId("time")).toBeNull();
        act(() => field().blur());
        expect(screen.getByTestId("time")).toBeTruthy();
    });

    it.each([
        ["Escape", () => fireEvent.keyDown(field(), { key: "Escape" })],
        ["the close button", () => fireEvent.click(screen.getByRole("button", { name: "Fermer" }))],
        ["Enter without a message", () => fireEvent.submit(field().closest("form")!)],
    ])("closes with %s", async (_name, leave) => {
        await open();
        act(() => field().focus());
        fireEvent.keyDown(field(), { key: "a" });
        leave();
        await pass(200);
        expect(close).toHaveBeenCalledExactlyOnceWith("a");
        expect(addMessage).not.toHaveBeenCalled();
    });

    it("keeps the text when the message can't be added", async () => {
        addMessage.mockResolvedValueOnce("Can't reach StemHub.");
        await open();
        write("808 slide");
        await submit();
        expect(screen.getByRole("alert").textContent).toBe("Message pas ajouté à v16. Can't reach StemHub.");
        expect(field().value).toBe("808 slide");
        await submit();
        expect(screen.getByRole("status")).toBeTruthy();
    });

    it("keeps the text for the next version when another save comes, even while closing", async () => {
        await open();
        write("808 slide");
        fireEvent.keyDown(field(), { key: "Escape" });
        act(() => show({ ...V16, versionId: "b", number: 17 }));
        await pass(1_000);
        expect(close).not.toHaveBeenCalled();
        await submit();
        expect(addMessage).toHaveBeenCalledExactlyOnceWith("b", "808 slide");
    });

    it.each([
        ["added", null, "", undefined],
        ["refused", "Try again.", "for v16", "Message pas ajouté à v16. Try again."],
    ])("doesn't mix up two versions when a save comes while a message is being sent, then %s", async (_name, answer, text, error) => {
        const adding = Promise.withResolvers<string | null>();
        addMessage.mockReturnValueOnce(adding.promise);
        await open();
        write("for v16");
        await submit();
        await submit();
        expect(addMessage).toHaveBeenCalledOnce();
        act(() => show({ ...V16, versionId: "b", number: 17 }));
        expect(screen.getByText("Enregistré : v16 · Night Drive")).toBeTruthy();
        await act(async () => adding.resolve(answer));
        expect(screen.getByText("Enregistré : v17 · Night Drive")).toBeTruthy();
        expect(field().value).toBe(text);
        expect(screen.queryByRole("alert")?.textContent).toBe(error);
        expect(screen.queryByRole("status")).toBeNull();
    });

    it("waits with the message to change, when the user asked for it", async () => {
        await open({ ...V16, message: "808", asked: 1 });
        expect(document.activeElement).toBe(field());
        expect(field().value).toBe("808");
        expect(screen.queryByTestId("time")).toBeNull();
        write("");
        await submit();
        expect(addMessage).toHaveBeenCalledExactlyOnceWith("a", "");
        expect(screen.getByRole("status").textContent).toBe("Message retiré de v16");
        // Asked again before the box is gone.
        act(() => show({ ...V16, asked: 2 }));
        await pass(3_000);
        expect(close).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(field());
    });

    it("sends nothing when the message is left as it was, nor gives it to the next version", async () => {
        await open({ ...V16, message: "808", asked: 1 });
        act(() => show({ ...V16, versionId: "b", number: 17 }));
        expect(field().value).toBe("");
        act(() => show({ ...V16, versionId: "b", number: 17, message: "snare", asked: 1 }));
        await submit();
        await pass(200);
        expect(addMessage).not.toHaveBeenCalled();
        expect(close).toHaveBeenCalledExactlyOnceWith("b");
    });

    it("is there while the version is being made, and only counts its time after", async () => {
        const saving = { ...V16, number: null, isSaving: true };
        await open(saving);
        expect(screen.getByText("Enregistrement… · Night Drive")).toBeTruthy();
        const box = () => screen.getByTestId("time").closest(".save-box")!;
        expect(box().classList).toContain("save-box-held");
        act(() => show(V16));
        expect(screen.getByText("Enregistré : v16 · Night Drive")).toBeTruthy();
        expect(box().classList).not.toContain("save-box-held");
    });

    it("keeps what is being written when the version gets there, or adds it then", async () => {
        const adding = Promise.withResolvers<string | null>();
        addMessage.mockReturnValueOnce(adding.promise);
        await open({ ...V16, number: null, isSaving: true });
        write("808 slide");
        await submit();
        expect(screen.getByText("Enregistrement… · Night Drive")).toBeTruthy();
        act(() => show(V16));
        await act(async () => adding.resolve(null));
        expect(screen.getByRole("status").textContent).toBe("Message ajouté à v16");
        act(() => show({ ...V16, versionId: "b", number: null, isSaving: true }));
        write("snare");
        act(() => show({ ...V16, versionId: "b", number: 17 }));
        expect(field().value).toBe("snare");
        expect(document.activeElement).toBe(field());
    });

    it("tells why there is no version, and keeps the text", async () => {
        await open({ ...V16, isSaving: true });
        act(() => show({ ...V16, isSaving: false, problem: "Fichier illisible." }));
        expect(screen.getByText("Pas enregistré · Night Drive")).toBeTruthy();
        expect(screen.getByRole("alert").textContent).toBe("Fichier illisible.");
        expect(screen.queryByRole("textbox")).toBeNull();
        act(() => show({ ...V16, versionId: "b", isSaving: true }));
        write("808 slide");
        act(() => show({ ...V16, versionId: "b", problem: "Fichier illisible." }));
        expect(field().value).toBe("808 slide");
    });

    it("says the first time that the DAW keeps the keyboard", async () => {
        await open({ ...V16, keptBy: "Some DAW" });
        expect(screen.getByText("Clique pour écrire. Some DAW garde le clavier.")).toBeTruthy();
        act(() => field().focus());
        expect(screen.queryByText(/Clique pour écrire/)).toBeNull();
        act(() => show(V16));
        act(() => field().blur());
        expect(screen.queryByText(/Clique pour écrire/)).toBeNull();
    });

    it("tells that the version went on a new branch", async () => {
        await open();
        fireEvent.click(screen.getByRole("button", { name: "Fermer" }));
        act(() => show({ ...V16, number: 1, ownBranch: { name: "main-2", from: "main" } }));
        await pass(1_000);
        expect(close).not.toHaveBeenCalled();
        expect(screen.getByText(/Mix original » a des versions plus récentes/).textContent).toContain("main-2");
        act(() => show({ ...V16, number: 1, ownBranch: { name: "main-2", from: null } }));
        expect(screen.getByText(/Sa variante a été supprimée/)).toBeTruthy();
    });
});
