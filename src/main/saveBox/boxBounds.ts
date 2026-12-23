import type { Rectangle } from "electron";

/** The box's hard shadow is inside its window, on the right and below. */
const SHADOW = 5;
export const BOX_WIDTH = 360 + SHADOW;
const MARGIN = 24;

/** In the bottom right corner, clear of the Dock and the taskbar. */
export function boxBounds(workArea: Rectangle, height: number): Rectangle {
    return {
        x: Math.round(workArea.x + workArea.width - BOX_WIDTH - MARGIN + SHADOW),
        y: Math.round(workArea.y + workArea.height - height - MARGIN + SHADOW),
        width: BOX_WIDTH,
        height,
    };
}
