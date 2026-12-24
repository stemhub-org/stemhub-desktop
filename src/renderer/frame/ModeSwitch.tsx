import { useEffect, useRef } from "react";
import { Globe, Monitor, type LucideIcon } from "lucide-react";
import { useLocation, useNavigate } from "react-router";
import { cn } from "@/lib/utils";
import { HOMES, modeOf, type Mode } from "../modes";

const SIDES: readonly { mode: Mode; name: string; Icon: LucideIcon }[] = [
    { mode: "local", name: "Local", Icon: Monitor },
    { mode: "web", name: "Web", Icon: Globe },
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
        <div role="group" aria-label="Mode" className="mode-switch [app-region:no-drag]">
            {SIDES.map(({ mode, name, Icon }) => (
                <button
                    key={mode}
                    type="button"
                    aria-pressed={mode === current}
                    onClick={() => {
                        if (mode !== current) void navigate(pages.current[mode]);
                    }}
                    className={cn("flex h-7 items-center gap-2 px-3 caps-label", mode !== current && "text-foreground-muted hover:text-foreground")}
                >
                    <Icon size={15} strokeWidth={1.8} aria-hidden="true" />
                    {name}
                </button>
            ))}
        </div>
    );
}
