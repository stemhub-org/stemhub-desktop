// @vitest-environment node
import { beforeEach, expect, it } from "vitest";
import type { QueuedSave } from "../saves";
import { fakeServer, MAIN, PROJECT } from "../saves/testServer";
import { deleteBranch } from "./deleteBranch";

let server: ReturnType<typeof fakeServer>;
let ideas: string;
let queued: QueuedSave[];
const remove = (branchId = ideas) => deleteBranch(PROJECT, branchId, server, { list: () => queued });

beforeEach(async () => {
    queued = [];
    server = fakeServer();
    ideas = (await server.createBranch(PROJECT, "drop ideas", server.push(MAIN))).id;
});

it("deletes a branch, even one main was replaced with, once", async () => {
    const last = server.push(ideas);
    const { id } = await server.createPullRequest(PROJECT, { source: ideas, target: MAIN, title: "Replace" });
    await server.acceptPullRequest(id, last);
    await remove();
    await remove();
    expect(server.deleteBranch).toHaveBeenCalledExactlyOnceWith(ideas);
    expect([...server.branches.keys()]).toEqual([MAIN]);
});

it("never deletes main, nor a branch with versions still to be sent", async () => {
    await expect(remove(MAIN)).rejects.toThrow("Le mix original ne peut pas être supprimé.");
    queued = [{ save: { branch_id: ideas } } as QueuedSave];
    await expect(remove()).rejects.toThrow("Des versions de la variante drop ideas ne sont pas encore sur StemHub.");
    expect(server.deleteBranch).not.toHaveBeenCalled();
});
