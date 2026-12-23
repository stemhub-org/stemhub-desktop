import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/Button";
import { DeviceScreen } from "@/components/ui/DeviceScreen";
import { Dialog } from "@/components/ui/Dialog";
import { StatusLed } from "@/components/ui/StatusLed";
import { formatTimeAgo } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { ProjectAction, ProjectCard as Project } from "../../shared/projects";
import { faceOf, type CardButton } from "./cardFace";

const TONES = {
    plain: { border: "border-line", label: "" },
    new: { border: "border-slate", label: "text-slate-text!" },
    alert: { border: "border-line", label: "text-signal-text!" },
};
const SCREWS = ["left-1.5 top-1.5", "right-1.5 top-1.5", "bottom-1.5 left-1.5", "bottom-1.5 right-1.5"];
/** Those the last save has, whether or not it is on StemHub yet. */
const LIT = new Set<Project["state"]["kind"]>(["up_to_date", "new_project", "sending", "waiting"]);
/** Longer lists scroll. */
const NAMES_IN_VIEW = 4;

interface Props {
    project: Project;
    /** The last one worked on here: it stands out, with its version on a screen. */
    isLast: boolean;
    isChecked: boolean;
    act: (action: ProjectAction) => Promise<void>;
}

export function ProjectCard({ project, isLast, isChecked, act }: Props) {
    const [asking, setAsking] = useState<Confirmed | null>(null);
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
                    <Link to={`/projects?id=${projectId}`} className="focus-corners after:absolute after:inset-0">{name}</Link>
                )}
            </h2>
            {isLit && <DeviceScreen status={`${version.number === null ? "Saved" : `v${version.number} saved`} ${formatTimeAgo(version.savedAt)}`} className="w-full px-3! py-2.5!" />}
            {face.text && <p className="max-w-full text-sm break-words text-foreground-muted">{face.text}</p>}
            {face.items && <FileNames names={face.items} />}
            {missingSamples.length > 0 && (
                <div className="max-w-full text-sm text-signal-text">
                    <p>{missingSamples.length === 1 ? "A sample may be missing:" : `${missingSamples.length} samples may be missing:`}</p>
                    <FileNames names={missingSamples} />
                </div>
            )}
            {face.buttons.length > 0 && (
                <div className="relative z-10 mt-auto flex w-full flex-wrap items-center gap-x-4 gap-y-2">
                    {face.buttons.map((button) => <ActionButton key={JSON.stringify(button.action)} button={button} act={async (action) => (button.confirm ? setAsking({ ...button.confirm, action }) : act(action))} />)}
                </div>
            )}
            {/* outside of the buttons' layer, or the next cards' would show over it */}
            {asking && <Confirm asking={asking} act={act} onClose={() => setAsking(null)} />}
        </li>
    );
}

function FileNames({ names }: { names: readonly string[] }) {
    const isLong = names.length > NAMES_IN_VIEW;
    return (
        <ul tabIndex={isLong ? 0 : undefined} aria-label="Samples" className={cn("max-w-full text-sm text-foreground-muted", isLong && "relative z-10 max-h-24 overflow-y-auto")}>
            {names.map((name) => <li key={name} className="break-all">{name}</li>)}
        </ul>
    );
}

export function ActionButton({ button, act }: { button: CardButton; act: Props["act"] }) {
    const [isBusy, setIsBusy] = useState(false);
    const run = async () => {
        setIsBusy(true);
        await act(button.action);
        setIsBusy(false);
    };
    return (
        // without its side padding, a ghost button's text lines up with the card's, on any line
        <Button variant={button.variant} size="sm" icon={button.icon} loading={isBusy} onClick={() => void run()} className={cn("max-w-full", button.variant === "ghost" && "px-0! text-foreground-muted! hover:bg-transparent! hover:text-foreground!")}>
            <span className="truncate">{button.label}</span>
        </Button>
    );
}

type Confirmed = NonNullable<CardButton["confirm"]> & { action: ProjectAction };

function Confirm({ asking: { title, text, action }, act, onClose }: { asking: Confirmed; act: Props["act"]; onClose: () => void }) {
    const confirm = () => {
        onClose();
        void act(action);
    };
    return (
        <Dialog
            open
            onClose={onClose}
            title={title}
            footer={
                <>
                    <Button variant="ghost" onClick={onClose}>Keep it</Button>
                    <Button variant="danger" onClick={confirm}>Discard</Button>
                </>
            }
        >
            <p className="text-sm text-foreground-muted">{text}</p>
        </Dialog>
    );
}
