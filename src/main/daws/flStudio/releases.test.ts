// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { newerRelease } from "./releases";

let root: string;
beforeEach(() => void (root = mkdtempSync(join(tmpdir(), "stemhub-releases-"))));
afterEach(() => rmSync(root, { recursive: true, force: true }));
const install = (...folder: string[]) => mkdirSync(join(root, ...folder), { recursive: true });
const ask = (savedWith: string) => newerRelease(savedWith, [join(root, "Applications"), join(root, "gone"), join(root, "Program Files")]);

it("warns when the project comes from a later release than the last one here", async () => {
    install("Applications", "FL Studio 21.app");
    expect(await ask("26.1.7.5421")).toEqual({ saved: "FL Studio 2026", here: "FL Studio 21" });
    // On Windows.
    install("Program Files", "Image-Line", "FL Studio 2024");
    install("Program Files", "Image-Line", "FL Studio 20");
    expect(await ask("25.1.0.4889")).toEqual({ saved: "FL Studio 2025", here: "FL Studio 2024" });
    for (const fine of ["24.2.0.1", "21.0.3", "not a version"]) expect(await ask(fine)).toBeNull();
});

it("says nothing when it can't tell which one is here", async () => {
    install("Applications", "FL Studio.app");
    install("Applications", "FL Studio 2024 notes");
    expect(await ask("26.1.7.5421")).toBeNull();
});
