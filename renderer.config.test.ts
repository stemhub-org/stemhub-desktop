// @vitest-environment node
import { describe, expect, it } from "vitest";
import { addresses } from "./renderer.config";

describe("the addresses written into the app", () => {
    it("are this computer's API while developing", () => {
        expect(addresses({}, "development")).toEqual({ api: "http://localhost:8000", site: "https://stemhub.fr" });
    });

    it("must be chosen for an installer: it would only work here otherwise", () => {
        expect(() => addresses({}, "release")).toThrow("STEMHUB_API_URL");
        // What GitHub gives for a setting that doesn't exist.
        expect(() => addresses({ STEMHUB_API_URL: "" }, "release")).toThrow("STEMHUB_API_URL");
        expect(addresses({ STEMHUB_API_URL: "https://api.example", STEMHUB_SITE_URL: "" }, "release")).toEqual({ api: "https://api.example", site: "https://stemhub.fr" });
    });

    it("are encrypted in an installer, except on this computer, to try it", () => {
        for (const url of ["http://api.example", "api.example", "http://localhost.example"]) expect(() => addresses({ STEMHUB_API_URL: url }, "release")).toThrow("https");
        expect(() => addresses({ STEMHUB_API_URL: "https://api.example", STEMHUB_SITE_URL: "http://site.example" }, "release")).toThrow("STEMHUB_SITE_URL");
        expect(addresses({ STEMHUB_API_URL: "http://localhost:8123" }, "release").api).toBe("http://localhost:8123");
    });
});
