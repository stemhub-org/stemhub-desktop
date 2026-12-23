// @vitest-environment node
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { whenWritten } from "./written";

const patience = { quietMs: 200, pollMs: 20, lockedMs: 400 };
let folder: string;
beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "stemhub-written-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe.skipIf(process.platform === "win32" || process.getuid?.() === 0)("whenWritten", () => {
    it("counts how long the file is held, not how long the save takes", async () => {
        const file = join(folder, "Song.flp");
        writeFileSync(file, "project");
        const busyUntil = performance.now() + 600;
        const written = whenWritten(file, () => performance.now() < busyUntil, patience, new AbortController().signal);
        await sleep(500);
        // An antivirus looks at it.
        chmodSync(file, 0o000);
        await sleep(150);
        chmodSync(file, 0o600);
        expect(await written).toMatchObject({ id: expect.any(String) });
    });

    it("leaves alone a file held for too long, and stops when asked", async () => {
        const file = join(folder, "Song.flp");
        writeFileSync(file, "project");
        const stopped = AbortSignal.timeout(60);
        expect(await whenWritten(file, () => true, patience, stopped)).toBeNull();
        chmodSync(file, 0o000);
        expect(await whenWritten(file, () => false, patience, new AbortController().signal)).toBeNull();
        chmodSync(file, 0o600);
    });
});
