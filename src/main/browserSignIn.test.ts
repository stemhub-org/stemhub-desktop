// @vitest-environment node
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api/errors";
import { BrowserSignIn, serveBrowserSignIn, SIGN_IN_CHANNEL } from "./browserSignIn";

let changed: () => void;
const session = { token: null as string | null, save: vi.fn((token: string) => { session.token = token; changed(); }), onChange: vi.fn((listener: () => void) => (changed = listener)) };
const open = vi.fn(async (_url: string) => undefined);
const exchange = vi.fn(async (_code: string, _verifier: string) => "token");
let signIn: BrowserSignIn;

beforeEach(() => {
    vi.clearAllMocks();
    session.token = null;
    signIn = new BrowserSignIn({ session, siteUrl: "https://stemhub.example", open, exchange });
});
afterEach(() => vi.useRealTimers());

const SIGNED_IN = { isSignedIn: true, problem: null };
const challengeOpened = () => new URL(open.mock.lastCall![0]).searchParams.get("challenge");

describe("BrowserSignIn", () => {
    it("opens the website, then signs in with the code it gives back", async () => {
        const answer = signIn.start();
        const url = new URL(open.mock.lastCall![0]);
        expect(url.origin + url.pathname).toBe("https://stemhub.example/auth/app");

        expect(await signIn.finish("a.b.c")).toEqual(SIGNED_IN);

        const [code, verifier] = exchange.mock.lastCall!;
        expect(code).toBe("a.b.c");
        expect(verifier).toMatch(/^[\w-]{43}$/);
        expect(challengeOpened()).toBe(createHash("sha256").update(verifier).digest("base64url"));
        // Auto-save needs a session that lasts.
        expect(session.save).toHaveBeenCalledWith("token", { remember: true });
        expect(await answer).toBeNull();
    });

    it("signs in once when the link is opened twice", async () => {
        void signIn.start();
        exchange.mockResolvedValueOnce("token").mockRejectedValueOnce(new ApiError("refused", "Expired."));
        expect(await Promise.all([signIn.finish("a.b.c"), signIn.finish("a.b.c")])).toEqual([SIGNED_IN, SIGNED_IN]);
        expect(await signIn.finish("a.b.c")).toEqual(SIGNED_IN);
        expect(exchange).toHaveBeenCalledTimes(2);
        expect(session.save).toHaveBeenCalledOnce();
    });

    it("says to start again when nothing waits, as after the app was closed", async () => {
        expect(await signIn.finish("a.b.c")).toEqual({ isSignedIn: false, problem: expect.stringContaining("Se connecter via le navigateur") });
        expect(exchange).not.toHaveBeenCalled();
    });

    it("says what went wrong, and still takes the next link", async () => {
        exchange.mockRejectedValueOnce(new ApiError("network", "Le serveur StemHub ne répond pas."));
        void signIn.start();
        expect(await signIn.finish("a.b.c")).toEqual({ isSignedIn: false, problem: "Le serveur StemHub ne répond pas." });
        expect(session.save).not.toHaveBeenCalled();
        expect(await signIn.finish("d.e.f")).toEqual(SIGNED_IN);
    });

    it("no longer waits after ten minutes, then takes a new secret", async () => {
        vi.useFakeTimers();
        const answer = signIn.start();
        const challenge = challengeOpened();
        vi.setSystemTime(Date.now() + 11 * 60_000);
        expect((await signIn.finish("a.b.c")).problem).toContain("a expiré");
        expect(await answer).toBeNull();
        expect(exchange).not.toHaveBeenCalled();
        void signIn.start();
        expect(challengeOpened()).not.toBe(challenge);
    });

    it("keeps its secret when asked again: the first page still works", async () => {
        const first = signIn.start();
        const challenge = challengeOpened();
        void signIn.start();
        expect(await first).toBeNull();
        expect(challengeOpened()).toBe(challenge);
        expect(await signIn.finish("a.b.c")).toEqual(SIGNED_IN);
    });

    it("gives up when the user signs in another way, even at the last moment", async () => {
        let answered = (_token: string) => {};
        exchange.mockReturnValueOnce(new Promise((resolve) => (answered = resolve)));
        const answer = signIn.start();
        const finishing = signIn.finish("a.b.c");
        session.token = "other";
        changed();
        answered("token");
        expect(await finishing).toEqual(SIGNED_IN);
        expect(await answer).toBeNull();
        expect(session.save).not.toHaveBeenCalled();
    });

    it("says when the browser can't be opened", async () => {
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        open.mockRejectedValueOnce(new Error("none"));
        expect(await signIn.start()).toContain("navigateur");
        exchange.mockRejectedValueOnce(new Error("bug"));
        expect((await signIn.finish("a.b.c")).problem).toBe("Un problème est survenu. Réessaie.");
        expect(logged).toHaveBeenCalledTimes(2);
    });

    it("only starts for the app's own pages", async () => {
        const handle = vi.fn();
        serveBrowserSignIn({ ipc: { handle }, appOrigin: "app://stemhub", signIn });
        const [channel, listener] = handle.mock.lastCall!;
        expect(channel).toBe(SIGN_IN_CHANNEL);
        for (const senderFrame of [null, { url: "https://evil.example/" }]) expect(await listener({ senderFrame })).toBeNull();
        expect(open).not.toHaveBeenCalled();
        void listener({ senderFrame: { url: "app://stemhub/login" } });
        expect(open).toHaveBeenCalledOnce();
    });
});
