// @vitest-environment node
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "./api/client";
import { networkError, signedOutError } from "./api/errors";
import { openSignedInUsers } from "./signedInUser";

const ME = randomUUID();
let root: string;
let file: string;
let session: { token: string | null };
const me = vi.fn();
const open = () => openSignedInUsers(file, session, () => ({ me }) as unknown as ApiClient);

beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "stemhub-user-"));
    file = join(root, "app", "user.json");
    session = { token: "first" };
    me.mockReset().mockResolvedValue({ id: ME });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("the user signed in", () => {
    it("is asked once, and still known offline after a restart", async () => {
        const users = await open();
        expect(users.knownAccount()).toBeNull();
        await users.signedIn();
        expect(await users.signedIn()).toMatchObject({ account: ME });
        expect(me).toHaveBeenCalledOnce();
        expect(readFileSync(file, "utf8")).not.toContain("first");
        me.mockRejectedValue(networkError("offline"));
        const reopened = await open();
        expect(reopened.knownAccount()).toBe(ME);
        await expect(reopened.signedIn()).rejects.toMatchObject({ kind: "network" });
    });

    it("isn't the next one", async () => {
        const users = await open();
        await users.signedIn();
        session.token = "second";
        expect(users.knownAccount()).toBeNull();
        expect((await open()).knownAccount()).toBeNull();
        session.token = null;
        expect(users.knownAccount()).toBeNull();
        await expect(users.signedIn()).rejects.toMatchObject({ kind: "signed_out" });
    });

    it("is the next one, when they sign in before the server answers", async () => {
        const users = await open();
        const next = randomUUID();
        me.mockImplementationOnce(async () => {
            session.token = "second";
            throw signedOutError(401);
        });
        me.mockResolvedValue({ id: next });
        expect(await users.signedIn()).toMatchObject({ token: "second", account: next });
    });

    it("is asked again when the record can't be read or written", async () => {
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        writeFileSync(join(root, "app"), "in the way");
        const users = await open();
        expect(await users.signedIn()).toMatchObject({ account: ME });
        expect(users.knownAccount()).toBe(ME);
        expect(logged).toHaveBeenCalled();
        logged.mockRestore();
    });
});
