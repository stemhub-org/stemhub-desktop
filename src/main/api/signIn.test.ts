// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { exchangeCode } from "./signIn";

const answer = (body: string, status = 200) => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(body, { status }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
};
const exchange = () => exchangeCode({ baseUrl: "https://api.example/", appVersion: "1.2.3" }, "a.b.c", "verifier");
afterEach(() => vi.unstubAllGlobals());

describe("exchangeCode", () => {
    it("gives the session's token", async () => {
        const fetchMock = answer(JSON.stringify({ access_token: "token", token_type: "bearer" }));
        expect(await exchange()).toBe("token");
        const [url, init] = fetchMock.mock.lastCall!;
        expect(url).toBe("https://api.example/auth/app/token");
        expect(JSON.parse(init!.body as string)).toEqual({ code: "a.b.c", verifier: "verifier" });
        expect(new Headers(init!.headers).get("X-StemHub-App-Version")).toBe("1.2.3");
    });

    it.each([
        ["the server's refusal", '{"detail":"This sign-in has expired. Try again from the app."}', 400, "refused"],
        ["an app too old", '{"detail":{"error":"app_update_required","minimum_version":"2.0.0"}}', 426, "app_update_required"],
        ["another server's answer", "<html>", 200, "unexpected_answer"],
        ["an answer without a token", "{}", 200, "unexpected_answer"],
    ])("reports %s", async (_name, body, status, kind) => {
        answer(body, status);
        await expect(exchange()).rejects.toMatchObject({ kind });
    });

    it("reports a server that can't be reached", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
        await expect(exchange()).rejects.toMatchObject({ kind: "network" });
    });
});
