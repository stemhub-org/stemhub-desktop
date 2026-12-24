import { expect, it } from "vitest";
import { savedWhen } from "./timeOf";

it("says when a version was saved, within a sentence", () => {
    expect(savedWhen(new Date().toISOString())).toBe("à l’instant");
    expect(savedWhen("2026-03-09T12:00:00Z")).toBe("le 09/03/2026");
});
