// @vitest-environment node
import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import type { ReplaceMain } from "../../shared/projects";
import { ApiError, networkError } from "../api/errors";
import type { QueuedSave, SaveQueue } from "../saves";
import { fakeServer, MAIN, ME, PROJECT } from "../saves/testServer";
import type { WorkingCopy } from "../workingCopies";
import { replaceMain } from "./replaceMain";

let server: ReturnType<typeof fakeServer>;
let ideas: string;
let first: string;
let last: string;
let queued: QueuedSave[];
const move = vi.fn<SaveQueue["moveToBranch"]>();
const copy = (file: string, more: Partial<WorkingCopy> = {}): WorkingCopy => ({ file, account: ME, project_id: PROJECT, branch_id: ideas, version_id: last, sha256: "x", approved_outside: [], ...more });
const replace = (more: Partial<ReplaceMain> = {}, copies: WorkingCopy[] = []) =>
    replaceMain({ projectId: PROJECT, branchId: ideas, versionId: last, mainId: MAIN, mainVersionId: first, ...more }, ME, copies, server, { list: () => queued, moveToBranch: move });
const onMain = () => [...server.versions.values()].filter(({ branch }) => branch === MAIN);
const statuses = () => [...server.proposals.values()].map(({ status }) => status);

beforeEach(async () => {
    move.mockReset().mockResolvedValue(true);
    queued = [];
    server = fakeServer();
    first = server.push(MAIN);
    ideas = (await server.createBranch(PROJECT, "drop ideas", first)).id;
    last = server.push(ideas, { manifest: "ideas" });
});

it("gives main the branch's last version, and the files that hold it go on there", async () => {
    await replace({}, [copy("/Song.flp"), copy("/old.flp", { version_id: first }), copy("/listen.flp", { listen_only: true }), copy("/main.flp", { branch_id: MAIN }), copy("/other.flp", { project_id: randomUUID() })]);
    expect(onMain()).toMatchObject([{ version_id: first }, { manifest: "ideas", from: last, parent_version_id: first }]);
    expect(server.createPullRequest).toHaveBeenCalledExactlyOnceWith(PROJECT, { source: ideas, target: MAIN, title: "Remplacer le mix original par drop ideas" });
    expect(move).toHaveBeenCalledExactlyOnceWith("/Song.flp", last, MAIN, onMain()[1]!.version_id);
    expect(server.headOf(ideas)).toBe(last);
});

it("doesn't do it twice when the answer was lost", async () => {
    const accept = server.acceptPullRequest.getMockImplementation()!;
    server.acceptPullRequest.mockImplementationOnce(async (...asked) => {
        await accept(...asked);
        throw networkError("cut");
    });
    await expect(replace()).rejects.toThrow("ne répond pas");
    expect(server.closePullRequest).not.toHaveBeenCalled();
    await replace({}, [copy("/Song.flp")]);
    expect(onMain()).toHaveLength(2);
    expect(move).toHaveBeenCalledExactlyOnceWith("/Song.flp", last, MAIN, server.headOf(MAIN));
});

it("goes on with a proposal open already, its own or someone's", async () => {
    server.acceptPullRequest.mockRejectedValueOnce(networkError("cut"));
    await expect(replace()).rejects.toThrow("ne répond pas");
    await replace();
    expect(statuses()).toEqual(["MERGED"]);
});

it("leaves alone someone's proposal that can't be accepted anymore, and says so", async () => {
    const { id } = await server.createPullRequest(PROJECT, { source: ideas, target: MAIN, title: "Theirs" });
    server.proposals.set(id, { ...server.proposals.get(id)!, created_by: randomUUID() });
    const newer = server.push(MAIN);
    await expect(replace({ mainVersionId: newer })).rejects.toThrow("Une proposition de la variante drop ideas est déjà ouverte, et le mix original a changé depuis.");
    expect(statuses()).toEqual(["OPEN"]);
    expect(onMain()).toHaveLength(2);
});

it("makes another one in place of its own, once main changed", async () => {
    server.acceptPullRequest.mockRejectedValueOnce(networkError("cut"));
    await expect(replace()).rejects.toThrow("ne répond pas");
    await replace({ mainVersionId: server.push(MAIN) });
    expect(statuses()).toEqual(["CLOSED", "MERGED"]);
    expect(onMain()).toHaveLength(3);
});

it("never replaces what the user didn't see", async () => {
    server.push(MAIN);
    await expect(replace()).rejects.toThrow("Une version a été enregistrée sur le mix original entre-temps.");
    const newer = server.push(ideas);
    await expect(replace({ mainVersionId: server.headOf(MAIN) })).rejects.toThrow("The source branch has new versions");
    // Nothing is left open behind.
    expect(statuses()).toEqual(["CLOSED", "CLOSED"]);
    expect(onMain()).toHaveLength(2);
    await replace({ versionId: newer, mainVersionId: server.headOf(MAIN) });
    expect(onMain()).toHaveLength(3);
});

it("tells why it was refused, even when the proposal can't be closed", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    server.acceptPullRequest.mockRejectedValueOnce(new ApiError("refused", "Only the project owner or an Admin can accept a pull request", { status: 403 }));
    server.closePullRequest.mockRejectedValueOnce(networkError("cut"));
    await expect(replace()).rejects.toThrow("Only the project owner");
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
});

it("waits for the versions not sent yet, and for a branch that is still there", async () => {
    for (const branch_id of [MAIN, ideas]) {
        queued = [{ save: { branch_id } } as QueuedSave];
        await expect(replace()).rejects.toThrow("Des versions de la variante drop ideas ou du mix original ne sont pas encore sur StemHub.");
    }
    queued = [];
    for (const wrong of [{ branchId: randomUUID() }, { mainId: randomUUID() }, { branchId: MAIN }]) await expect(replace(wrong)).rejects.toThrow("plus dans ce projet");
    expect(server.createPullRequest).not.toHaveBeenCalled();
});

it("tells which files stay on the branch", async () => {
    move.mockResolvedValueOnce(false);
    await expect(replace({}, [copy("/Song.flp"), copy("/Song_2.flp")])).rejects.toThrow("Le mix original est remplacé, mais Song.flp a été sauvegardé entre-temps et reste sur drop ideas.");
    expect(move).toHaveBeenCalledTimes(2);
    // Too many versions on main since to find the new one.
    last = server.push(ideas);
    server.listVersions.mockResolvedValue([]);
    await expect(replace({ mainVersionId: server.headOf(MAIN) }, [copy("/Song.flp")])).rejects.toThrow("reste sur drop ideas");
});
