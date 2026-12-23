import { Settings } from "lucide-react";
import { Link } from "react-router";
import { LoadingSteps } from "@/components/ui/LoadingSteps";
import { StatusLed } from "@/components/ui/StatusLed";
import type { LocalProjects } from "../../shared/projects";
import { projectPath, SETTINGS_PATHS } from "../modes";
import { FolderBar } from "./FolderBar";
import { NotUpToDate } from "./NotUpToDate";
import { ProjectCard } from "./ProjectCard";
import { ActionButton } from "./StateBody";
import { useAct, type Act } from "./useAct";
import { useLocalProjects } from "./useLocalProjects";

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-5";

const countOf = (count: number) => (count === 1 ? "1 project" : `${count} projects`);

/** The projects on this computer. */
export function LocalHome() {
    const projects = useLocalProjects();
    const act = useAct();
    return (
        <div className="flex flex-col gap-7 px-10 py-9">
            <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
                <div className="flex flex-col gap-3">
                    <p className="caps-label text-foreground-muted">{projects ? countOf(projects.cards.length) : "On this computer"}</p>
                    <h1 className="font-display text-figure leading-[0.95] font-extrabold tracking-[-0.03em] uppercase">Your projects</h1>
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2.5">
                    {projects && <FolderBar folders={projects.folders} act={act} />}
                    <Link to={SETTINGS_PATHS.local} className="relative flex items-center gap-2 caps-label text-foreground-muted focus-corners hover:text-foreground">
                        <Settings size={14} aria-hidden="true" />
                        Settings
                    </Link>
                </div>
            </header>
            {projects ? <Projects projects={projects} act={act} /> : <LoadingSteps label="Looking for your projects" />}
        </div>
    );
}

function Projects({ projects: { cards, elsewhere, isChecked, problem }, act }: { projects: LocalProjects; act: Act }) {
    // The last one worked on stands out, after the files without a project.
    const last = cards.find(({ projectId }) => projectId !== null);
    return (
        <>
            {problem !== null && <NotUpToDate problem={problem} />}
            {cards.length > 0 && (
                <ul aria-label="On this computer" className={GRID}>
                    {cards.map((card) => <ProjectCard key={card.id} project={card} isLast={card === last} isChecked={isChecked} act={act} />)}
                </ul>
            )}
            {cards.length === 0 && (isChecked || problem !== null ? <Empty /> : <LoadingSteps label="Looking for your projects" />)}
            {elsewhere.length > 0 && <Elsewhere projects={elsewhere} act={act} />}
        </>
    );
}

function Empty() {
    return (
        <div className="flex flex-col items-start gap-2 border border-line p-6">
            <p className="text-lg font-bold">No project here yet</p>
            <p className="max-w-lg text-sm text-foreground-muted">Save a project in one of these folders: StemHub makes a version of it, then of each save.</p>
        </div>
    );
}

function Elsewhere({ projects, act }: { projects: LocalProjects["elsewhere"]; act: Act }) {
    return (
        <section aria-labelledby="elsewhere" className="flex flex-col gap-4">
            <h2 id="elsewhere" className="caps-label text-foreground-muted">On StemHub, not on this computer</h2>
            <ul className={GRID}>
                {projects.map(({ projectId, name, restoring }) => (
                    <li key={projectId} className="flex min-w-0 flex-col items-start gap-3 border-[1.5px] border-line p-5">
                        {restoring && <StatusLed status="syncing" label={restoring.total > 0 ? `Restoring ${restoring.done} of ${restoring.total}` : "Restoring"} />}
                        <h3 className="max-w-full font-display text-xl leading-[1.1] font-extrabold tracking-[-0.02em] break-words uppercase lining-nums">
                            <Link to={projectPath(projectId)} className="relative focus-corners">{name}</Link>
                        </h3>
                        <div className="mt-auto">
                            {restoring ? (
                                <ActionButton key="cancel" button={{ label: "Cancel", action: { type: "cancel_restore", projectId }, variant: "ghost" }} act={act} />
                            ) : (
                                <ActionButton key="restore" button={{ label: "Restore to this computer", action: { type: "restore", projectId }, variant: "secondary" }} act={act} />
                            )}
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    );
}
