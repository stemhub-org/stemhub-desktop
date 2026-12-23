// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { documentsFolder, foldersThere } from "./systemFolders";

const app = {
    getPath: vi.fn((name: string) => {
        if (name === "music" || name === "documents") throw new Error(`Failed to get '${name}' path`);
        return `/home/${name}`;
    }),
};
afterEach(() => vi.restoreAllMocks());

describe("the user's folders", () => {
    it("go on without one the system can't find", () => {
        const told = vi.spyOn(console, "error").mockReturnValue();
        expect(foldersThere(app, ["desktop", "music", "downloads"])).toEqual(["/home/desktop", "/home/downloads"]);
        expect(told).toHaveBeenCalledOnce();
    });

    it("have documents in any case", () => {
        vi.spyOn(console, "error").mockReturnValue();
        expect(documentsFolder(app)).toMatch(/home[\\/]Documents$/);
        expect(documentsFolder({ getPath: () => "/D" })).toBe("/D");
    });
});
