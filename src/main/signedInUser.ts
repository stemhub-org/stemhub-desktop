// Whose session it is. Kept on the computer, so that the app still knows offline, after a restart.
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import type { ApiClient } from "./api/client";
import { signedOutError } from "./api/errors";
import { codeOf } from "./files/disk";
import type { Session } from "./session";

export interface SignedInUser {
    token: string;
    account: string;
    api: ApiClient;
}

export interface SignedInUsers {
    /** Asks the server, once per sign-in. */
    signedIn(): Promise<SignedInUser>;
    /** The account's id, or null when nobody is signed in or it was never asked. */
    knownAccount(): string | null;
}

/** `session` is the token's hash: the token itself is only ever written encrypted. */
const recordSchema = z.object({ format: z.literal(1), account: z.uuid(), session: z.string() });
type Known = Pick<z.infer<typeof recordSchema>, "account" | "session">;

const hashOf = (token: string): string => createHash("sha256").update(token).digest("hex");

export async function openSignedInUsers(
    file: string,
    session: Pick<Session, "token">,
    apiWith: (token: () => string | null) => ApiClient,
): Promise<SignedInUsers> {
    let known: Known | null = await read(file);
    let user: SignedInUser | null = null;
    const signedIn = async (): Promise<SignedInUser> => {
        const { token } = session;
        if (token === null) throw signedOutError();
        if (user?.token === token) return user;
        // Never goes on with the next user's session.
        const api = apiWith(() => (session.token === token ? token : null));
        const me = await api.me().catch((error: unknown) => {
            if (session.token === token) throw error;
            return null;
        });
        // Someone else signed in meanwhile.
        if (me === null || session.token !== token) return signedIn();
        const account = me.id;
        user = { token, account, api };
        known = { account, session: hashOf(token) };
        await write(file, known);
        return user;
    };
    return {
        signedIn,
        knownAccount: () => (known !== null && session.token !== null && known.session === hashOf(session.token) ? known.account : null),
    };
}

async function read(file: string): Promise<Known | null> {
    try {
        return recordSchema.parse(JSON.parse(await readFile(file, "utf8")));
    } catch (error) {
        if (codeOf(error) !== "ENOENT") console.error("Couldn't read who was signed in:", error);
        return null;
    }
}

/** Failing to isn't serious: the server is asked again. */
async function write(file: string, known: Known): Promise<void> {
    try {
        await mkdir(dirname(file), { recursive: true });
        await writeFile(`${file}.part`, JSON.stringify({ format: 1, ...known }), { mode: 0o600 });
        await rename(`${file}.part`, file);
    } catch (error) {
        console.error("Couldn't record who is signed in:", error);
    }
}
