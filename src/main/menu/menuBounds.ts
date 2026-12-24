import type { Rectangle } from "electron";

export const MENU_WIDTH = 360;
const GAP = 6;

/** Next to its icon: under the menu bar on macOS, usually over the taskbar on Windows. */
export function menuBounds(icon: Rectangle, workArea: Rectangle, wanted: number): Rectangle {
    const height = Math.min(wanted, workArea.height - 2 * GAP);
    const isAtTop = icon.y + icon.height / 2 < workArea.y + workArea.height / 2;
    const left = icon.x + icon.width / 2 - MENU_WIDTH / 2;
    const right = workArea.x + workArea.width - MENU_WIDTH - GAP;
    return {
        x: Math.round(Math.max(workArea.x + GAP, Math.min(left, right))),
        y: Math.round(isAtTop ? workArea.y + GAP : workArea.y + workArea.height - height - GAP),
        width: MENU_WIDTH,
        height: Math.round(height),
    };
}
