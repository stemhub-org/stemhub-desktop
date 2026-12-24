// What auto-save does, opened from the title bar: the last save, the folders it follows, and a pause.
import { ChevronDown, Plus, Settings } from "lucide-react";
import { Link } from "react-router";
import { StatusLed } from "@/components/ui/StatusLed";
import { plural } from "@/lib/format";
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

const labelOf = ({ pausedUntil }: AutoSaveStatus) => (pausedUntil === null ? "Auto activé" : `En pause jusqu’à ${timeOf(pausedUntil)}`);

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
                className="flex h-[34px] items-center gap-2.5 border border-line bg-(--surface) px-3 hover:border-border-hover"
            >
                <StatusLed status={status.pausedUntil === null ? "active" : "idle"} label={labelOf(status)} />
                <ChevronDown size={15} aria-hidden="true" className={cn("transition-[rotate]", isOpen && "rotate-180")} />
            </button>
            {isOpen && <Panel status={status} onLeave={() => setIsOpen(false)} />}
        </div>
    );
}

const PART = "flex flex-col items-start gap-2.5 border-b border-line px-5 py-4";

function Panel({ status, onLeave }: { status: AutoSaveStatus; onLeave: () => void }) {
    const projects = useLocalProjects();
    const act = useAct();
    const last = lastSaveOf(projects?.cards ?? []);
    const waiting = projects?.waiting.length ?? 0;
    const isPaused = status.pausedUntil !== null;
    const { pause } = window.stemhub.frame;
    return (
        <section aria-label="Enregistrement auto" className="floating under-button absolute top-[calc(100%+0.5rem)] right-0 flex w-[340px] flex-col">
            <div className={PART}>
                <Switch label={labelOf(status)} name="Enregistrement auto" isOn={!isPaused} onChange={(isOn) => pause(!isOn)} className="text-sm font-semibold" />
                {isPaused && <p className="text-xs text-foreground-muted">Ce que tu sauvegardes d’ici là aura une version ensuite.</p>}
                {last && (
                    <p className="max-w-full truncate text-xs text-foreground-muted">
                        Dernière : {last.name}
                        {last.number !== null && ` · v${last.number}`} · {formatTimeAgo(last.savedAt)}
                    </p>
                )}
            </div>
            {waiting > 0 && (
                <div className={PART}>
                    <h2 className="caps-label text-foreground-muted">Pas encore sur StemHub</h2>
                    <p className="text-xs text-foreground-muted">{plural(waiting, "version")} en sécurité sur cet ordinateur. {projects?.problem}</p>
                </div>
            )}
            {projects && (
                <div className={PART}>
                    <h2 className="caps-label text-foreground-muted">Dossiers surveillés</h2>
                    <ul className="flex max-h-48 w-full flex-col gap-3 overflow-y-auto">
                        {projects.folders.filter(({ isOn }) => isOn).map(({ path, label, projectCount }) => (
                            <li key={path} title={path} className="flex items-center gap-2">
                                <span className="min-w-0 flex-1 truncate text-sm">{label}</span>
                                <span className="shrink-0 text-xs text-foreground-muted">{plural(projectCount, "projet")}</span>
                            </li>
                        ))}
                    </ul>
                    <ActionButton button={{ label: "Ajouter un dossier", icon: <Plus size={15} aria-hidden="true" />, action: { type: "add_folder" }, variant: "ghost" }} act={act} />
                </div>
            )}
            <div className={PART}>
                <Switch label="Pause d’une heure" isOn={isPaused} onChange={pause} className="text-sm" />
            </div>
            <Link to={SETTINGS_PATHS.local} onClick={onLeave} className="flex items-center gap-2.5 rounded-b-[17px] px-5 py-3.5 text-[13px] text-foreground-muted hover:bg-foreground/5 hover:text-foreground">
                <Settings size={15} aria-hidden="true" />
                Réglages
            </Link>
        </section>
    );
}

/** Of the projects here: one restored later may hold an older version. */
function lastSaveOf(cards: LocalProjects["cards"]): { name: string; number: number | null; savedAt: string } | null {
    const saves = cards.flatMap(({ name, version }) => (version ? [{ name, ...version }] : []));
    return saves.toSorted((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt))[0] ?? null;
}
