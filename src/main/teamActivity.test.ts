// @vitest-environment node
import { expect, it, vi } from "vitest";
import type { Activity } from "./api/schemas";
import { networkError } from "./api/errors";
import { teamActivity } from "./teamActivity";

const item = (id: string, hour: number, actor: string | null, type = "version_saved"): Activity => ({
    id,
    type,
    occurred_at: `2026-12-23T${String(hour).padStart(2, "0")}:00:00Z`,
    actor: actor === null ? null : { id: actor, username: actor },
    branch: null,
    version: null,
    pull_request: null,
});
const signedInWith = (activities: Record<string, Activity[]>) => {
    const listActivity = vi.fn(async (id: string) => activities[id]!);
    const listProjects = async () => Object.keys(activities).map((id) => ({ id, name: `Song ${id}`, owner_id: "me" }));
    return { signedIn: async () => ({ account: "me", api: { listProjects, listActivity } }), listActivity };
};

it("keeps the latest events of the others, from every project", async () => {
    const { signedIn } = signedInWith({
        a: [item("own", 12, "me"), item("a2", 11, "maya"), item("a1", 8, "maya")],
        b: [item("unknown author", 12, null), item("new type", 12, "jb", "comment_added"), item("b2", 10, "jb"), item("b1", 9, "jb")],
        c: [],
    });
    const activity = await teamActivity(signedIn);
    expect(activity.map((one) => [one.item.id, one.projectId, one.projectName])).toEqual([
        ["a2", "a", "Song a"],
        ["b2", "b", "Song b"],
        ["b1", "b", "Song b"],
    ]);
});

it("doesn't ask about too many projects, and fails like any request", async () => {
    const { signedIn, listActivity } = signedInWith(Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`p${index}`, []])));
    expect(await teamActivity(signedIn)).toEqual([]);
    expect(listActivity).toHaveBeenCalledTimes(20);
    listActivity.mockRejectedValue(networkError("cut"));
    await expect(teamActivity(signedIn)).rejects.toMatchObject({ kind: "network" });
});

it("shows the other projects when one can't be read, and says what went wrong if it is a bug", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { signedIn, listActivity } = signedInWith({ gone: [], broken: [], a: [item("a1", 8, "maya")] });
    listActivity.mockRejectedValueOnce(networkError("cut")).mockRejectedValueOnce(new Error("bug"));
    expect((await teamActivity(signedIn)).map((one) => one.item.id)).toEqual(["a1"]);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
});
