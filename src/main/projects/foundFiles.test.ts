// @vitest-environment node
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { MAX_FOUND } from "../../shared/projects";
import { Drives } from "../files/drives";
import { lookForProjects } from "./foundFiles";

it("looks in one folder after the other, and tells the last files only", async () => {
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), "stemhub-found-")));
    try {
        const folders = ["a", "b"].map((name) => join(root, name));
        for (const folder of folders) {
            mkdirSync(folder);
            for (let count = 0; count < MAX_FOUND / 2 + 5; count += 1) writeFileSync(join(folder, `${count}.flp`), "");
        }
        let running = 0;
        let most = 0;
        const drives = {
            ask: async (_file: string, question: () => Promise<unknown>) => {
                most = Math.max(most, (running += 1));
                return question().finally(() => (running -= 1));
            },
        } as unknown as Drives;
        expect(await lookForProjects(folders, drives)).toHaveLength(MAX_FOUND);
        expect(most).toBe(1);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
