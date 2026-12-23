// @vitest-environment node
import { expect, it } from "vitest";
import { menuBounds } from "./menuBounds";

const MAC = { x: 0, y: 25, width: 1440, height: 800 };
const WINDOWS = { x: 0, y: 0, width: 1920, height: 1040 };

it.each([
    ["under the menu bar of macOS", { x: 1000, y: 0, width: 24, height: 24 }, MAC, 400, { x: 832, y: 31, width: 360, height: 400 }],
    ["inside the screen, near its edge", { x: 1420, y: 0, width: 24, height: 24 }, MAC, 400, { x: 1074, y: 31, width: 360, height: 400 }],
    ["over the taskbar of Windows", { x: 1700, y: 1050, width: 16, height: 16 }, WINDOWS, 399.5, { x: 1528, y: 635, width: 360, height: 400 }],
    ["next to a taskbar on the left", { x: 10, y: 1000, width: 16, height: 16 }, { x: 60, y: 0, width: 1860, height: 1080 }, 400, { x: 66, y: 674, width: 360, height: 400 }],
    ["on another screen, no taller than it", { x: -900, y: -200, width: 24, height: 24 }, { x: -1280, y: -175, width: 1280, height: 300 }, 400, { x: -1068, y: -169, width: 360, height: 288 }],
])("goes %s", (_name, icon, workArea, height, expected) => {
    expect(menuBounds(icon, workArea, height)).toEqual(expected);
});
