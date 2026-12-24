import { Folder, Plus, X } from "lucide-react";
import type { WatchedFolder } from "../../shared/projects";
import { ActionButton } from "./StateBody";
import type { Act } from "./useAct";

/** The folders where every project saved gets versions. */
export function FolderBar({ folders, act }: { folders: readonly WatchedFolder[]; act: Act }) {
    return (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
            <ul aria-label="Dossiers surveillés" className="contents">
                {folders.filter(({ isOn }) => isOn).map(({ path, label }) => (
                    <li key={path} title={path} className="flex h-8 max-w-80 items-center gap-2 rounded-full border border-line pr-1.5 pl-3 text-[13px] font-semibold">
                        <Folder size={15} aria-hidden="true" className="shrink-0" />
                        <span className="truncate">{label}</span>
                        <button type="button" aria-label={`Ne plus surveiller ${label}`} title="Les nouveaux projets sauvegardés ici n’auront plus de versions. Ceux que tu as déjà continuent." onClick={() => void act({ type: "remove_folder", path })} className="rounded-full! p-1 text-foreground-muted hover:bg-foreground/5 hover:text-foreground">
                            <X size={13} aria-hidden="true" />
                        </button>
                    </li>
                ))}
            </ul>
            <ActionButton button={{ label: "Ajouter un dossier", icon: <Plus size={15} aria-hidden="true" />, action: { type: "add_folder" }, variant: "secondary" }} act={act} />
        </div>
    );
}
