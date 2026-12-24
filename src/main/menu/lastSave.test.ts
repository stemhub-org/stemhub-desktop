// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import type { Save, Sent } from "../saves";
import type { VersionName } from "../versionNames";
import { keepLastSave, type LastSaveKeeper } from "./lastSave";

const saveOf = (version_id: string, own_branch: Save["own_branch"] = null) =>
    ({ version: { version_id, message: null, manifest: { daw: { name: "Some DAW", version: null } } }, project_file: "/Music/Night Drive.flp", own_branch }) as unknown as Save;
const sentOf = (save: Save, message: string | null = null) => ({ save, version: { id: save.version.version_id, message } }) as Sent;
const nameOf = vi.fn<(save: Save) => Promise<VersionName>>();
const onChange = vi.fn();
let last: LastSaveKeeper;

beforeEach(() => {
    nameOf.mockReset().mockResolvedValue({ projectName: "Night Drive", number: 16 });
    onChange.mockReset();
    last = keepLastSave(nameOf, onChange);
});

it("follows a save until it is sent", async () => {
    last.saved({ save: saveOf("a"), savedAt: 5 });
    expect(last.get()).toEqual({ versionId: "a", projectName: "Night Drive", number: null, dawName: "Some DAW", message: null, savedAt: 5, isSent: false });
    await vi.waitFor(() => expect(last.get()?.number).toBe(16));
    last.sent(sentOf(saveOf("a"), "808"));
    expect(last.get()).toMatchObject({ isSent: true, message: "808" });
    expect(nameOf).toHaveBeenCalledOnce();
    expect(onChange).toHaveBeenCalledTimes(3);
});

it("names it again once sent, if its number wasn't known or changed", async () => {
    nameOf.mockResolvedValueOnce({ projectName: "Night Drive", number: null });
    last.saved({ save: saveOf("a"), savedAt: 5 });
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
    last.sent(sentOf(saveOf("a")));
    await vi.waitFor(() => expect(last.get()?.number).toBe(16));
    nameOf.mockResolvedValueOnce({ projectName: "Night Drive", number: 1 });
    last.sent(sentOf(saveOf("a", { id: "b", name: "main-2", from: "main" })));
    await vi.waitFor(() => expect(last.get()?.number).toBe(1));
});

it("ignores what comes about an older save, or after the user left", async () => {
    const late = Promise.withResolvers<VersionName>();
    nameOf.mockReturnValueOnce(late.promise);
    last.saved({ save: saveOf("a"), savedAt: 5 });
    last.saved({ save: saveOf("b"), savedAt: 6 });
    late.resolve({ projectName: "Old", number: 1 });
    last.sent(sentOf(saveOf("a")));
    last.described("a", "theirs");
    await vi.waitFor(() => expect(last.get()?.number).toBe(16));
    expect(last.get()).toMatchObject({ versionId: "b", projectName: "Night Drive", isSent: false, message: null });
    last.clear();
    last.sent(sentOf(saveOf("b")));
    expect(last.get()).toBeNull();
});

it("knows the message just written, or removed", () => {
    last.saved({ save: saveOf("a"), savedAt: 5 });
    last.described("a", " 808 slide ");
    expect(last.get()?.message).toBe("808 slide");
    last.described("a", "");
    expect(last.get()?.message).toBeNull();
});
