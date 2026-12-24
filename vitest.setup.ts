import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

// Node's own localStorage, from version 25, hides the page's.
if (typeof window !== "undefined") {
    const { window: page } = (globalThis as unknown as { jsdom: { window: Window } }).jsdom;
    for (const name of ["localStorage", "sessionStorage"] as const) Object.defineProperty(globalThis, name, { value: page[name], configurable: true });
}

beforeEach(() => {
    // the main process's tests run in Node, without a window
    if (typeof window === "undefined") return;
    // Signed in, unless a test says otherwise.
    let token: string | null = "token";
    window.stemhub = {
        onOpenPage: vi.fn(),
        frame: { autoSave: vi.fn(async () => null), onAutoSave: vi.fn(() => vi.fn()), pause: vi.fn(), showTheme: vi.fn() },
        projects: { read: vi.fn(async () => null), refresh: vi.fn(), onChange: vi.fn(() => vi.fn()), planRestore: vi.fn(async () => ({ problem: "" })), act: vi.fn(async () => null), found: vi.fn(async () => null) },
        settings: { read: vi.fn(async () => null), onChange: vi.fn(() => vi.fn()), change: vi.fn(), showLog: vi.fn() },
        updates: { read: vi.fn(async () => null), onChange: vi.fn(() => vi.fn()), check: vi.fn(async () => null), install: vi.fn() },
        session: {
            token: () => token,
            save: vi.fn((next: string) => { token = next; }),
            clear: vi.fn(() => { token = null; }),
            signInWithBrowser: vi.fn(async () => null),
        },
    };
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    // the main process's tests run in Node, without browser storage
    if (typeof localStorage !== "undefined") {
        localStorage.clear();
        sessionStorage.clear();
    }
});
