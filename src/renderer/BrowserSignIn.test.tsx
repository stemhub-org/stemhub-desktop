import { act, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { routes } from "./routes";

let answer: (problem: string | null) => void;

beforeEach(() => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() }));
    vi.mocked(window.stemhub.session.signInWithBrowser).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
});

async function open(path: string) {
    const router = createMemoryRouter(routes, { initialEntries: [path] });
    render(<RouterProvider router={router} />);
    return { router, button: await screen.findByRole("button", { name: "Se connecter via le navigateur" }) };
}

describe("signing in with the browser", () => {
    it.each(["/login", "/register"])("is offered on %s, in place of Google", async (path) => {
        const { button } = await open(path);
        expect(screen.queryByRole("link", { name: /Google/ })).toBeNull();
        expect(screen.getByText(/Pour les comptes créés avec Google/)).toBeTruthy();
        fireEvent.click(button);
        expect(window.stemhub.session.signInWithBrowser).toHaveBeenCalledOnce();
        expect(screen.getByRole("status").textContent).toContain("Termine dans ton navigateur");
    });

    it("says what went wrong, until the next try", async () => {
        const { button } = await open("/login");
        fireEvent.click(button);
        await act(async () => answer("Can't reach the StemHub server."));
        expect(screen.getByRole("alert").textContent).toBe("Can't reach the StemHub server.");
        fireEvent.click(button);
        expect(screen.queryByRole("alert")).toBeNull();
    });

    it("ignores the answer to an earlier try", async () => {
        const { button } = await open("/login");
        fireEvent.click(button);
        const first = answer;
        fireEvent.click(button);
        await act(async () => first(null));
        expect(screen.getByRole("status").textContent).toContain("Termine dans ton navigateur");
    });

    it("keeps forgotten passwords in the app, as a sign-in page", async () => {
        const { router } = await open("/login");
        fireEvent.click(screen.getByRole("link", { name: /Mot de passe oublié/ }));
        expect(await screen.findByRole("button", { name: "Recevoir un lien" })).toBeTruthy();
        expect(router.state.location.pathname).toBe("/forgot-password");
        expect(screen.queryByRole("button", { name: "Local" })).toBeNull();
    });
});
