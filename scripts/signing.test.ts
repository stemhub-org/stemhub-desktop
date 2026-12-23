// @vitest-environment node
import { describe, expect, it } from "vitest";
import { emptySettings, macSigning } from "./signing";

const APPLE = { APPLE_ID: "a@example.com", APPLE_APP_SPECIFIC_PASSWORD: "x", APPLE_TEAM_ID: "T" };

describe("signing the macOS app", () => {
    it("only seals it without a certificate", () => {
        expect(macSigning({})).toEqual({ identity: "-", hardenedRuntime: false, notarize: false });
        expect(macSigning(APPLE)).toMatchObject({ identity: "-", notarize: false });
    });

    it("signs it and has Apple check it with one, or fails", () => {
        for (const certificate of [{ CSC_LINK: "base64" }, { CSC_NAME: "StemHub" }]) {
            expect(macSigning({ ...certificate, ...APPLE })).toEqual({ forceCodeSigning: true, hardenedRuntime: true, notarize: true });
            expect(() => macSigning({ ...certificate, ...APPLE, APPLE_TEAM_ID: undefined })).toThrow("APPLE_TEAM_ID");
        }
    });

    it("takes the empty settings GitHub gives for missing secrets as missing", () => {
        expect(emptySettings({ CSC_LINK: "", APPLE_ID: "", APPLE_TEAM_ID: "T", OTHER: "" })).toEqual(["CSC_LINK", "APPLE_ID"]);
    });
});
