import type { ReactNode } from "react";
import { Link } from "react-router";
import { Plus, Settings } from "lucide-react";
import { BrandFigure, Wordmark } from "@/app/components/BrandMark";
import { formatTimeAgo } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { LocalProjects, ProjectCard } from "../../../shared/projects";
import { HOMES, projectPath, SETTINGS_PATHS } from "../../modes";
import { faceOf } from "../cardFace";

const LEDS = { active: "lime-marker", syncing: "bg-slate", failed: "bg-signal", idle: "bg-foreground-muted/40" };
const TEXTS = { active: "text-accent", syncing: "text-slate-text", failed: "text-signal-text", idle: "text-foreground-muted" };

/** What its card says, or for the last one worked on, its version. */
function lineOf(card: ProjectCard, isLast: boolean, isChecked: boolean) {
    const { led, label } = faceOf(card, isChecked);
    if (!isLast || card.version === null || card.state.kind !== "up_to_date") return { led, text: label };
    const { number, savedAt } = card.version;
    return { led: "active" as const, text: `${number === null ? "Saved" : `v${number} ·`} ${formatTimeAgo(savedAt)}` };
}

/** The projects on this computer, to go from one to another. `current`: a project's id, or "settings". */
export function Sidebar({ projects, current }: { projects: LocalProjects | null; current: string }) {
    // Their files and copies are on their page; the files without a project, on the home.
    const cards = projects?.cards.filter(({ id, projectId }) => id === projectId) ?? [];
    return (
        <nav aria-label="Projects" className="flex min-h-0 flex-col items-start gap-1 overflow-y-auto border-r border-line px-3 py-5">
            <Link to={HOMES.local} aria-label="StemHub: all projects" className="relative mx-2 mb-5 flex items-center gap-2.5 focus-corners">
                <BrandFigure className="h-[25px] w-5" />
                <Wordmark className="text-[15px] leading-none" />
            </Link>
            <h2 className="caps-label text-foreground-muted">On this computer</h2>
            <ul className="flex w-full flex-col gap-0.5 pt-2">
                {cards.map((card, index) => {
                    const { led, text } = lineOf(card, index === 0, projects!.isChecked);
                    return (
                        <li key={card.id}>
                            <Link
                                to={projectPath(card.id)}
                                aria-current={card.id === current ? "page" : undefined}
                                className={cn("relative flex items-center gap-2.5 px-2 py-2 focus-corners", card.id === current ? "bg-background-tertiary" : "hover:bg-foreground/5")}
                            >
                                <span aria-hidden="true" className={cn("size-2 shrink-0", LEDS[led])} />
                                <span className="flex min-w-0 flex-col gap-0.5">
                                    <span className="truncate text-sm leading-snug font-bold">{card.name}</span>
                                    <span className={cn("truncate text-xs leading-normal", TEXTS[led])}>{text}</span>
                                </span>
                            </Link>
                        </li>
                    );
                })}
            </ul>
            <SidebarLink to={HOMES.local} icon={<Plus size={14} aria-hidden="true" />}>All projects</SidebarLink>
            <span className="flex-1" />
            <SidebarLink to={SETTINGS_PATHS.local} isCurrent={current === "settings"} icon={<Settings size={14} aria-hidden="true" />}>Settings</SidebarLink>
        </nav>
    );
}

function SidebarLink({ to, icon, isCurrent, children }: { to: string; icon: ReactNode; isCurrent?: boolean; children: ReactNode }) {
    return (
        <Link to={to} aria-current={isCurrent ? "page" : undefined} className={cn("relative flex shrink-0 items-center gap-2 px-2 py-3 caps-label focus-corners hover:text-foreground", isCurrent ? "text-foreground" : "text-foreground-muted")}>
            {icon}
            {children}
        </Link>
    );
}
