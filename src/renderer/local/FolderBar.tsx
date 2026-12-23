import { Folder, Plus, X } from "lucide-react";
import type { ProjectAction, WatchedFolder } from "../../shared/projects";
import { ActionButton } from "./ProjectCard";

/** The folders where every project saved gets versions. */
export function FolderBar({ folders, act }: { folders: readonly WatchedFolder[]; act: (action: ProjectAction) => Promise<void> }) {
    return (
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            {folders.length > 0 && <span className="caps-label text-foreground-muted">Folders</span>}
            <ul aria-label="Folders" className="contents">
                {folders.map(({ path, label, isAdded }) => (
                    <li key={path} title={path} className="flex h-9 max-w-80 items-center gap-2 border border-line px-3 text-[13px]">
                        <Folder size={14} aria-hidden="true" className="shrink-0 text-foreground-muted" />
                        <span className="truncate">{label}</span>
                        {isAdded && (
                            <button type="button" aria-label={`Stop following ${label}`} title="New projects saved here won't get versions. Those you have go on." onClick={() => void act({ type: "remove_folder", path })} className="relative -mr-1 focus-corners p-1 text-foreground-muted hover:text-foreground">
                                <X size={12} aria-hidden="true" />
                            </button>
                        )}
                    </li>
                ))}
            </ul>
            <ActionButton button={{ label: "Add folder", icon: <Plus size={14} aria-hidden="true" />, action: { type: "add_folder" }, variant: "secondary" }} act={act} />
        </div>
    );
}
