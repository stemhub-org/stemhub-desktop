import { Link } from "react-router";
import { DeviceScreen } from "@/components/ui/DeviceScreen";
import { StatusLed } from "@/components/ui/StatusLed";
import { formatTimeAgo } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { ProjectCard as Project } from "../../shared/projects";
import { projectPath } from "../modes";
import { faceOf } from "./cardFace";
import { StateBody } from "./StateBody";
import type { Act } from "./useAct";

const TONES = {
    plain: { border: "border-line", label: "" },
    new: { border: "border-slate", label: "text-slate-text!" },
    alert: { border: "border-line", label: "text-signal-text!" },
};
const SCREWS = ["left-1.5 top-1.5", "right-1.5 top-1.5", "bottom-1.5 left-1.5", "bottom-1.5 right-1.5"];
/** Those the last save has, whether or not it is on StemHub yet. */
const LIT = new Set<Project["state"]["kind"]>(["up_to_date", "new_project", "own_branch", "sending", "waiting"]);

interface Props {
    project: Project;
    /** The last one worked on here: it stands out, with its version on a screen. */
    isLast: boolean;
    isChecked: boolean;
    act: Act;
}

export function ProjectCard({ project, isLast, isChecked, act }: Props) {
    const face = faceOf(project, isChecked);
    const { version, name, projectId, missingSamples } = project;
    const isLit = isLast && version !== null && LIT.has(project.state.kind);
    const isUpToDate = project.state.kind === "up_to_date";
    return (
        <li
            className={cn(
                "group relative flex min-w-0 flex-col items-start gap-3.5 border-[1.5px] bg-background-secondary p-5",
                isLit && face.tone === "plain" ? "border-foreground shadow-[5px_5px_0_var(--panel-shadow)]" : TONES[face.tone].border,
            )}
        >
            {isLit && SCREWS.map((position) => <span key={position} aria-hidden="true" className={cn("absolute size-[7px] rounded-full border border-border-hover", position)} />)}
            <StatusLed status={isLit && isUpToDate ? "active" : face.led} label={isLit && isUpToDate ? "Last saved" : face.label} className={cn("max-w-full", TONES[face.tone].label)} />
            <h2 className="max-w-full font-display text-2xl leading-[1.1] font-extrabold tracking-[-0.02em] break-words uppercase lining-nums">
                {projectId === null ? name : (
                    // the whole card leads to the project; its buttons stay above
                    <Link to={projectPath(projectId)} className="focus-corners after:absolute after:inset-0">{name}</Link>
                )}
            </h2>
            {isLit && <DeviceScreen status={`${version.number === null ? "Saved" : `v${version.number} saved`} ${formatTimeAgo(version.savedAt)}`} className="w-full px-3! py-2.5!" />}
            <StateBody face={face} missingSamples={missingSamples} act={act} />
        </li>
    );
}
