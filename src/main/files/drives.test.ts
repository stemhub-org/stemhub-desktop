// @vitest-environment node
import { posix, win32 } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { driveName, driveOf, Drives } from "./drives";

describe("the drive of a file", () => {
    it.each([
        ["/Users/me/Song.flp", "/", null, posix],
        ["/Volumes/SSD Music/Beats/Song.flp", "/Volumes/SSD Music", "SSD Music", posix],
        ["C:\\Users\\me\\Song.flp", "C:\\", "C:", win32],
        ["D:\\Beats\\Song.flp", "D:\\", "D:", win32],
        ["\\\\NAS\\Music\\Song.flp", "\\\\NAS\\Music\\", "\\\\NAS\\Music", win32],
    ])("of %s", (file, drive, name, rules) => {
        expect(driveOf(file, rules)).toBe(drive);
        expect(driveName(file, rules)).toBe(name);
    });
});

describe("Drives", () => {
    it("doesn't wait for a drive that doesn't answer, nor asks it anything else meanwhile", async () => {
        const drives = new Drives(5);
        let answer: (value: string) => void = () => undefined;
        const slow = vi.fn(() => new Promise<string>((resolve) => (answer = resolve)));
        expect(await drives.ask("/Volumes/Slow/a", slow)).toBeNull();
        expect(await drives.ask("/Volumes/Slow/b", slow)).toBeNull();
        expect(slow).toHaveBeenCalledOnce();
        expect(await drives.ask("/Users/me/c", async () => "there")).toBe("there");
        answer("late");
        await vi.waitFor(async () => expect(await drives.ask("/Volumes/Slow/b", async () => "back")).toBe("back"));
    });

    it("answers questions asked at once one after the other, a failed one included", async () => {
        const drives = new Drives(1000);
        let atOnce = 0;
        const question = (answer: string) => async () => {
            atOnce += 1;
            expect(atOnce).toBe(1);
            await new Promise((resolve) => setTimeout(resolve, 2));
            atOnce -= 1;
            if (answer === "fails") throw new Error("no");
            return answer;
        };
        const answers = await Promise.allSettled(["a", "fails", "c"].map((answer) => drives.ask("/Users/me/x", question(answer))));
        expect(answers.map(({ status }) => status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
        expect(answers[2]).toMatchObject({ value: "c" });
    });
});
