import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, Navigate, Outlet, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/api";
import type { AutoSaveStatus } from "../../shared/bridge";
import { WindowFrame } from "./WindowFrame";

const theme = vi.hoisted(() => ({ current: { resolvedTheme: "dark", forcedTheme: undefined as string | undefined } }));
vi.mock("next-themes", () => ({ useTheme: () => ({ ...theme.current, setTheme: vi.fn() }) }));
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), apiFetch: vi.fn() }));
beforeEach(() => {
    vi.mocked(apiFetch).mockImplementation(async (path) => (path === "/auth/me" ? { id: "u", username: "Maya", is_admin: false } : { total_bytes: 0 }));
});

const PAUSE_END = new Date(2026, 11, 23, 17, 42).getTime();

async function open(path: string, status: AutoSaveStatus | null = { pausedUntil: null }) {
    let change: (status: AutoSaveStatus | null) => void = () => undefined;
    const stop = vi.fn();
    window.stemhub.frame = {
        autoSave: async () => status,
        onAutoSave: (listener) => {
            change = listener;
            return stop;
        },
        showTheme: vi.fn(),
    };
    const router = createMemoryRouter([{ element: <WindowFrame><Outlet /></WindowFrame>, children: [
        { path: "/", element: <Navigate to="/local" replace /> },
        { path: "*", element: <p>the page</p> },
    ] }], { initialEntries: [path] });
    const view = render(
        <QueryClientProvider client={new QueryClient()}>
            <RouterProvider router={router} />
        </QueryClientProvider>,
    );
    await act(async () => undefined);
    const where = () => router.state.location.pathname + router.state.location.search;
    const goTo = (to: string) => act(() => router.navigate(to));
    return { where, goTo, stop, view, change: (next: AutoSaveStatus | null) => act(() => change(next)) };
}
const mode = (name: string) => screen.getByRole("button", { name });
const click = async (name: string) => {
    const button = await screen.findByRole("button", { name });
    await act(async () => void fireEvent.click(button));
};

describe("the Local / Web switch", () => {
    it("lights the mode of the page shown", async () => {
        const { goTo } = await open("/local");
        expect(mode("Local").getAttribute("aria-pressed")).toBe("true");
        expect(mode("Web").getAttribute("aria-pressed")).toBe("false");
        await goTo("/projects?id=p1");
        expect(mode("Local").getAttribute("aria-pressed")).toBe("false");
        expect(mode("Web").getAttribute("aria-pressed")).toBe("true");
    });

    it("goes back to the page left in each mode", async () => {
        const { goTo, where } = await open("/local");
        await click("Web");
        expect(where()).toBe("/dashboard");
        await goTo("/projects?id=p1");
        await click("Local");
        expect(where()).toBe("/local");
        await click("Web");
        expect(where()).toBe("/projects?id=p1");
    });

    it("opens the website's home on a window just opened", async () => {
        const { where } = await open("/");
        expect(where()).toBe("/local");
        await click("Web");
        expect(where()).toBe("/dashboard");
    });

    it("stays on its page when its own mode is pressed", async () => {
        const { where } = await open("/projects?id=p1");
        await click("Web");
        expect(where()).toBe("/projects?id=p1");
    });

    it("forgets the pages of whoever was signed in before", async () => {
        const { goTo, where } = await open("/projects?id=p1");
        await goTo("/login");
        await goTo("/local");
        await click("Web");
        expect(where()).toBe("/dashboard");
    });
});

describe("the title bar", () => {
    it("is bare while signed out: only the window's buttons", async () => {
        for (const path of ["/login", "/register"]) {
            const { view } = await open(path);
            expect(screen.queryByRole("button")).toBeNull();
            expect(screen.queryByText("Auto-save on")).toBeNull();
            expect(screen.getByText("the page")).toBeTruthy();
            view.unmount();
        }
    });

    it("says what auto-save does, and follows it", async () => {
        const { change, stop, view } = await open("/dashboard");
        expect(screen.getByText("Auto-save on")).toBeTruthy();
        change({ pausedUntil: PAUSE_END });
        expect(screen.getByText("Paused until 17:42")).toBeTruthy();
        view.unmount();
        expect(stop).toHaveBeenCalled();
    });

    it("says nothing of auto-save while it isn't known", async () => {
        const { change } = await open("/local", null);
        expect(screen.queryByText("Auto-save on")).toBeNull();
        change({ pausedUntil: null });
        expect(screen.getByText("Auto-save on")).toBeTruthy();
    });

    it("tells the window the theme shown, also when the page forces it", async () => {
        const { view } = await open("/local");
        expect(window.stemhub.frame.showTheme).toHaveBeenLastCalledWith(true);
        view.unmount();
        theme.current = { resolvedTheme: "dark", forcedTheme: "light" };
        await open("/login");
        expect(window.stemhub.frame.showTheme).toHaveBeenLastCalledWith(false);
        theme.current = { resolvedTheme: "dark", forcedTheme: undefined };
    });
});

describe("the page", () => {
    it("opens at its top, whatever the scroll of the page before", async () => {
        const { goTo } = await open("/register");
        const scroller = screen.getByText("the page").parentElement!;
        scroller.scrollTop = 200;
        await goTo("/register?step=2");
        expect(scroller.scrollTop).toBe(200);
        await goTo("/login");
        expect(scroller.scrollTop).toBe(0);
    });
});

describe("the account", () => {
    it("is there offline too: the theme and Log out", async () => {
        vi.mocked(apiFetch).mockRejectedValue(new Error("offline"));
        await open("/local");
        await click("Account");
        expect(screen.getByText("Log out")).toBeTruthy();
    });

    it("opens from the title bar in Local mode, and closes on Escape or a click elsewhere", async () => {
        await open("/local");
        await click("Account: Maya");
        expect(screen.getByText("Log out")).toBeTruthy();
        fireEvent.pointerDown(screen.getByText("Log out"));
        expect(screen.getByText("Log out")).toBeTruthy();
        fireEvent.keyDown(document, { key: "a" });
        fireEvent.keyDown(document, { key: "Escape" });
        expect(screen.queryByText("Log out")).toBeNull();
        expect(document.activeElement).toBe(mode("Account: Maya"));
        await click("Account: Maya");
        fireEvent.pointerDown(screen.getByText("the page"));
        expect(screen.queryByText("Log out")).toBeNull();
    });

    it("leads to the profile, in Web mode", async () => {
        const { where } = await open("/local");
        await click("Account: Maya");
        await act(async () => void fireEvent.click(screen.getByText("Profile")));
        expect(where()).toBe("/dashboard/profile");
        // the website's own bar has it there
        expect(screen.queryByRole("button", { name: /Account/ })).toBeNull();
    });
});
