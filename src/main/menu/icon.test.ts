// @vitest-environment node
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { createIcon } from "./icon";

const electron = vi.hoisted(() => {
    class Tray {
        listeners = new Map<string, () => void>();
        setToolTip = vi.fn();
        popUpContextMenu = vi.fn();
        constructor(readonly picture: string) {}
        on(event: string, listener: () => void) {
            this.listeners.set(event, listener);
        }
    }
    return { Tray, Menu: { buildFromTemplate: vi.fn((items: unknown) => items) } };
});
vi.mock("electron", () => electron);

const { platform } = process;
const folder = join(__dirname, "../../../resources");
afterEach(() => Object.defineProperty(process, "platform", { value: platform }));

it.each(["darwin", "win32"])("has its picture on %s, in every size", (value) => {
    Object.defineProperty(process, "platform", { value });
    const { picture } = createIcon({ folder, onClick: vi.fn(), openApp: vi.fn(), quit: vi.fn() }) as unknown as { picture: string };
    expect(existsSync(picture)).toBe(true);
    expect(existsSync(picture.replace(".png", "@2x.png"))).toBe(true);
    // The name macOS looks for, to colour it for its menu bar.
    expect(picture.endsWith("Template.png")).toBe(value === "darwin");
});

it("opens the menu, or the system's own with a right click", () => {
    const [onClick, openApp, quit] = [vi.fn(), vi.fn(), vi.fn()];
    const icon = createIcon({ folder, onClick, openApp, quit }) as unknown as InstanceType<typeof electron.Tray>;
    icon.listeners.get("click")!();
    expect(onClick).toHaveBeenCalledOnce();
    icon.listeners.get("right-click")!();
    const [choices] = icon.popUpContextMenu.mock.calls[0]!;
    expect(choices.map(({ label }: { label?: string }) => label)).toEqual(["Ouvrir StemHub", undefined, "Quitter StemHub"]);
    choices[0].click();
    choices[2].click();
    expect(openApp).toHaveBeenCalledOnce();
    expect(quit).toHaveBeenCalledOnce();
});
