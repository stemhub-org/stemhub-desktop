// @vitest-environment node
import { expect, it } from "vitest";
import { applicationFolders } from "./applications";

it("knows where programs are on each system", () => {
    expect(applicationFolders("darwin", "/Users/me", {})).toEqual(["/Applications", "/Users/me/Applications"]);
    const env = { ProgramW6432: "C:\\Program Files", ProgramFiles: "C:\\Program Files", "ProgramFiles(x86)": "C:\\Program Files (x86)" };
    expect(applicationFolders("win32", "C:\\Users\\me", env)).toEqual(["C:\\Program Files", "C:\\Program Files (x86)"]);
    expect(applicationFolders("win32", "C:\\Users\\me", {})).toEqual([]);
});
