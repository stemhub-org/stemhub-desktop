// What auto-save does, opened from the title bar: the last save, the folders it follows, and a pause.
import { ChevronDown, Folder, Plus, Settings } from "lucide-react";
import { Link } from "react-router";
import { DeviceScreen } from "@/components/ui/DeviceScreen";
import { StatusLed } from "@/components/ui/StatusLed";
import { formatTimeAgo } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { AutoSaveStatus } from "../../shared/bridge";
import type { LocalProjects } from "../../shared/projects";
import { ActionButton } from "../local/StateBody";
import { useAct } from "../local/useAct";
import { useLocalProjects } from "../local/useLocalProjects";
import { SETTINGS_PATHS } from "../modes";
import { Switch } from "../Switch";
import { timeOf } from "../timeOf";
import { usePopover } from "../usePopover";
import { useAutoSave } from "./useAutoSave";

/** The state in the bar, and the panel under it. */
export function AutoSave() {
    const status = useAutoSave();
    const { isOpen, setIsOpen, root, button } = usePopover();
    if (!status) return null;
    return (
        <div ref={root} className="relative [app-region:no-drag]">
            <button
                ref={button}
                type="button"
                aria-expanded={isOpen}
                onClick={() => setIsOpen(!isOpen)}
                className={cn("relative flex h-7.5 items-center gap-2 px-2 focus-corners", isOpen ? "bg-background-tertiary" : "hover:bg-foreground/5")}
            >
                <Light status={status} />
                <ChevronDown size={14} aria-hidden="true" className={cn("text-foreground-muted", isOpen && "rotate-180")} />
            </button>
            {isOpen && <Panel status={status} onLeave={() => setIsOpen(false)} />}
        </div>
    );
}

function Light({ status: { pausedUntil } }: { status: AutoSaveStatus }) {
    return <StatusLed status={pausedUntil === null ? "active" : "idle"} label={pausedUntil === null ? "Auto-save on" : `Paused until ${timeOf(pausedUntil)}`} className="text-foreground!" />;
}

const TITLE = "caps-label text-foreground-muted";
const PART = "flex flex-col items-start gap-2 border-b border-line px-4 py-3.5";

function Panel({ status, onLeave }: { status: AutoSaveStatus; onLeave: () => void }) {
    const projects = useLocalProjects();
    const act = useAct();
    const last = lastSaveOf(projects?.cards ?? []);
    const waiting = projects?.waiting.length ?? 0;
    const isPaused = status.pausedUntil !== null;
    return (
        <section aria-label="Auto-save" className="absolute top-[calc(100%+0.5rem)] right-0 flex w-80 flex-col border-[1.5px] border-foreground bg-background shadow-[5px_5px_0_var(--panel-shadow)]">
            <div className="border-b border-line p-4">
                <Light status={status} />
                {isPaused && <p className="pt-2 text-[13px] text-foreground-muted">What you save meanwhile gets a version then.</p>}
            </div>
            {last && (
                <div className={PART}>
                    <h2 className={TITLE}>Last save</h2>
                    <DeviceScreen status={`${last.name}${last.number === null ? "" : ` · v${last.number}`}`} meta={formatTimeAgo(last.savedAt)} className="w-full px-3! py-2.5!" />
                </div>
            )}
            {waiting > 0 && (
                <div className={PART}>
                    <h2 className={TITLE}>Not on StemHub yet</h2>
                    <p className="text-[13px] text-foreground-muted">{waiting === 1 ? "1 version" : `${waiting} versions`}, safe on this computer. {projects?.problem}</p>
                </div>
            )}
            {projects && (
                <div className={PART}>
                    <h2 className={TITLE}>Watched folders</h2>
                    <ul className="flex max-h-48 w-full flex-col gap-2 overflow-y-auto">
                        {projects.folders.filter(({ isOn }) => isOn).map(({ path, label, projectCount }) => (
                            <li key={path} title={path} className="flex items-center gap-2">
                                <Folder size={14} aria-hidden="true" className="shrink-0 text-foreground-muted" />
                                <span className="min-w-0 flex-1 truncate text-[13px]">{label}</span>
                                <span className="shrink-0 text-xs text-foreground-muted">{projectCount === 1 ? "1 project" : `${projectCount} projects`}</span>
                            </li>
                        ))}
                    </ul>
                    <ActionButton button={{ label: "Add folder", icon: <Plus size={12} aria-hidden="true" />, action: { type: "add_folder" }, variant: "ghost" }} act={act} />
                </div>
            )}
            <Switch label="Pause for 1 hour" isOn={isPaused} onChange={window.stemhub.frame.pause} className="border-b border-line text-[13px]" />
            <Link to={SETTINGS_PATHS.local} onClick={onLeave} className="flex items-center gap-2 px-4 py-3.5 text-[13px] text-foreground-muted hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground">
                <Settings size={14} aria-hidden="true" />
                Settings
            </Link>
        </section>
    );
}

/** Of the projects here: one restored later may hold an older version. */
function lastSaveOf(cards: LocalProjects["cards"]): { name: string; number: number | null; savedAt: string } | null {
    const saves = cards.flatMap(({ name, version }) => (version ? [{ name, ...version }] : []));
    return saves.toSorted((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt))[0] ?? null;
}
