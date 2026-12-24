// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { PendingFile } from "../autosave";
import type { QueuedSave } from "../saves";
import type { WorkingCopy } from "../workingCopies";
import type { Presence } from "./presence";
import { projectCards, type Known } from "./projectCards";
import type { Head } from "./serverView";

const ME = "me";
const NOW = Date.parse("2026-12-23T12:00:00Z");
const SAVED = "2026-12-20T12:00:00Z";
const copy = (more: Partial<WorkingCopy> = {}): WorkingCopy => ({ file: "/Music/Song.flp", account: ME, project_id: "p", branch_id: "main", version_id: "v2", sha256: "x", approved_outside: [], ...more });
const head = (more: Partial<Head> = {}): Head => ({ versionId: "v2", branchId: "main", author: { id: ME, name: null }, savedAt: SAVED, isFirst: false, missingSamples: [], ...more });
const there: Presence = { isThere: true, drive: null, isRestored: false };
const restored: Presence = { ...there, isRestored: true };
const gone: Presence = { ...there, isThere: false };
const queued = (more: Partial<QueuedSave>, save: object = {}) =>
    ({ state: "waiting", problem: null, progress: null, save: { project_id: "p", project_file: "/Music/Song.flp", created_at: "2026-12-23T11:00:00Z", outside: [], unsaved: [], version: { version_id: "v3" }, ...save }, ...more }) as unknown as QueuedSave;
const pending = (more: Partial<PendingFile>): PendingFile => ({ file: "/Music/Idea.flp", state: "waiting", candidates: [], problem: null, askedFor: null, ...more });
const server = (heads: Record<string, Head | null | "gone"> = { main: head() }, owner_id = ME) => ({ account: ME, projects: [{ id: "p", name: "Night Drive", owner_id }], heads: new Map(Object.entries(heads)) });

const cardsOf = (more: Partial<Known> = {}, presence: Record<string, Presence> = {}) => {
    const copies = more.copies ?? [copy()];
    return projectCards({
        account: ME,
        now: NOW,
        copies,
        queued: [],
        pending: [],
        presence: new Map(copies.map(({ file }) => [file, presence[file] ?? there])),
        server: server(),
        restoring: new Map(),
        labelOf: (folder) => folder,
        ...more,
    });
};
const states = (more?: Partial<Known>, presence?: Record<string, Presence>) => cardsOf(more, presence).map(({ state }) => state);

describe("a project's state", () => {
    it("is up to date with its last version", () => {
        expect(cardsOf()).toEqual([{ id: "p", projectId: "p", branchId: "main", name: "Night Drive", file: "/Music/Song.flp", dawName: "FL Studio", state: { kind: "up_to_date" }, version: { id: "v2", savedAt: SAVED }, missingSamples: [] }]);
    });

    it("says who saved a newer version", () => {
        const newer = (author: Head["author"]) => states({ server: server({ main: head({ versionId: "v9", author }) }) })[0];
        expect(newer({ id: "maya", name: "Maya" })).toEqual({ kind: "newer", author: "Maya", isMine: false });
        expect(newer({ id: ME, name: null })).toEqual({ kind: "newer", author: null, isMine: true });
        expect(newer(null)).toEqual({ kind: "newer", author: null, isMine: false });
    });

    it("is new for a day, if the user made it", () => {
        const first = (savedAt: string, owner?: string) => states({ server: server({ main: head({ isFirst: true, savedAt }) }, owner) })[0]!.kind;
        expect(first("2026-12-23T11:00:00Z")).toBe("new_project");
        expect(first(SAVED)).toBe("up_to_date");
        expect(first("2026-12-23T11:00:00Z", "maya")).toBe("up_to_date");
        // Made since StemHub was asked for the list.
        expect(states({ server: { ...server({ main: head({ isFirst: true, savedAt: "2026-12-23T11:00:00Z" }) }), projects: [] } })[0]!.kind).toBe("new_project");
    });

    it.each([
        ["unchecked", null],
        ["unchecked", server({})],
        ["empty", server({ main: null })],
        ["branch_gone", server({ main: "gone" })],
    ])("is %s when StemHub says so little", (kind, known) => expect(states({ server: known })).toEqual([{ kind }]));

    it("never says that a project just made is gone, before its first version", () => {
        expect(states({ copies: [copy({ version_id: null })], server: { ...server({}), projects: [] } })).toEqual([{ kind: "unchecked" }]);
    });

    it("tells of a missing file, and its drive", () => {
        const file = "/Music/Song.flp";
        expect(states({}, { [file]: gone })).toEqual([{ kind: "missing", drive: null, folder: "/Music" }]);
        expect(states({}, { [file]: { ...gone, drive: "SSD Music" } })).toEqual([{ kind: "missing", drive: "SSD Music", folder: "/Music" }]);
        expect(states({ restoring: new Map([["p", { done: 1, total: 3 }]]) }, { [file]: gone })).toEqual([{ kind: "restoring", done: 1, total: 3 }]);
    });

    it("tells of the versions not sent yet, the refused ones first", () => {
        const mine = [copy({ version_id: "v3" })];
        const [card] = cardsOf({ copies: mine, queued: [queued({ problem: "Offline." }, { unsaved: [{ name: "kick.wav", reason: "missing" }] })] });
        expect(card).toMatchObject({ state: { kind: "waiting", problem: "Offline." }, version: { id: "v3", savedAt: "2026-12-23T11:00:00Z" }, missingSamples: ["kick.wav"] });
        expect(states({ copies: mine, queued: [queued({ state: "sending" })] })).toEqual([{ kind: "sending", versionId: "v3", done: 0, total: 0 }]);
        expect(states({ copies: mine, queued: [queued({}), queued({ state: "sending", progress: { done: 2, total: 5 } })] })).toEqual([{ kind: "sending", versionId: "v3", done: 2, total: 5 }]);
        expect(states({ copies: mine, queued: [queued({}), queued({ state: "failed", problem: "Too big." })] })).toEqual([{ kind: "refused", versionId: "v3", problem: "Too big." }]);
        const outside = [{ path: "Samples/Collected/kick.wav", source: "/Packs/kick.wav" }];
        expect(states({ copies: mine, queued: [queued({ state: "needs_approval" }, { outside })] })).toEqual([{ kind: "needs_approval", versionId: "v3", samples: [{ name: "kick.wav", source: "/Packs/kick.wav" }] }]);
    });

    it("tells of a save that isn't a version yet", () => {
        const file = "/music/song.flp";
        expect(states({ pending: [pending({ file })] })).toEqual([{ kind: "waiting", problem: null }]);
        expect(states({ pending: [pending({ file, problem: "The disk is full." })] })).toEqual([{ kind: "not_saved", problem: "The disk is full." }]);
    });

    it("says that its saves went on a branch of their own, until the user has seen it", () => {
        const split_from = { branch_id: "old", branch_name: "main", name: "variante 2026-12-22 14.05" };
        const own = { kind: "own_branch", name: split_from.name, from: "main", fromId: "old" };
        expect(states({ copies: [copy({ split_from })] })).toEqual([own]);
        // What needs the user more, or is going on, comes first.
        expect(states({ copies: [copy({ split_from })], server: server({ main: head({ versionId: "v9" }) }) })[0]!.kind).toBe("newer");
        expect(states({ copies: [copy({ split_from, stopped: true })] })[0]!.kind).toBe("stopped");
    });

    it("says that it is gone rather than that its versions are refused", () => {
        const away = { ...server({}), projects: [] };
        const left = [queued({ state: "failed", problem: "Not found" }), queued({})];
        expect(states({ queued: left, server: away })).toEqual([{ kind: "gone", unsent: 2, isFollowed: true }]);
        expect(states({ queued: left, server: away }, { "/Music/Song.flp": gone })[0]!.kind).toBe("refused");
        expect(states({ queued: left })[0]!.kind).toBe("refused");
        expect(states({ queued: left, server: away, copies: [copy({ stopped: true })] })).toEqual([{ kind: "gone", unsent: 2, isFollowed: false }]);
        expect(states({ server: away })).toEqual([{ kind: "gone", unsent: 0, isFollowed: true }]);
        // Or it could never be taken off the list.
        for (const more of [{ stopped: true }, { listen_only: true }]) expect(states({ server: away, copies: [copy(more)] })).toEqual([{ kind: "gone", unsent: 0, isFollowed: false }]);
    });

    it("says when the user stopped it", () => expect(states({ copies: [copy({ stopped: true })] })).toEqual([{ kind: "stopped" }]));
});

describe("a project with several files", () => {
    const [old, next, brought] = [copy(), copy({ file: "/Music/Song_2.flp" }), copy({ file: "/Music/Song-v1/Song.flp", version_id: "v1" })];
    const presence = { [brought.file]: restored };

    it("shows the one last saved or restored, and the versions an earlier app brought back", () => {
        expect(cardsOf({ copies: [next, brought, old] }, presence).map(({ id, file, state }) => [id, file, state.kind])).toEqual([
            ["p", next.file, "up_to_date"],
            [brought.file, brought.file, "restored_copy"],
        ]);
        // An older version was put in it: it doesn't leave its place to another file that has the last one.
        expect(cardsOf({ copies: [{ ...old, version_id: "v1" }, next] })).toMatchObject([{ file: old.file, state: { kind: "newer" } }]);
    });

    it("goes on with a version brought back when that is what the user did last", () => {
        expect(cardsOf({ copies: [{ ...brought, version_id: "v2" }, { ...old, version_id: "v1" }] }, presence).map(({ file }) => file)).toEqual([brought.file]);
        // As when the project's own file is lost.
        expect(cardsOf({ copies: [old, brought] }, { ...presence, [old.file]: gone })).toMatchObject([{ file: brought.file, state: { kind: "newer" } }]);
    });

    it("prefers the file still followed", () => {
        expect(cardsOf({ copies: [{ ...old, stopped: true }, { ...next, version_id: "v1" }] })[0]).toMatchObject({ file: next.file, state: { kind: "newer" } });
        expect(cardsOf({ copies: [{ ...old, stopped: true }, { ...brought, stopped: true }] }, presence).map(({ state }) => state.kind)).toEqual(["stopped", "restored_copy"]);
    });

    it("never takes a copy to listen to for the project, unless there is nothing else", () => {
        const listened = { ...brought, version_id: "v2", listen_only: true };
        expect(cardsOf({ copies: [listened, { ...old, version_id: "v1" }] }, presence).map(({ id, state }) => [id, state.kind])).toEqual([["p", "newer"], [listened.file, "listen_only"]]);
        expect(cardsOf({ copies: [listened, old] }, { ...presence, [old.file]: gone }).map(({ file, state }) => [file, state.kind])).toEqual([[old.file, "missing"], [listened.file, "listen_only"]]);
        expect(cardsOf({ copies: [listened, { ...old, stopped: true }] }, presence).map(({ state }) => state.kind)).toEqual(["stopped", "listen_only"]);
        expect(cardsOf({ copies: [listened] }, presence).map(({ id, state }) => [id, state.kind])).toEqual([["p", "listen_only"]]);
    });

    it("lists the samples a restore couldn't put right", () => {
        const known = { copies: [copy({ missing_samples: ["a.wav", "b.wav"] })], server: server({ main: head({ missingSamples: ["a.wav"] }) }) };
        expect(cardsOf(known)[0]!.missingSamples).toEqual(["a.wav", "b.wav"]);
    });
});

describe("a file without a project", () => {
    it("comes first, with its question", () => {
        const candidates = [{ projectId: "p", projectName: "Night Drive", isShared: false, from: "/Music/Song.flp" }];
        const cards = cardsOf({ pending: [pending({ state: "unsure", candidates }), pending({ file: "/Music/New.flp" }), pending({ file: "/Music/Bad.flp", problem: "Offline." })] });
        expect(cards.map(({ projectId, name, state }) => [projectId, name, state])).toEqual([
            [null, "Idea", { kind: "unsure", candidates: [{ projectId: "p", projectName: "Night Drive", isShared: false }] }],
            [null, "New", { kind: "waiting", problem: null }],
            [null, "Bad", { kind: "not_saved", problem: "Offline." }],
            ["p", "Night Drive", { kind: "up_to_date" }],
        ]);
    });

    it("has its file's name while StemHub can't tell the project's", () => {
        expect(cardsOf({ copies: [copy({ file: "/Music/Song_2.flp" }), copy()], server: null })[0]!.name).toBe("Song");
    });
});
