// @vitest-environment node
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { networkError } from "./api/errors";
import type { Save } from "./saves";
import { fakeServer, MAIN, ME, PROJECT } from "./saves/testServer";
import { versionNames } from "./versionNames";

let server: ReturnType<typeof fakeServer>;
let names: ReturnType<typeof versionNames>;
const saveAfter = (previous: string | null, branch_id: string = MAIN) =>
    ({ project_id: PROJECT, branch_id, project_file: "/Music/Song.flp", version: { version_id: randomUUID(), expected_head_version_id: previous } }) as Save;
const numberOf = async (save: Save, queued: readonly Save[] = []) => (await names.nameOf(save, queued)).number;

beforeEach(() => {
    server = fakeServer();
    names = versionNames(async () => ({ account: ME, api: server }));
});

describe("versionNames", () => {
    it("counts a branch's versions once, then follows", async () => {
        const last = Array.from({ length: 230 }, () => server.push(MAIN)).at(-1)!;
        const next = saveAfter(last);
        expect(await names.nameOf(next, [])).toEqual({ projectName: "Night Drive", number: 231 });
        expect(server.listVersions).toHaveBeenCalledTimes(3);
        expect(await numberOf(saveAfter(next.version.version_id))).toBe(232);
        expect(await numberOf(next)).toBe(231);
        expect(server.listVersions).toHaveBeenCalledTimes(3);
    });

    it("starts at 1 on an empty branch, even one that comes from another", async () => {
        expect(await numberOf(saveAfter(null))).toBe(1);
        const start = server.push(MAIN);
        server.push(MAIN);
        const { id } = await server.createBranch(PROJECT, "ideas", start);
        expect(await numberOf(saveAfter(start, id))).toBe(1);
    });

    it("counts the saves still waiting, and the versions made elsewhere", async () => {
        const first = saveAfter(server.push(MAIN));
        const second = saveAfter(first.version.version_id);
        const third = saveAfter(second.version.version_id);
        expect(await numberOf(third, [first, second, third])).toBe(4);
        server.push(MAIN);
        expect(await numberOf(saveAfter(server.push(MAIN)))).toBe(4);
    });

    it("tells the number of any version, sent or not", async () => {
        const [first, second] = [server.push(MAIN), server.push(MAIN)];
        const waiting = saveAfter(second);
        expect(names.knownNumber(MAIN, first)).toBeNull();
        expect(await names.numberOf(MAIN, waiting.version.version_id, [waiting])).toBe(3);
        expect(names.knownNumber(MAIN, first)).toBe(1);
        expect(await names.numberOf(MAIN, first, [])).toBe(1);
        expect(server.listVersions).toHaveBeenCalledOnce();
        expect(await names.numberOf(MAIN, randomUUID(), [])).toBeNull();
        server.listVersions.mockRejectedValueOnce(networkError("cut"));
        expect(await names.numberOf(randomUUID(), second, [])).toBeNull();
    });

    it("does without offline, with the last name known", async () => {
        const save = saveAfter(server.push(MAIN));
        server.listProjects.mockRejectedValueOnce(networkError("cut"));
        server.listVersions.mockRejectedValueOnce(networkError("cut"));
        expect(await names.nameOf(save, [])).toEqual({ projectName: "Song", number: null });
        expect(await names.nameOf(save, [])).toEqual({ projectName: "Night Drive", number: 2 });
        server.listProjects.mockRejectedValueOnce(networkError("cut"));
        expect(await names.nameOf(save, [])).toEqual({ projectName: "Night Drive", number: 2 });
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        server.listProjects.mockRejectedValueOnce(new TypeError("a bug"));
        expect(await names.nameOf(save, [])).toEqual({ projectName: "Song", number: 2 });
        expect(logged).toHaveBeenCalledOnce();
        logged.mockRestore();
    });
});
