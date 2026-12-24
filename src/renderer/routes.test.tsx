import { render, screen } from "@testing-library/react";
import { createMemoryRouter, MemoryRouter, Route, RouterProvider, Routes, useLocation, type RouteObject } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { clearAccessToken } from "@/lib/authToken";
import { routes, WEB_ONLY_PATHS } from "./routes";
import { WebOnlyPage } from "./WebOnlyPage";

function paths(list: RouteObject[], parent = ""): string[] {
    return list.flatMap((route) => {
        const path = route.index ? parent : route.path ? (route.path.startsWith("/") ? route.path : `${parent}/${route.path}`) : parent;
        return [...(route.path || route.index ? [path] : []), ...paths(route.children ?? [], path)];
    });
}

describe("routes", () => {
    it("has the web app's signed-in and sign-in pages on their web paths", () => {
        expect(new Set(paths(routes))).toEqual(
            new Set([
                "/",
                "/local",
                "/local/projects/:projectId",
                "/local/settings",
                "/local/setup/:step?",
                "/login",
                "/register",
                "/forgot-password",
                "/dashboard",
                "/dashboard/explore",
                "/dashboard/profile",
                "/dashboard/projects",
                "/dashboard/settings",
                "/projects",
                "/projects/history",
                "/projects/pull-requests",
                "/projects/changes",
                "/admin",
                "/admin/users",
                ...WEB_ONLY_PATHS,
                // anything else: back to the app's home
                "/*",
            ]),
        );
    });
});

describe("the app's home", () => {
    it("is the projects on this computer, also for an unknown address", () => {
        const [{ children = [] }] = routes;
        const leadsTo = (path: string) => (children.find((route) => route.path === path)?.element as { props: { to?: string } }).props.to;
        expect(leadsTo("/")).toBe("/local");
        expect(leadsTo("*")).toBe("/local");
    });
});

describe("the app's own pages", () => {
    it.each(["/", "/local/projects/1", "/local/setup"])("lead to signing in when signed out, even with no server to say so (%s)", async (path) => {
        clearAccessToken();
        vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() }));
        vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
        const router = createMemoryRouter(routes, { initialEntries: [path] });
        render(<RouterProvider router={router} />);
        await vi.waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    });
});

describe("WebOnlyPage", () => {
    function Where() {
        return <p data-testid="where">{useLocation().pathname}</p>;
    }

    it("opens the page in the browser and stays in the app", () => {
        const open = vi.spyOn(window, "open").mockImplementation(() => null);
        render(
            <MemoryRouter initialEntries={["/privacy?section=cookies"]}>
                <Routes>
                    <Route path="/privacy" element={<WebOnlyPage />} />
                    <Route path="*" element={<Where />} />
                </Routes>
            </MemoryRouter>,
        );

        expect(open).toHaveBeenCalledTimes(1);
        expect(open).toHaveBeenCalledWith("/privacy?section=cookies", "_blank");
        expect(screen.getByTestId("where").textContent).toBe("/dashboard");
    });
});
