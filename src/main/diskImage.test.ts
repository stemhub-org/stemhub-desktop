// @vitest-environment node
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { leaveDiskImage } from "./diskImage";

const IN_THE_IMAGE = "/Volumes/StemHub 0.1.0/StemHub.app/Contents/MacOS/StemHub";
const moveToApplicationsFolder = vi.fn(() => true);
const isReadOnly = vi.fn(() => true);
const ask = vi.fn(() => true);
const leave = (executable: string, platform: NodeJS.Platform = "darwin", isPackaged = true) => leaveDiskImage({ app: { isPackaged, moveToApplicationsFolder }, platform, executable, isReadOnly, ask });

afterEach(() => vi.clearAllMocks());

describe("leaveDiskImage", () => {
    it.each([IN_THE_IMAGE, "/private/var/folders/x/AppTranslocation/ABC/d/StemHub.app/Contents/MacOS/StemHub"])("moves the app to Applications when the user agrees: %s", (executable) => {
        expect(leave(executable)).toBe(true);
        expect(moveToApplicationsFolder).toHaveBeenCalledOnce();
    });

    it("goes on from there when they don't, or when it can't be moved", () => {
        ask.mockReturnValueOnce(false);
        expect(leave(IN_THE_IMAGE)).toBe(false);
        expect(moveToApplicationsFolder).not.toHaveBeenCalled();

        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        moveToApplicationsFolder.mockImplementationOnce(() => { throw new Error("read-only"); });
        expect(leave(IN_THE_IMAGE)).toBe(false);
        expect(logged).toHaveBeenCalledOnce();
    });

    it("leaves an app kept on an external drive", () => {
        isReadOnly.mockReturnValueOnce(false);
        expect(leave("/Volumes/SSD/Applications/StemHub.app/Contents/MacOS/StemHub")).toBe(false);
        expect(ask).not.toHaveBeenCalled();
    });

    it("sees by itself what can't be written", () => {
        const options = { app: { isPackaged: true, moveToApplicationsFolder }, platform: "darwin", ask } as const;
        expect(leaveDiskImage({ ...options, executable: "/Volumes/nothing here" })).toBe(true);
        expect(leaveDiskImage({ ...options, executable: fileURLToPath(import.meta.url) })).toBe(false);
    });

    it("asks nothing anywhere else", () => {
        expect(leave("/Applications/StemHub.app/Contents/MacOS/StemHub")).toBe(false);
        expect(leave("/Users/maya/Applications/StemHub.app/Contents/MacOS/StemHub")).toBe(false);
        expect(leave("C:\\StemHub\\StemHub.exe", "win32")).toBe(false);
        expect(leave(IN_THE_IMAGE, "darwin", false)).toBe(false);
        expect(ask).not.toHaveBeenCalled();
    });
});
