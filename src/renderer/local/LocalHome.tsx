import { Link } from "react-router";
import { ProjectPrint } from "@/components/ProjectPrint";
import { SectionHeading } from "@/components/SectionHeading";
import { LoadingSteps } from "@/components/ui/LoadingSteps";
import { StatusLed } from "@/components/ui/StatusLed";
import { plural } from "@/lib/format";
import type { LocalProjects } from "../../shared/projects";
import { projectPath } from "../modes";
import { FolderBar } from "./FolderBar";
import { NotUpToDate } from "./NotUpToDate";
import { ProjectCard } from "./ProjectCard";
import { ActionButton } from "./StateBody";
import { useAct, type Act } from "./useAct";
import { useLocalProjects } from "./useLocalProjects";

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-[22px]";

/** The projects on this computer. */
export function LocalHome() {
    const projects = useLocalProjects();
    const act = useAct();
    return (
        <main className="app-page flex flex-col gap-6 px-11 py-9">
            <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
                <div>
                    <p className="text-[13px] font-[550] text-foreground-muted">{projects ? plural(projects.cards.length, "projet") : "Sur cet ordinateur"}</p>
                    <SectionHeading lead="Tes" accent="projets" />
                </div>
                {projects && <FolderBar folders={projects.folders} act={act} />}
            </header>
            {projects ? <Projects projects={projects} act={act} /> : <LoadingSteps label="Recherche de tes projets" />}
        </main>
    );
}

function Projects({ projects: { cards, elsewhere, isChecked, problem }, act }: { projects: LocalProjects; act: Act }) {
    // The last one worked on stands out, after the files without a project.
    const last = cards.find(({ projectId }) => projectId !== null);
    return (
        <>
            {problem !== null && <NotUpToDate problem={problem} />}
            {cards.length > 0 && (
                <ul aria-label="Sur cet ordinateur" className={GRID}>
                    {cards.map((card) => <ProjectCard key={card.id} project={card} isLast={card === last} isChecked={isChecked} act={act} />)}
                </ul>
            )}
            {cards.length === 0 && (isChecked || problem !== null ? <Empty /> : <LoadingSteps label="Recherche de tes projets" />)}
            {elsewhere.length > 0 && <Elsewhere projects={elsewhere} act={act} />}
        </>
    );
}

function Empty() {
    return (
        <section className="flex flex-col items-start gap-2 border border-line p-6">
            <h2 className="text-lg">Pas encore de projet ici</h2>
            <p className="max-w-lg text-sm text-foreground-muted">Sauvegarde un projet dans l’un de ces dossiers : StemHub en fait une version, puis une à chaque sauvegarde.</p>
        </section>
    );
}

function Elsewhere({ projects, act }: { projects: LocalProjects["elsewhere"]; act: Act }) {
    return (
        <section aria-labelledby="elsewhere" className="flex flex-col gap-4 pt-3">
            <h2 id="elsewhere" className="text-lg">Sur StemHub, pas sur cet ordinateur</h2>
            <ul className={GRID}>
                {projects.map(({ projectId, name, restoring }) => (
                    <li key={projectId} className="project-tile card relative flex min-w-0 flex-col p-[13px]">
                        <ProjectPrint id={projectId} />
                        <div className="flex flex-1 flex-col items-start gap-1.5 px-1 pt-3 pb-px">
                            {restoring && <StatusLed status="syncing" label={restoring.total > 0 ? `Restauration : ${restoring.done} sur ${restoring.total}` : "Restauration"} />}
                            <h3 className="max-w-full text-[17px] leading-snug font-[520]! break-words">
                                <Link to={projectPath(projectId)} className="after:absolute after:inset-0 after:rounded-[18px]">{name}</Link>
                            </h3>
                            <div className="relative z-10 mt-auto pt-1.5">
                                {restoring ? (
                                    <ActionButton key="cancel" button={{ label: "Annuler", action: { type: "cancel_restore", projectId }, variant: "ghost" }} act={act} />
                                ) : (
                                    <ActionButton key="restore" button={{ label: "Restaurer ici", action: { type: "restore", projectId }, variant: "secondary" }} act={act} />
                                )}
                            </div>
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    );
}
