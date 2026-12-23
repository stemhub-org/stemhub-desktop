import { useEffect, useRef, type ComponentType } from "react";
import { useLocation, useNavigate } from "react-router";
import { cn } from "@/lib/utils";
import { HOMES, modeOf, type Mode } from "../modes";
import { GlobeIcon, LaptopIcon } from "./ModeIcons";

const SIDES: readonly { mode: Mode; name: string; Icon: ComponentType }[] = [
    { mode: "local", name: "Local", Icon: LaptopIcon },
    { mode: "web", name: "Web", Icon: GlobeIcon },
];

/** The projects on this computer, or the website. Each side opens on the page left there. */
export function ModeSwitch() {
    const { pathname, search } = useLocation();
    const navigate = useNavigate();
    const current = modeOf(pathname);
    const pages = useRef(HOMES);

    useEffect(() => {
        if (current) pages.current = { ...pages.current, [current]: pathname + search };
    }, [current, pathname, search]);

    return (
        <div role="group" aria-label="Mode" className="flex border border-line p-px [app-region:no-drag]">
            {SIDES.map(({ mode, name, Icon }) => (
                <button
                    key={mode}
                    type="button"
                    aria-pressed={mode === current}
                    onClick={() => {
                        if (mode !== current) void navigate(pages.current[mode]);
                    }}
                    className={cn(
                        "relative flex h-7.5 items-center gap-2 px-3.5 caps-label focus-corners",
                        mode === current ? "bg-primary text-primary-foreground" : "text-foreground-muted hover:text-foreground"
                    )}
                >
                    <Icon />
                    {name}
                </button>
            ))}
        </div>
    );
}
