import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

beforeEach(() => {
    // the main process's tests run in Node, without a window
    if (typeof window === "undefined") return;
    let token: string | null = null;
    window.stemhub = {
        onOpenPage: vi.fn(),
        frame: { autoSave: vi.fn(async () => null), onAutoSave: vi.fn(() => vi.fn()), pause: vi.fn(), showTheme: vi.fn() },
        projects: { read: vi.fn(async () => null), refresh: vi.fn(), onChange: vi.fn(() => vi.fn()), planRestore: vi.fn(async () => ({ problem: "" })), act: vi.fn(async () => null), found: vi.fn(async () => null) },
        settings: { read: vi.fn(async () => null), onChange: vi.fn(() => vi.fn()), change: vi.fn() },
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
