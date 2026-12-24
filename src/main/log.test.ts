// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepLog } from "./log";

let root: string;
let file: string;
let stop: (() => void) | undefined;
const shown = vi.fn();
const read = (path = file) => readFileSync(path, "utf8");

beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "stemhub-log-"));
    file = join(root, "logs", "stemhub.log");
    vi.spyOn(console, "error").mockImplementation(shown);
});
afterEach(() => {
    stop?.();
    shown.mockReset();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
});

describe("the log", () => {
    it("keeps the errors, with their cause and time, and still shows them", () => {
        stop = keepLog({ file, about: "StemHub 1.2.3 on darwin" });
        console.error("Couldn't save:", new Error("disk", { cause: new Error("full") }));
        expect(read()).toMatch(/^\S+Z StemHub 1\.2\.3 on darwin\n\S+Z Couldn't save: Error: disk\n[\s\S]*full/);
        expect(shown).toHaveBeenCalledOnce();
        if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
    });

    it("goes on in the same file after a restart, and never grows for good", () => {
        stop = keepLog({ file, about: "first" });
        stop();
        stop = keepLog({ file, about: "second", maxBytes: 300 });
        expect(read()).toMatch(/first\n.*second\n/);
        for (let count = 0; count < 50; count += 1) console.error("again and again", count);
        expect(read()).toContain("again and again 49");
        expect(statSync(file).size).toBeLessThanOrEqual(400);
        expect(statSync(`${file}.old`).size).toBeLessThanOrEqual(400);
    });

    it("hides what gives access to an account", () => {
        stop = keepLog({ file, about: "" });
        console.error("Failed:", "stemhub://sign-in?code=abc123", { headers: { Authorization: "Bearer eyJabc.def-g_h" }, token: "s3cret" });
        console.error("Blocked: https://files.example/a?X-Amz-Credential=AKIA1&X-Amz-Signature=beef1, reset_token=beef2", new URLSearchParams({ refresh_token: "beef3" }));
        expect(read()).not.toMatch(/abc123|eyJabc|s3cret|AKIA1|beef/);
        expect(read()).toContain("https://files.example/a?…");
    });

    it("isn't filled by one error, nor slowed by a long one", () => {
        stop = keepLog({ file, about: "" });
        for (let count = 0; count < 50; count += 1) console.error("the same");
        expect(read().match(/the same/g)).toHaveLength(1);
        const start = performance.now();
        console.error("a".repeat(200_000));
        expect(performance.now() - start).toBeLessThan(500);
        expect(read().length).toBeLessThan(10_000);
    });

    it("never stops the app", () => {
        writeFileSync(join(root, "logs"), "a file where the folder goes");
        stop = keepLog({ file, about: "" });
        expect(() => console.error("lost")).not.toThrow();
        expect(shown).toHaveBeenCalledWith("lost");
    });
});
