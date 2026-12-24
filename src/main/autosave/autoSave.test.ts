// @vitest-environment node
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AutoSave, isCheckedAtStart, SeenMark, WantedFiles, type AutoSaveOptions } from ".";
import { ApiError, networkError, signedOutError } from "../api/errors";
import { isInside } from "../files/folderFiles";
import { SaveQueue, SaveStore } from "../saves";
import { fakeServer, MAIN, ME, PROJECT } from "../saves/testServer";
import { WorkingCopies } from "../workingCopies";

let root: string;
let server: ReturnType<typeof fakeServer>;
let copies: WorkingCopies;
let queue: SaveQueue;
let auto: AutoSave;
let account: string;
let seen: SeenMark;
let wanted: WantedFiles;
const onSaved = vi.fn();
const onSaving = vi.fn();
const onNotSaved = vi.fn();

const write = (path: string, content: string) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    return file;
};
const open = async (more: Partial<AutoSaveOptions> = {}) => {
    copies = await WorkingCopies.open(join(root, "working-copies.json"));
    const users = { signedIn: async () => ({ account, api: server }), knownAccount: () => account };
    queue = await SaveQueue.open({ store: new SaveStore(join(root, "saves")), workingCopies: copies, documents: root, retryDelays: [1], ...users });
    seen = await SeenMark.open(join(root, "seen.json"));
    wanted = await WantedFiles.open(join(root, "wanted.json"));
    auto = new AutoSave({ queue, workingCopies: copies, seen, wanted, isWatched: (file) => isInside(file, join(root, "Projects")), retryMs: 20, onSaved, onSaving, onNotSaved, ...users, ...more });
};
const close = async () => {
    await auto.close();
    await queue.close();
};
/** The DAW saves. */
const save = (path: string, content: string) => {
    const file = write(path, content);
    auto.saved(file, statSync(file).mtimeMs);
    return file;
};
const settled = () =>
    vi.waitFor(() => {
        expect(auto.list().filter(({ state }) => state !== "unsure")).toEqual([]);
        expect(queue.list()).toEqual([]);
    }, 5000);
/** Each branch's name, and how many versions it has, by project. */
const history = () =>
    [...server.projects.values()].map(({ id, name }) => [
        name,
        ...[...server.branches].filter(([, { project = PROJECT }]) => project === id).map(([branch, { name: branchName }]) => `${branchName.replace(/ .*/, " (new)")}: ${server.messagesOf(branch).length}`),
    ]);
/** Known already, with one version. */
const known = async (path: string, content = "first") => {
    const file = write(path, content);
    await copies.set({ file, account: ME, project_id: PROJECT, branch_id: MAIN, version_id: null, sha256: null, approved_outside: [] });
    auto.saved(file, statSync(file).mtimeMs);
    await settled();
    return file;
};

beforeEach(async () => {
    root = realpathSync.native(mkdtempSync(join(tmpdir(), "stemhub-auto-")));
    server = fakeServer();
    account = ME;
    await open();
});
afterEach(async () => {
    await close();
    for (const mock of [onSaved, onSaving, onNotSaved]) mock.mockReset();
    rmSync(root, { recursive: true, force: true });
});

describe("a project the app knows", () => {
    it("gets a version for each save that changed something", async () => {
        const file = await known("Projects/Night Drive.flp");
        save("Projects/Night Drive.flp", "second");
        await settled();
        auto.saved(file, statSync(file).mtimeMs);
        await settled();
        expect(history()).toEqual([["Night Drive", "main: 2"]]);
        expect(onSaved).toHaveBeenCalledTimes(2);
        expect(onSaved.mock.calls[1]![0]).toMatchObject({ newProject: null, save: { project_file: file } });
    });

    it("is saved at once, even while the server doesn't answer about another file", async () => {
        const file = await known("Projects/Night Drive.flp");
        server.listProjects.mockReturnValueOnce(new Promise(() => undefined));
        save("Projects/Other.flp", "other");
        await vi.waitFor(() => expect(server.listProjects).toHaveBeenCalled());
        save("Projects/Night Drive.flp", "second");
        await vi.waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
        expect(copies.find(file)?.sha256).not.toBeNull();
    });

    it("says why it can't be saved, until it can", async () => {
        const file = await known("Projects/Night Drive.flp");
        account = randomUUID();
        save("Projects/Night Drive.flp", "second");
        await vi.waitFor(() => expect(auto.list()).toMatchObject([{ file, state: "waiting", candidates: [], problem: expect.stringMatching(/un autre compte StemHub/) }]));
        account = ME;
        auto.wake();
        await settled();
        expect(history()).toEqual([["Night Drive", "main: 2"]]);
    });
});

describe("a version announced before it is made", () => {
    /** The DAW is saving. */
    const announce = async (file: string, content: string) => {
        writeFileSync(file, content);
        await auto.announce(file, statSync(file).mtimeMs);
        return onSaving.mock.lastCall?.[0].versionId as string;
    };

    it("is made with the id told", async () => {
        const file = await known("Projects/Night Drive.flp");
        const versionId = await announce(file, "second");
        expect(onSaving).toHaveBeenCalledExactlyOnceWith({ versionId, file, dawName: "FL Studio" });
        expect(onSaved).toHaveBeenCalledOnce();
        auto.saved(file, statSync(file).mtimeMs);
        await settled();
        expect(onSaved.mock.lastCall![0].save.version.version_id).toBe(versionId);
        expect(onNotSaved).not.toHaveBeenCalled();
    });

    it("isn't for a file that didn't change, was saved long ago, or doesn't become a version at once", async () => {
        const file = await known("Projects/Night Drive.flp");
        await auto.announce(file, Date.now());
        writeFileSync(file, "second");
        await auto.announce(file, Date.now() - 120_000);
        await auto.announce(write("Projects/Unknown.flp", "new"), Date.now());
        auto.pause(Date.now() + 60_000);
        await auto.announce(file, Date.now());
        auto.pause(null);
        account = randomUUID();
        await auto.announce(file, Date.now());
        account = ME;
        await copies.set({ ...copies.find(file)!, stopped: true });
        await auto.announce(file, Date.now());
        expect(onSaving).not.toHaveBeenCalled();
    });

    it("is taken back when there is nothing to save after all", async () => {
        const file = await known("Projects/Night Drive.flp");
        const gone = await announce(file, "second");
        auto.unsaved(file);
        expect(onNotSaved).toHaveBeenLastCalledWith(gone, null);
        const same = await announce(file, "second");
        writeFileSync(file, "first");
        auto.saved(file, Date.now());
        await vi.waitFor(() => expect(onNotSaved).toHaveBeenLastCalledWith(same, null));
        const paused = await announce(file, "third");
        auto.pause(Date.now() + 60_000);
        auto.saved(file, Date.now());
        expect(onNotSaved).toHaveBeenLastCalledWith(paused, null);
        expect(onNotSaved).toHaveBeenCalledTimes(3);
        expect(onSaved).toHaveBeenCalledOnce();
    });

    it("tells why it couldn't be made", async () => {
        const file = await known("Projects/Night Drive.flp");
        const versionId = await announce(file, "second");
        account = randomUUID();
        auto.saved(file, Date.now());
        await vi.waitFor(() => expect(onNotSaved).toHaveBeenCalledExactlyOnceWith(versionId, expect.stringMatching(/un autre compte StemHub/)));
    });

    it("isn't told once the file was dealt with", async () => {
        const file = await known("Projects/Night Drive.flp");
        writeFileSync(file, "second");
        const announcing = auto.announce(file, Date.now());
        auto.saved(file, Date.now());
        await announcing;
        await settled();
        expect(onSaving).not.toHaveBeenCalled();
        expect(onSaved).toHaveBeenCalledTimes(2);
    });
});

describe("a file it doesn't know", () => {
    it("becomes a new project, in a watched folder", async () => {
        const file = save("Projects/untitled 7.flp", "idea");
        await settled();
        save("Projects/untitled 7.flp", "better idea");
        await settled();
        expect(history()).toEqual([["Night Drive", "main: 0"], ["untitled 7", "main: 2"]]);
        expect(onSaved.mock.calls.map(([{ newProject }]) => newProject?.name)).toEqual(["untitled 7", undefined]);
        expect(copies.find(file)).toMatchObject({ account: ME });
    });

    it("is left alone anywhere else", async () => {
        save("Desktop/Private.flp", "mine");
        await settled();
        expect(server.createProject).not.toHaveBeenCalled();
        expect(auto.list()).toEqual([]);
    });

    it("goes on with a project it is a copy of", async () => {
        await known("Projects/Night Drive.flp");
        const copy = join(root, "Desktop", "Copy.flp");
        mkdirSync(dirname(copy));
        copyFileSync(join(root, "Projects", "Night Drive.flp"), copy);
        auto.saved(copy, statSync(copy).mtimeMs);
        await settled();
        expect(copies.find(copy)?.project_id).toBe(PROJECT);
        expect(history()).toEqual([["Night Drive", "main: 1"]]);
        save("Desktop/Copy.flp", "changed");
        await settled();
        expect(history()).toEqual([["Night Drive", "main: 2"]]);
        // The first file is now behind: nothing is put over the copy's version.
        save("Projects/Night Drive.flp", "changed too");
        await settled();
        expect(history()).toEqual([["Night Drive", "main: 2", "variante (new): 1"]]);
    });

    it("goes on with the project it is a new version of", async () => {
        await known("Projects/Night Drive.flp");
        save("Projects/Night Drive_2.flp", "second");
        save("Projects/night drive_3.flp", "third");
        await settled();
        expect(history()).toEqual([["Night Drive", "main: 3"]]);
    });

    it("follows a new project saved again under its next name, even before the first is sent", async () => {
        save("Projects/Idea.flp", "one");
        save("Projects/Idea_2.flp", "two");
        await settled();
        expect(history()).toEqual([["Night Drive", "main: 0"], ["Idea", "main: 2"]]);
    });

    it("takes a save made as it starts for a new one, though its date is a little behind", async () => {
        const file = write("Projects/Idea.flp", "one");
        auto.saved(file, Date.now() - 1_000);
        await settled();
        expect(history()[1]).toEqual(["Idea", "main: 1"]);
    });

    it("goes on with the project of its name that has this very file", async () => {
        await known("Projects/Night Drive.flp");
        for (let i = 0; i < 120; i += 1) server.push(MAIN);
        rmSync(join(root, "working-copies.json"));
        await close();
        // Another computer.
        await open();
        const file = save("Projects/night drive.flp", "first");
        await settled();
        expect(copies.find(file)).toMatchObject({ project_id: PROJECT, branch_id: MAIN });
        expect(copies.find(file)?.version_id).toBe([...server.versions.keys()][0]);
        expect(server.createProject).not.toHaveBeenCalled();
    });

    it("uses the empty project a network cut left", async () => {
        const id = randomUUID();
        server.projects.set(id, { id, name: "Idea", owner_id: ME });
        server.branches.set(randomUUID(), { name: "main", start: null, project: id });
        save("Projects/Idea.flp", "one");
        await settled();
        expect(history()).toEqual([["Night Drive", "main: 0"], ["Idea", "main: 1"]]);
    });

    it("waits for the network, then goes in order", async () => {
        server.listProjects.mockRejectedValueOnce(networkError("offline")).mockRejectedValueOnce(networkError("offline"));
        const file = save("Projects/Idea.flp", "one");
        await vi.waitFor(() => expect(auto.list()).toMatchObject([{ file, state: "waiting", candidates: [], problem: "Le serveur StemHub ne répond pas." }]));
        save("Projects/Idea_2.flp", "two");
        await settled();
        expect(server.projects.size).toBe(2);
        expect(history()[1]).toEqual(["Idea", "main: 2"]);
    });

    it("keeps the order when the network comes back between two tries", async () => {
        await close();
        // Only what happens here makes it try again.
        await open({ retryMs: 60_000 });
        const offline = () => server.listProjects.mockRejectedValueOnce(networkError("offline"));
        const waiting = () => auto.list().map(({ file, state, problem }) => [basename(file), state, problem]);
        const problem = "Le serveur StemHub ne répond pas.";
        offline();
        save("Projects/Idea.flp", "one");
        await vi.waitFor(() => expect(waiting()).toEqual([["Idea.flp", "waiting", problem]]));
        offline();
        save("Projects/Idea_2.flp", "two");
        await vi.waitFor(() => expect(waiting()).toEqual([["Idea.flp", "waiting", problem], ["Idea_2.flp", "waiting", problem]]));
        expect(server.listProjects).toHaveBeenCalledTimes(2);
        save("Projects/Idea_3.flp", "three");
        await settled();
        expect(history()).toEqual([["Night Drive", "main: 0"], ["Idea", "main: 3"]]);
    });

    it("goes on with its project offline too", async () => {
        await known("Projects/Night Drive.flp");
        await close();
        await open({ signedIn: () => Promise.reject(networkError("offline")) });
        save("Projects/Night Drive_2.flp", "second");
        await settled();
        expect(history()).toEqual([["Night Drive", "main: 2"]]);
    });

    it("waits for a sign-in, and for the plugin's projects", async () => {
        await close();
        let isReady = false;
        const signedIn = vi.fn(async () => ({ account, api: server })).mockRejectedValueOnce(signedOutError());
        await open({ isReady: () => isReady, signedIn, retryMs: 60_000 });
        save("Projects/Idea.flp", "one");
        await vi.waitFor(() => expect(auto.list()[0]?.problem).toMatch(/se prépare encore/));
        expect(signedIn).not.toHaveBeenCalled();
        isReady = true;
        auto.wake();
        await vi.waitFor(() => expect(auto.list()[0]?.problem).toMatch(/session est terminée/));
        auto.wake();
        await settled();
        expect(history()[1]).toEqual(["Idea", "main: 1"]);
    });

    it("is forgotten once it is gone", async () => {
        await close();
        await open({ retryMs: 60_000 });
        server.listProjects.mockRejectedValueOnce(networkError("offline"));
        const file = save("Projects/Idea.flp", "one");
        await vi.waitFor(() => expect(auto.list()[0]?.problem).not.toBeNull());
        renameSync(file, join(root, "Projects", "Renamed.flp"));
        auto.wake();
        await settled();
        expect(server.createProject).not.toHaveBeenCalled();
    });
});

describe("a file it isn't sure about", () => {
    const asked = async () => {
        await vi.waitFor(() => expect(auto.list()[0]?.state).toBe("unsure"));
        return auto.list()[0]!;
    };

    it.each([
        ["Projects/Night Drive final.flp", "a longer name"],
        ["Projects/Night Drive_140.flp", "a number that doesn't follow"],
        ["Elsewhere/Night Drive.flp", "the name of a project"],
    ])("asks about %s: %s", async (path) => {
        await known("Projects/Night Drive.flp");
        const file = save(path, "changed");
        const from = path.startsWith("Projects") ? join(root, "Projects", "Night Drive.flp") : null;
        expect(await asked()).toEqual({ file, state: "unsure", problem: null, askedFor: ME, candidates: [{ projectId: PROJECT, projectName: "Night Drive", isShared: false, from }] });
        expect(history()).toEqual([["Night Drive", "main: 1"]]);
        // Saved again meanwhile: the answer saves it as it is now.
        save(path, "changed again");
        await expect(auto.answer(file, randomUUID())).rejects.toThrow("no such project");
        await auto.answer(file, PROJECT);
        await settled();
        expect(history()).toEqual([["Night Drive", "main: 2"]]);
        expect(onSaved).toHaveBeenCalledTimes(2);
    });

    it("asks about a project renamed in its folder, and can make it a new one", async () => {
        const file = await known("Projects/Night Drive.flp");
        renameSync(file, join(root, "Projects", "Sunrise.flp"));
        const renamed = save("Projects/Sunrise.flp", "changed");
        expect((await asked()).candidates).toHaveLength(1);
        await auto.answer(renamed, null);
        await settled();
        expect(history()).toEqual([["Night Drive", "main: 1"], ["Sunrise", "main: 1"]]);
    });

    it("asks the next user again, about their own projects", async () => {
        const mine = await known("Projects/Night Drive.flp");
        rmSync(mine);
        const file = save("Projects/Sunrise.flp", "changed");
        await asked();
        // Someone else signed in: the first one's question isn't for them.
        account = randomUUID();
        await auto.answer(file, PROJECT);
        await auto.answer(file, null);
        expect(copies.find(file)).toBeNull();
        auto.wake();
        await settled();
        expect(copies.find(file)?.account).toBe(account);
        expect(history().at(-1)).toEqual(["Sunrise", "main: 1"]);
    });

    it("never makes the project of one user for the next", async () => {
        await close();
        await open({ retryMs: 60_000 });
        const file = write("Projects/Idea.flp", "one");
        auto.saved(file, Date.now() - 3_600_000);
        await asked();
        server.createProject.mockRejectedValueOnce(networkError("offline"));
        await auto.answer(file, null);
        await vi.waitFor(() => expect(auto.list()[0]?.problem).not.toBeNull());
        account = randomUUID();
        auto.wake();
        expect((await asked()).askedFor).toBe(account);
        expect(server.createProject).toHaveBeenCalledOnce();
    });

    it("leaves a file alone that isn't in question", async () => {
        await close();
        await open({ retryMs: 60_000 });
        server.listProjects.mockRejectedValueOnce(networkError("offline"));
        const file = save("Elsewhere/Private.flp", "one");
        await vi.waitFor(() => expect(auto.list()[0]?.problem).not.toBeNull());
        await auto.answer(file, null);
        auto.wake();
        await settled();
        expect(server.createProject).not.toHaveBeenCalled();
    });

    it("tells whose project it may be", async () => {
        const [project] = [...server.projects.values()];
        server.projects.set(PROJECT, { ...project!, owner_id: randomUUID() });
        save("Projects/Night Drive.flp", "mine");
        expect((await asked()).candidates).toEqual([{ projectId: PROJECT, projectName: "Night Drive", isShared: true, from: null }]);
    });

    it("doesn't ask for names that only look alike", async () => {
        await known("Projects/Night Drive.flp");
        save("Projects/Night Driver.flp", "another song");
        await settled();
        expect(history()).toEqual([["Night Drive", "main: 1"], ["Night Driver", "main: 1"]]);
    });

    it("never puts a file of unknown origin over someone else's version", async () => {
        server.push(MAIN);
        const file = save("Projects/Night Drive.flp", "old");
        await asked();
        await auto.answer(file, PROJECT);
        await settled();
        expect(history()).toEqual([["Night Drive", "main: 1", "variante (new): 1"]]);
    });

    it("asks before sending a project saved while the app was closed", async () => {
        const file = write("Projects/Idea.flp", "one");
        const before = new Date(Date.now() - 3_600_000);
        utimesSync(file, before, before);
        auto.saved(file, before.getTime());
        expect(await asked()).toMatchObject({ candidates: [] });
        expect(server.createProject).not.toHaveBeenCalled();
        await auto.answer(file, null);
        await settled();
        expect(history()[1]).toEqual(["Idea", "main: 1"]);
    });

    it("makes one project, however many times the network is cut", async () => {
        const file = await known("Projects/Night Drive.flp");
        rmSync(file);
        const other = save("Projects/Night Drive final.flp", "another song");
        await asked();
        for (let i = 0; i < 3; i += 1) server.listBranches.mockRejectedValueOnce(networkError("offline"));
        await auto.answer(other, null);
        await settled();
        expect(server.createProject).toHaveBeenCalledOnce();
    });

    it("never takes two songs of the same name for one, even while the first isn't sent", async () => {
        server.checkMissing.mockRejectedValue(networkError("offline"));
        save("Projects/a/Idea.flp", "a song");
        await vi.waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
        const other = save("Projects/b/Idea.flp", "another song");
        expect((await asked()).candidates).toHaveLength(1);
        expect(copies.find(other)).toBeNull();
    });

    it("never takes a project just made for another song, nor another user's", async () => {
        await close();
        await open({ retryMs: 60_000 });
        const file = await known("Projects/a/Night Drive.flp");
        rmSync(file);
        const first = save("Projects/a/Idea.flp", "a song");
        await asked();
        const failure = new ApiError("server", "The server failed.", { retryable: true });
        // Again when the other song is saved.
        server.listBranches.mockRejectedValueOnce(failure).mockRejectedValueOnce(failure);
        await auto.answer(first, null);
        await vi.waitFor(() => expect(auto.list()[0]?.problem).toMatch(/failed/));
        const other = save("Projects/b/Idea.flp", "another song");
        await vi.waitFor(() => expect(auto.list().find((one) => one.file === other)?.state).toBe("unsure"));
        const made = [...server.projects.values()].at(-1)!;
        server.projects.set(made.id, { ...made, owner_id: randomUUID() });
        made.owner_id = randomUUID();
        auto.wake();
        await settled();
        expect(copies.find(first)?.project_id).not.toBe(made.id);
        expect(server.createProject).toHaveBeenCalledTimes(2);
    });

    it("asks no more once the user leaves it for later, or the file is gone", async () => {
        await close();
        await open();
        const old = (name: string) => {
            const file = write(`Projects/${name}`, name);
            auto.saved(file, Date.now() - 60_000);
            return file;
        };
        const [later, gone, stays] = [old("Later.flp"), old("Gone.flp"), old("Stays.flp")];
        await vi.waitFor(() => expect(auto.list().filter(({ state }) => state === "unsure")).toHaveLength(3));
        auto.dismiss(later);
        auto.dismiss(join(root, "Projects", "Nothing.flp"));
        rmSync(gone);
        await auto.dropGone();
        expect(auto.list().map(({ file }) => file)).toEqual([stays]);
        // Its next save is one like any other.
        save("Projects/Later.flp", "again");
        await settled();
        expect(history()[1]).toEqual(["Later", "main: 1"]);
    });

    it("keeps the question about a file whose folder isn't there: its drive may come back", async () => {
        await close();
        await open();
        const file = write("Projects/Disk/Song.flp", "one");
        auto.saved(file, Date.now() - 60_000);
        await vi.waitFor(() => expect(auto.list()[0]?.state).toBe("unsure"));
        renameSync(dirname(file), join(root, "Unplugged"));
        await auto.dropGone();
        expect(auto.list()).toHaveLength(1);
    });

    it("no longer asks once the file is known", async () => {
        await known("Projects/Night Drive.flp");
        const file = save("Projects/Night Drive final.flp", "changed");
        await asked();
        // By the plugin's record.
        await copies.add({ ...copies.find(join(root, "Projects", "Night Drive.flp"))!, file });
        auto.wake();
        await settled();
        expect(auto.list()).toEqual([]);
        expect(history()).toEqual([["Night Drive", "main: 2"]]);
    });
});

describe("a project the user stopped", () => {
    const stopped = async () => {
        const file = await known("Projects/Night Drive.flp");
        await copies.set({ ...copies.find(file)!, stopped: true });
        return file;
    };

    it("gets no more versions, nor do its copies and its next files", async () => {
        await stopped();
        await settled();
        const before = server.messagesOf(MAIN).length;
        save("Projects/Night Drive.flp", "more");
        save("Projects/Night Drive_2.flp", "next");
        await settled();
        expect(server.messagesOf(MAIN)).toHaveLength(before);
        expect(copies.find(join(root, "Projects", "Night Drive_2.flp"))).toMatchObject({ project_id: PROJECT, stopped: true });
        expect(server.projects.size).toBe(1);
    });

    it("goes on with another file still followed", async () => {
        const file = await stopped();
        const copy = write("Projects/Again/Night Drive.flp", "first");
        await copies.set({ ...copies.find(file)!, file: copy, stopped: false });
        const third = save("Projects/Third/Night Drive.flp", "first");
        await settled();
        expect(copies.find(third)?.stopped).toBeFalsy();
    });
});

describe("a project the user took off the list", () => {
    it("doesn't come back with a save that waited for the end of a pause", async () => {
        const file = await known("Projects/Night Drive.flp");
        auto.pause(Date.now() + 60_000);
        save("Projects/Night Drive.flp", "second");
        await copies.remove(() => true);
        auto.drop([file]);
        auto.pause(null);
        await settled();
        expect(copies.list()).toEqual([]);
        expect(server.createProject).not.toHaveBeenCalled();
        expect(history()).toEqual([["Night Drive", "main: 1"]]);
    });

    it("doesn't come back when it is taken off while a save of it is being made", async () => {
        const file = await known("Projects/Night Drive.flp");
        const saving = vi.spyOn(queue, "save").mockImplementationOnce(async (asked) => {
            await copies.remove(() => true);
            return queue.save(asked);
        });
        save("Projects/Night Drive.flp", "second");
        await vi.waitFor(() => expect(saving).toHaveBeenCalledTimes(2));
        await settled();
        expect(auto.list()).toEqual([]);
        expect(copies.find(file)).toBeNull();
    });
});

describe("a copy to listen to", () => {
    const listened = async () => {
        const file = await known("Projects/Night Drive (V1)/Night Drive.flp");
        await copies.set({ ...copies.find(file)!, listen_only: true });
        return file;
    };

    it("gets no versions, nor do its next files", async () => {
        await listened();
        await settled();
        const before = server.messagesOf(MAIN).length;
        save("Projects/Night Drive (V1)/Night Drive.flp", "more");
        save("Projects/Night Drive (V1)/Night Drive_2.flp", "next");
        await settled();
        expect(server.messagesOf(MAIN)).toHaveLength(before);
        expect(copies.find(join(root, "Projects", "Night Drive (V1)", "Night Drive_2.flp"))).toMatchObject({ project_id: PROJECT, listen_only: true });
    });

    it("stays without versions out of its folder when the user stopped the project", async () => {
        const file = await listened();
        await copies.set({ ...copies.find(file)!, file: join(root, "Projects", "Song.flp"), listen_only: false, stopped: true });
        const taken = save("Projects/Night Drive.flp", "first");
        await settled();
        expect(copies.find(taken)).toMatchObject({ project_id: PROJECT, stopped: true });
    });

    it("gets versions once it is taken out of its folder", async () => {
        await listened();
        const taken = save("Projects/Night Drive.flp", "first");
        await settled();
        expect(copies.find(taken)).toMatchObject({ project_id: PROJECT });
        expect(copies.find(taken)).not.toHaveProperty("listen_only");
    });
});

describe("a pause", () => {
    it("makes no version, then one of each file as it is at the end", async () => {
        const file = await known("Projects/Song.flp");
        onSaved.mockReset();
        auto.pause(Date.now() + 60_000);
        expect(auto.pausedUntil).toBeGreaterThan(Date.now());
        save("Projects/Song.flp", "second");
        save("Projects/Song.flp", "third");
        save("Projects/New.flp", "new");
        auto.wake();
        await new Promise((resolve) => setTimeout(resolve, 60));
        expect(onSaved).not.toHaveBeenCalled();
        expect(auto.list().map((item) => item.file)).toEqual([file, join(root, "Projects/New.flp")]);
        auto.pause(null);
        expect(auto.pausedUntil).toBeNull();
        await settled();
        expect(onSaved).toHaveBeenCalledTimes(2);
        expect(server.messagesOf(MAIN)).toHaveLength(2);
    });

    it("ends by itself, and can be made longer", async () => {
        const onChange = vi.fn();
        await close();
        await open({ onChange });
        await known("Projects/Song.flp");
        onSaved.mockReset();
        auto.pause(Date.now() + 20);
        auto.pause(Date.now() + 150);
        save("Projects/Song.flp", "second");
        await new Promise((resolve) => setTimeout(resolve, 60));
        expect(onSaved).not.toHaveBeenCalled();
        onChange.mockClear();
        await vi.waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
        expect(auto.pausedUntil).toBeNull();
        expect(onChange).toHaveBeenCalled();
    });

    it("holds back a file whose project was being looked for when it started", async () => {
        const asked = Promise.withResolvers<void>();
        server.listProjects.mockImplementationOnce(async () => {
            await asked.promise;
            return [...server.projects.values()];
        });
        const file = save("Projects/New.flp", "one");
        await vi.waitFor(() => expect(server.listProjects).toHaveBeenCalled());
        auto.pause(Date.now() + 60_000);
        asked.resolve();
        await vi.waitFor(() => expect(copies.find(file)).not.toBeNull());
        await new Promise((resolve) => setTimeout(resolve, 40));
        expect(onSaved).not.toHaveBeenCalled();
        auto.pause(null);
        await settled();
        expect(onSaved).toHaveBeenCalledOnce();
    });

    it("ends on time after the computer slept", async () => {
        await known("Projects/Song.flp");
        onSaved.mockReset();
        const now = vi.spyOn(Date, "now");
        const start = performance.timeOrigin + performance.now();
        auto.pause(Date.now() + 60_000);
        save("Projects/Song.flp", "second");
        // It slept 59.9 s of these: the timers don't know.
        now.mockImplementation(() => performance.timeOrigin + performance.now() + 59_900);
        auto.wake();
        expect(onSaved).not.toHaveBeenCalled();
        await vi.waitFor(() => expect(onSaved).toHaveBeenCalledOnce(), 2_000);
        expect(performance.timeOrigin + performance.now() - start).toBeGreaterThan(50);
        now.mockRestore();
    });

    it("loses nothing if the app is closed meanwhile", async () => {
        const file = await known("Projects/Song.flp");
        auto.pause(Date.now() + 60_000);
        save("Projects/Song.flp", "second");
        await close();
        await open();
        // As the watcher does at each start, for a file it knows.
        expect(isCheckedAtStart(copies.find(file))).toBe(true);
        auto.saved(file, statSync(file).mtimeMs);
        await settled();
        expect(server.messagesOf(MAIN)).toHaveLength(2);
    });
});

describe("the files checked at each start", () => {
    it.each([
        ["one with a save to compare it with", { version_id: "v", sha256: "s" }, true],
        ["one whose first save was discarded", { version_id: null, sha256: null }, false],
        ["one the plugin saved, changed since", { version_id: "v", sha256: null }, false],
    ])("%s: %#", (_name, held, expected) => {
        expect(isCheckedAtStart({ file: "/Song.flp", account: ME, project_id: PROJECT, branch_id: MAIN, approved_outside: [], ...held })).toBe(expected);
    });

    it("no unknown one", () => expect(isCheckedAtStart(null)).toBe(false));
});

describe("the mark of the saves seen", () => {
    const markAfter = async (minutes: number) => {
        const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + minutes * 60_000);
        const set = vi.spyOn(seen, "set");
        await auto.close();
        now.mockRestore();
        return set.mock.calls.at(-1)?.[0] ?? null;
    };

    it("stays before a save that isn't made yet, and still while the app starts", async () => {
        const savedAt = Date.now();
        server.listProjects.mockRejectedValue(networkError("offline"));
        save("Projects/Idea.flp", "one");
        await vi.waitFor(() => expect(auto.list()[0]?.problem).not.toBeNull());
        expect(await markAfter(1)).toBeNull();
        expect(await markAfter(10)).toBeLessThanOrEqual(savedAt + 1000);
    });

    it("follows the time once everything is saved", async () => {
        await known("Projects/Night Drive.flp");
        const start = Date.now();
        expect(await markAfter(10)).toBeGreaterThan(start + 7 * 60_000);
    });

    it("starts now at the first run, or when it can't be read", async () => {
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const start = Date.now();
        writeFileSync(join(root, "mark.json"), "not json");
        expect((await SeenMark.open(join(root, "mark.json"))).atStart).toBeGreaterThanOrEqual(start);
        expect(logged).toHaveBeenCalledOnce();
        const mark = await SeenMark.open(join(root, "mark.json"));
        await mark.set(5);
        expect((await SeenMark.open(join(root, "mark.json"))).atStart).toBe(5);
        logged.mockRestore();
    });
});

describe("the files the user wants on StemHub", () => {
    const LONG_AGO = Date.now() - 30 * 24 * 60 * 60_000;
    const old = (name: string, content = name) => ({ file: write(`Projects/${name}`, content), savedAt: LONG_AGO });

    it("become projects without a question, however old", async () => {
        await auto.send([old("Song.flp"), old("Song_2.flp"), old("Idea.flp")]);
        await settled();
        expect(history().slice(1)).toEqual([["Song", "main: 2"], ["Idea", "main: 1"]]);
        expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ savedAt: LONG_AGO }));
        expect(wanted.list()).toEqual([]);
    });

    it("aren't forgotten when the app quits before", async () => {
        await close();
        const offline = () => Promise.reject(networkError("offline"));
        await open({ signedIn: offline });
        await auto.send([old("Song.flp")]);
        await vi.waitFor(() => expect(auto.list()[0]?.problem).not.toBeNull());
        await close();
        await open();
        auto.wake();
        await settled();
        expect(history()[1]).toEqual(["Song", "main: 1"]);
        await vi.waitFor(async () => expect((await WantedFiles.open(join(root, "wanted.json"))).list()).toEqual([]));
    });

    it("never go to the next user, unless they save them", async () => {
        await close();
        let isReady = false;
        await open({ isReady: () => isReady });
        const { file } = old("Song.flp");
        await auto.send([{ file, savedAt: LONG_AGO }]);
        account = randomUUID();
        isReady = true;
        auto.wake();
        await vi.waitFor(() => expect(auto.list()).toEqual([]));
        expect(server.createProject).not.toHaveBeenCalled();
        // Its owner is back.
        account = ME;
        auto.wake();
        await settled();
        expect(history()[1]).toEqual(["Song", "main: 1"]);
    });

    it("wait for a drive that isn't plugged in, saying so", async () => {
        await close();
        await open({ retryMs: 60_000 });
        const file = join(process.platform === "win32" ? "Q:\\" : "/Volumes", `None ${randomUUID()}`, "Song.flp");
        await auto.send([{ file, savedAt: LONG_AGO }]);
        await vi.waitFor(() => expect(auto.list()).toMatchObject([{ file, state: "waiting", problem: expect.stringContaining("pas branché") }]));
        expect(wanted.list()).toHaveLength(1);
        // One that was deleted won't come back.
        await auto.send([{ file: join(root, "Projects", "Gone", "Song.flp"), savedAt: LONG_AGO }]);
        await vi.waitFor(() => expect(wanted.list()).toHaveLength(1));
    });

    it("aren't shown to the next user, who can't drop them either", async () => {
        await close();
        let isReady = false;
        await open({ isReady: () => isReady, retryMs: 60_000 });
        const one = old("Song.flp");
        await auto.send([one]);
        await vi.waitFor(() => expect(auto.list()[0]?.problem).toMatch(/se prépare encore/));
        account = randomUUID();
        expect(auto.list()).toEqual([]);
        expect(auto.isOthers(one.file)).toBe(true);
        isReady = true;
        // The next one saves it, isn't sure, and leaves it for later.
        auto.saved(one.file, LONG_AGO);
        await vi.waitFor(() => expect(auto.list()[0]?.state).toBe("unsure"));
        auto.dismiss(one.file);
        expect(auto.list()).toEqual([]);
        account = ME;
        expect(auto.isOthers(one.file)).toBe(false);
        auto.wake();
        await settled();
        expect(history()[1]).toEqual(["Song", "main: 1"]);
        expect(wanted.list()).toEqual([]);
    });

    it("are still wanted when their save is noticed first", async () => {
        await close();
        const one = old("Song.flp");
        await (await WantedFiles.open(join(root, "wanted.json"))).add([one], ME);
        let isReady = false;
        await open({ isReady: () => isReady, retryMs: 60_000 });
        auto.saved(one.file, one.savedAt);
        await vi.waitFor(() => expect(auto.list()[0]?.problem).not.toBeNull());
        isReady = true;
        auto.wake();
        await settled();
        expect(history()[1]).toEqual(["Song", "main: 1"]);
    });

    it("don't miss that the app is ready while they are put aside", async () => {
        await close();
        let isReady = false;
        await open({ isReady: () => isReady, retryMs: 60_000, onChange: () => {
            if (isReady || auto.list().every(({ problem }) => problem === null)) return;
            isReady = true;
            auto.wake();
        } });
        await auto.send([old("Song.flp"), old("Idea.flp"), old("Tape.flp")]);
        await settled();
        expect(history().slice(1).map(([name]) => name)).toEqual(["Song", "Idea", "Tape"]);
    });

    it("are left alone when nobody is signed in", async () => {
        await close();
        await open({ knownAccount: () => null });
        await expect(auto.send([old("Song.flp")])).rejects.toThrow("session est terminée");
        expect(wanted.list()).toEqual([]);
    });
});

describe("WantedFiles", () => {
    it("goes on without a record it can't read or write", async () => {
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        write("broken/wanted.json", "{");
        expect((await WantedFiles.open(join(root, "broken", "wanted.json"))).list()).toEqual([]);
        const files = await WantedFiles.open(join(root, "broken", "wanted.json", "x.json"));
        await files.add([{ file: "/a.flp", savedAt: 1 }], ME);
        expect(files.list()).toEqual([{ file: "/a.flp", savedAt: 1, account: ME }]);
        expect(logged).toHaveBeenCalled();
        logged.mockRestore();
    });
});
