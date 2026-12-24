// @vitest-environment node
import { describe, expect, it } from "vitest";
import { macFiles, whyNot } from "./addMacInstaller";

const READY = { platform: "darwin", tag: "v1.2.3", changes: "", commit: "abc", taggedCommit: "abc", isDraft: true };

describe("adding the macOS installer to a release", () => {
    it("goes on from the tag's own files, for a release nobody has yet", () => {
        expect(whyNot(READY)).toBeNull();
    });

    it("refuses what would give another app than the Windows one, or change a published one", () => {
        expect(whyNot({ ...READY, platform: "win32" })).toContain("Mac");
        expect(whyNot({ ...READY, taggedCommit: null })).toContain("no tag v1.2.3");
        expect(whyNot({ ...READY, commit: "def" })).toContain("git checkout v1.2.3");
        expect(whyNot({ ...READY, changes: " M stemhub" })).toContain(" M stemhub");
        expect(whyNot({ ...READY, isDraft: null })).toContain("no release v1.2.3");
        expect(whyNot({ ...READY, isDraft: false })).toContain("already published");
    });

    it("sends the installer and what the updates read, not the rest of dist/", () => {
        const built = ["StemHub-1.2.3.dmg", "StemHub-1.2.3.dmg.blockmap", "latest-mac.yml", "builder-debug.yml", "mac-universal", ".icon-icns"];
        expect(macFiles(built)).toEqual(built.slice(0, 3));
        expect(macFiles(["StemHub-1.2.3.zip", ...built])).toContain("StemHub-1.2.3.zip");
        expect(() => macFiles(["latest-mac.yml"])).toThrow("No .dmg");
        expect(() => macFiles(["StemHub-1.2.3.dmg"])).toThrow("No latest-mac.yml");
    });
});
