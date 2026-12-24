// Signs in through the user's browser: with Google, their password manager, or the session
// they already have there. The app keeps a secret and opens the website with its hash. The
// link that comes back has a code that only works with that secret, so a link nobody asked
// for, or one another app caught, gives nothing (stemhub/backend/src/stemhub/app_sign_in.py).
import { createHash, randomBytes } from "node:crypto";
import { ApiError } from "./api/errors";
import { isAppUrl } from "./routes";
import type { Session } from "./session";
import { SESSION_CHANNELS } from "../shared/bridge";

export const SIGN_IN_CHANNEL = SESSION_CHANNELS.signInWithBrowser;
/** The website remembers it as long (stemhub/frontend/lib/appSignIn.ts). */
const LIFETIME_MS = 10 * 60_000;

interface Waiting {
    verifier: string;
    until: number;
    /** Lets the page that asked go. */
    answer(problem: string | null): void;
}

interface Options {
    session: Pick<Session, "token" | "save"> & { onChange(listener: () => void): void };
    siteUrl: string;
    /** In the browser. */
    open(url: string): Promise<unknown>;
    exchange(code: string, verifier: string): Promise<string>;
}

/** What a link did. A problem is for the user, wherever they are: the page that asked may be gone. */
export type LinkResult = { isSignedIn: boolean; problem: string | null };
const failed = (problem: string): LinkResult => ({ isSignedIn: false, problem });
const START_AGAIN = "Clique à nouveau sur « Se connecter via le navigateur » dans l’app.";

export class BrowserSignIn {
    private waiting: Waiting | null = null;

    constructor(private readonly options: Options) {
        // Signed in, here or another way.
        options.session.onChange(() => this.end());
    }

    /** Ends with why the browser didn't open, or null: signed in, or no longer wanted. */
    start(): Promise<string | null> {
        // Asked again: a page already open in the browser must still work.
        const verifier = this.current()?.verifier ?? randomBytes(32).toString("base64url");
        this.end();
        const url = new URL("/auth/app", this.options.siteUrl);
        url.searchParams.set("challenge", createHash("sha256").update(verifier).digest("base64url"));
        return new Promise((answer) => {
            this.waiting = { verifier, until: Date.now() + LIFETIME_MS, answer };
            this.options.open(url.toString()).catch((error: unknown) => {
                console.error("Couldn't open the browser:", error);
                answer("Ton navigateur n’a pas pu s’ouvrir. Connecte-toi avec ton email.");
            });
        });
    }

    /** The browser gave a code. */
    async finish(code: string): Promise<LinkResult> {
        const waiting = this.current();
        if (!waiting) {
            this.end();
            // The link was opened twice, or the app was closed meanwhile and forgot its secret.
            return this.isSignedIn() ? { isSignedIn: true, problem: null } : failed(`Cette connexion a expiré. ${START_AGAIN}`);
        }
        try {
            const token = await this.options.exchange(code, waiting.verifier);
            // Signed in or out another way meanwhile. A second click on the button changes nothing.
            if (this.waiting?.verifier !== waiting.verifier) return { isSignedIn: this.isSignedIn(), problem: null };
            this.options.session.save(token, { remember: true });
            return { isSignedIn: true, problem: null };
        } catch (error) {
            // The link was opened twice, and the other one worked.
            if (this.isSignedIn()) return { isSignedIn: true, problem: null };
            if (error instanceof ApiError) return failed(error.message);
            console.error("Couldn't sign in with the browser:", error);
            return failed("Un problème est survenu. Réessaie.");
        }
    }

    private isSignedIn(): boolean {
        return this.options.session.token !== null;
    }

    private current(): Waiting | null {
        return this.waiting && Date.now() <= this.waiting.until ? this.waiting : null;
    }

    private end(): void {
        this.waiting?.answer(null);
        this.waiting = null;
    }
}

interface IpcEvent {
    senderFrame: { url: string } | null;
}

export function serveBrowserSignIn({ ipc, appOrigin, signIn }: {
    ipc: { handle(channel: string, listener: (event: IpcEvent) => Promise<string | null>): unknown };
    appOrigin: string;
    signIn: Pick<BrowserSignIn, "start">;
}): void {
    ipc.handle(SIGN_IN_CHANNEL, async (event) => (event.senderFrame !== null && isAppUrl(event.senderFrame.url, appOrigin) ? signIn.start() : null));
}
