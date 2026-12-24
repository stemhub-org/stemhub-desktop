import type { ReactNode } from "react";
import { Link } from "react-router";
import { Plus, Settings } from "lucide-react";
import { BrandFigure, Wordmark } from "@/app/components/BrandMark";
import { ProjectPrint } from "@/components/ProjectPrint";
import { formatTimeAgo } from "@/lib/time";
import { savedWhen } from "../../timeOf";
import { cn } from "@/lib/utils";
import type { LocalProjects, ProjectCard } from "../../../shared/projects";
import { HOMES, projectPath, SETTINGS_PATHS } from "../../modes";
import { faceOf } from "../cardFace";

/** What its card says, or for the last one worked on, its version. */
function lineOf(card: ProjectCard, isLast: boolean, isChecked: boolean): { text: string; isAlert: boolean } {
    const { label, tone } = faceOf(card, isChecked);
    if (!isLast || card.version === null || card.state.kind !== "up_to_date") return { text: label, isAlert: tone === "alert" };
    const { number, savedAt } = card.version;
    return { text: number === null ? `Enregistré ${savedWhen(savedAt)}` : `v${number} · ${formatTimeAgo(savedAt)}`, isAlert: false };
}

/** The projects on this computer, to go from one to another. `current`: a project's id, or "settings". */
export function Sidebar({ projects, current }: { projects: LocalProjects | null; current: string }) {
    // Their files and copies are on their page; the files without a project, on the home.
    const cards = projects?.cards.filter(({ id, projectId }) => id === projectId) ?? [];
    return (
        <nav aria-label="Projets" className="flex min-h-0 flex-col items-start overflow-y-auto border-r border-line bg-(--rail) px-3 py-5">
            <Link to={HOMES.local} aria-label="StemHub : tous les projets" className="mx-2.5 mb-5 flex items-center gap-2.5">
                <BrandFigure className="h-6 w-auto" />
                <Wordmark className="text-[15px] leading-none" />
            </Link>
            <h2 className="mx-2.5 mb-2.5 text-xs font-semibold! text-foreground-muted">Sur cet ordinateur</h2>
            <ul className="side-projects flex w-full flex-col gap-1">
                {cards.map((card, index) => {
                    const { text, isAlert } = lineOf(card, index === 0, projects!.isChecked);
                    return (
                        <li key={card.id}>
                            <Link
                                to={projectPath(card.id)}
                                aria-current={card.id === current ? "page" : undefined}
                                className={cn("flex items-center gap-[11px] rounded-[10px] px-2.5 py-2 focus-visible:-outline-offset-2!", card.id === current ? "bg-background-tertiary" : "hover:bg-foreground/5")}
                            >
                                <ProjectPrint id={card.id} />
                                <span className="flex min-w-0 flex-col">
                                    <span className="truncate text-sm leading-snug font-[550]">{card.name}</span>
                                    <span className={cn("truncate text-xs leading-normal", isAlert ? "text-signal-text" : "text-foreground-muted")}>{text}</span>
                                </span>
                            </Link>
                        </li>
                    );
                })}
            </ul>
            <SidebarLink to={HOMES.local} icon={<Plus size={16} aria-hidden="true" />}>Tous les projets</SidebarLink>
            <span className="flex-1" />
            <SidebarLink to={SETTINGS_PATHS.local} isCurrent={current === "settings"} icon={<Settings size={16} aria-hidden="true" />}>Réglages</SidebarLink>
        </nav>
    );
}

function SidebarLink({ to, icon, isCurrent, children }: { to: string; icon: ReactNode; isCurrent?: boolean; children: ReactNode }) {
    return (
        <Link
            to={to}
            aria-current={isCurrent ? "page" : undefined}
            className={cn("mt-1 flex w-full shrink-0 items-center gap-3 rounded-[10px] px-2.5 py-2.5 text-[13px] hover:bg-foreground/5 hover:text-foreground focus-visible:-outline-offset-2!", isCurrent ? "bg-background-tertiary text-foreground" : "text-foreground-muted")}
        >
            {icon}
            {children}
        </Link>
    );
}
