// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { linkIn, readLink, registerLinks } from "./links";

const PROJECT = "0b8f3f0e-5c1c-4f3a-9d57-0c4c0b0f7a11";

describe("stemhub:// links", () => {
    it("reads those the app knows", () => {
        expect(readLink("stemhub://sign-in?code=eyJh.b-c_.d")).toEqual({ kind: "sign_in", code: "eyJh.b-c_.d" });
        expect(readLink(`stemhub://projects/${PROJECT}`)).toEqual({ kind: "project", projectId: PROJECT });
        // Windows can add a slash.
        expect(readLink("stemhub://sign-in/?code=a.b.c")).toEqual({ kind: "sign_in", code: "a.b.c" });
    });

    it("reads nothing in any other", () => {
        const others = ["", "nonsense", "stemhub://", "stemhub://sign-in", "stemhub://sign-in?code=", "stemhub://sign-in?code=a%20b", `stemhub://sign-in?code=${"a".repeat(3000)}`, "stemhub://sign-in/more?code=a.b.c", "stemhub://projects/../settings", `stemhub://projects/${PROJECT}/more`, "stemhub://projects/%2e%2e", `https://projects/${PROJECT}`, "stemhub://open?file=/etc/passwd"];
        for (const url of others) expect(readLink(url)).toBeNull();
    });

    it("finds the link the system started the app with", () => {
        expect(linkIn(["C:\\StemHub.exe", "--allow-file-access", "stemhub://sign-in?code=a.b.c"])).toBe("stemhub://sign-in?code=a.b.c");
        expect(linkIn(["C:\\StemHub.exe", "--x=stemhub://sign-in"])).toBeNull();
    });
});

describe("registerLinks", () => {
    const registered = (isPackaged: boolean, platform: NodeJS.Platform) => {
        const setAsDefaultProtocolClient = vi.fn();
        registerLinks({ isPackaged, setAsDefaultProtocolClient }, platform, "/bin/app", ["/bin/app", "."]);
        return setAsDefaultProtocolClient.mock.calls;
    };

    it("makes the installed app the one that opens them, on Windows", () => {
        // After "--", nothing in a link can pass for one of the app's options.
        expect(registered(true, "win32")).toEqual([["stemhub", "/bin/app", ["--"]]]);
    });

    it("works on Windows while developing too", () => {
        expect(registered(false, "win32")).toEqual([["stemhub", "/bin/app", [expect.stringMatching(/^(\/|[A-Z]:)/), "--"]]]);
    });

    it("leaves it to macOS, which reads the installed app", () => {
        expect(registered(true, "darwin")).toEqual([]);
        expect(registered(false, "darwin")).toEqual([]);
    });
});
