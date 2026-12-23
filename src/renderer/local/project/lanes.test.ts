import { describe, expect, it } from "vitest";
import type { Branch, VersionDiffHistoryEntry } from "@/types/project";
import type { WaitingVersion } from "../../../shared/projects";
import { inOrder, labelOf, lanesOf, selectionOf, type BranchHistory } from "./lanes";

const branch = (id: string, name = id, created_at = "2026-12-01") => ({ id, name, created_at }) as Branch;
const entry = (id: string) => ({ version: { id } }) as VersionDiffHistoryEntry;
const history = (id: string, ids?: string[]): BranchHistory => ({ branch: branch(id), entries: ids?.map(entry), onRetry: () => undefined, hasOpenPullRequest: false });
const waiting = (versionId: string, branchId: string): WaitingVersion => ({ versionId, branchId, projectId: "p", message: null, savedAt: "2026-12-05T10:00:00Z", dawName: "FL Studio", fileName: "Song.flp" });
const labels = (lanes: ReturnType<typeof lanesOf>) => lanes.map(({ versions }) => versions?.map(({ entry: { version }, label }) => `${label} ${version.id}`));

describe("a project's lanes", () => {
    it("have main on top, then the others as they were made", () => {
        expect(inOrder([branch("late", "late", "2026-12-09"), branch("early", "early", "2026-12-02"), branch("m", "main", "2026-12-05")]).map(({ name }) => name)).toEqual(["main", "early", "late"]);
    });

    it("have the versions of this computer after those of StemHub, once each", () => {
        const lanes = lanesOf([history("main", ["b", "a"]), history("ideas", []), history("loading")], [waiting("b", "main"), waiting("c", "main"), waiting("d", "main"), waiting("e", "ideas"), waiting("f", "loading"), waiting("g", "deleted")], { b: "sent", c: "808 slide", a: null }, { id: "me", username: "Erwan" });
        expect(labels(lanes)).toEqual([["V4 d", "V3 c", "V2 b", "V1 a"], ["V1 e"], undefined]);
        expect(lanes[0]!.versions!.map(({ entry: { version } }) => version.message)).toEqual([null, "808 slide", "sent", null]);
        expect(lanes[0]!.versions![0]!.entry).toMatchObject({ status: "unsupported", status_message: expect.stringMatching(/Not on StemHub yet/), version: { author: { username: "Erwan" }, source_daw: "FL Studio", branch_name: "main" } });
    });

    it("show the version asked for, or the last one of a branch", () => {
        const lanes = lanesOf([history("main", ["b", "a"]), history("ideas", ["c"]), history("empty", [])], [], {}, null);
        const pick = (versionId: string | null, branchId: string | null, usual: string | null = null) => {
            const selection = selectionOf(lanes, { versionId, branchId }, usual);
            return `${selection?.lane.branch.id} ${selection?.version?.entry.version.id}`;
        };
        expect(pick("a", "ideas")).toBe("main a");
        expect(pick("gone", "ideas")).toBe("ideas c");
        expect(pick(null, "empty", "ideas")).toBe("empty undefined");
        expect(pick(null, "gone", "ideas")).toBe("ideas c");
        expect(pick(null, null, "gone")).toBe("main b");
        expect(selectionOf([], { versionId: "a", branchId: null }, null)).toBeNull();
    });

    it("name a version with its branch, unless it is the one shown", () => {
        const lanes = lanesOf([history("main", ["b", "a"]), history("loading")], [], {}, null);
        expect([labelOf(lanes, "b"), labelOf(lanes, "a", "main"), labelOf(lanes, "gone"), labelOf(lanes, null)]).toEqual(["V2 · main", "V1", null, null]);
    });
});
