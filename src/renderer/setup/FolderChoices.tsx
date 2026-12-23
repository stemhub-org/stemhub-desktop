import { Plus, X } from "lucide-react";
import { Checkbox } from "@/components/ui/Checkbox";
import { DevicePanel } from "@/components/ui/DevicePanel";
import type { FoundFile, WatchedFolder } from "../../shared/projects";
import { ActionButton } from "../local/StateBody";
import type { Act } from "../local/useAct";

const countOf = (count: number) => (count === 1 ? "1 project file" : `${count} project files`);

/** The folders to follow: the DAWs' usual ones, that the user can leave out, and the user's own. */
export function FolderChoices({ folders, found, act }: { folders: readonly WatchedFolder[]; found: readonly FoundFile[] | null; act: Act }) {
    return (
        <DevicePanel label="Watched folders" serial={folders.some(({ dawName }) => dawName !== null) ? "Found automatically" : undefined}>
            {folders.length === 0 && <p className="text-sm text-foreground-muted">StemHub didn&apos;t find where your DAW saves its projects. Add the folder you save them in.</p>}
            <ul aria-label="Folders" className="flex flex-col gap-2.5">
                {folders.map(({ path, label, dawName, isOn }) => {
                    const count = found && countOf(found.filter(({ watchedIn }) => watchedIn === path).length);
                    return (
                        <li key={path} title={path} className="flex items-center gap-3 bg-well px-3.5 py-3 text-sm shadow-[inset_0_2px_0_var(--well-edge),inset_0_0_0_1px_var(--line)]">
                            {dawName === null ? (
                                <span className="min-w-0 flex-1 truncate">{label}</span>
                            ) : (
                                <Checkbox checked={isOn} onChange={() => void act(isOn ? { type: "remove_folder", path } : { type: "follow_folder", path })} label={label} className="min-w-0 flex-1 wrap-anywhere text-foreground!" />
                            )}
                            <span className="shrink-0 text-xs text-foreground-muted">{[dawName && `${dawName} default`, isOn && count].filter(Boolean).join(" · ")}</span>
                            {dawName === null && (
                                <button type="button" aria-label={`Stop following ${label}`} onClick={() => void act({ type: "remove_folder", path })} className="relative -mr-1 focus-corners p-1 text-foreground-muted hover:text-foreground">
                                    <X size={12} aria-hidden="true" />
                                </button>
                            )}
                        </li>
                    );
                })}
            </ul>
            <div className="flex">
                <ActionButton button={{ label: folders.length === 0 ? "Add a folder" : "Add another folder", icon: <Plus size={14} aria-hidden="true" />, action: { type: "add_folder" }, variant: "secondary" }} act={act} />
            </div>
        </DevicePanel>
    );
}
