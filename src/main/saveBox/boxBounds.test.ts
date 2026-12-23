// @vitest-environment node
import { expect, it } from "vitest";
import { boxBounds } from "./boxBounds";

it("goes in the bottom right corner of any screen", () => {
    expect(boxBounds({ x: 0, y: 25, width: 1440, height: 800 }, 126)).toEqual({ x: 1056, y: 680, width: 365, height: 126 });
    expect(boxBounds({ x: -1920, y: -200, width: 1920, height: 1040 }, 126)).toEqual({ x: -384, y: 695, width: 365, height: 126 });
});
