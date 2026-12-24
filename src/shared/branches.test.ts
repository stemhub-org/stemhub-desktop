import { expect, it } from "vitest";
import { inText, isBranchNameTaken } from "./branches";

it("names the main branch as people do, and the others by their name", () => {
    expect([inText("main"), inText("main", "Le"), inText("main", "du")]).toEqual(["le mix original", "Le mix original", "du mix original"]);
    expect([inText("drop"), inText("drop", "Le"), inText("drop", "du")]).toEqual(["drop", "drop", "de la variante drop"]);
});

it("takes a name once, and never what the main branch is called on screen", () => {
    expect([isBranchNameTaken("Drop", ["main", "drop"]), isBranchNameTaken("mix original", ["main"]), isBranchNameTaken("vocals", ["main", "drop"])]).toEqual([true, true, false]);
});
