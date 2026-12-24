import { Link } from "react-router";
import { ProjectPrint } from "@/components/ProjectPrint";
import { StatusLed } from "@/components/ui/StatusLed";
import { formatTimeAgo } from "@/lib/time";
import { savedWhen } from "../timeOf";
import { cn } from "@/lib/utils";
import type { ProjectCard as Project } from "../../shared/projects";
import { projectPath } from "../modes";
import { faceOf, type CardFace } from "./cardFace";
import { StateBody } from "./StateBody";
import type { Act } from "./useAct";

/** Those the last save has, whether or not it is on StemHub yet. */
const LIT = new Set<Project["state"]["kind"]>(["up_to_date", "new_project", "own_branch", "sending", "waiting"]);

interface Props {
    project: Project;
    /** The last one worked on here: it stands out. */
    isLast: boolean;
    isChecked: boolean;
    act: Act;
}

export function ProjectCard({ project, isLast, isChecked, act }: Props) {
    const { version, name, projectId, missingSamples, state } = project;
    const isLit = isLast && version !== null && LIT.has(state.kind);
    const face = isLit ? litUp(faceOf(project, isChecked), state.kind === "up_to_date") : faceOf(project, isChecked);
    return (
        <li className="project-tile card relative flex min-w-0 flex-col p-[13px]">
            <ProjectPrint id={projectId ?? project.id} />
            <div className="flex flex-1 flex-col items-start gap-1.5 px-1 pt-3 pb-px">
                <StatusLed status={face.led} label={face.label} className={cn("max-w-full", face.tone === "alert" && "text-signal-text!")} />
                <h2 className="max-w-full text-[17px] leading-snug font-[520]! break-words">
                    {projectId === null ? name : (
                        // the whole card leads to the project; its buttons stay above
                        <Link to={projectPath(projectId)} className="rounded-[18px] after:absolute after:inset-0 after:rounded-[18px]">{name}</Link>
                    )}
                </h2>
                {version && <p className="text-xs text-foreground-muted">{versionLine(version, isLit)}</p>}
                <StateBody face={face} missingSamples={missingSamples} act={act} />
            </div>
        </li>
    );
}

/** The one to go on with: opening it is what its card is for. */
const litUp = (face: CardFace, isUpToDate: boolean): CardFace => ({
    ...face,
    ...(isUpToDate && { led: "active", label: "Dernière sauvegarde" }),
    buttons: face.buttons.map((button) => (button.action.type === "open" ? { ...button, variant: "primary" } : button)),
});

function versionLine({ number, savedAt }: NonNullable<Project["version"]>, isLit: boolean): string {
    if (number === null) return `Enregistré ${savedWhen(savedAt)}`;
    return isLit ? `v${number} enregistrée ${savedWhen(savedAt)}` : `v${number} · ${formatTimeAgo(savedAt)}`;
}
