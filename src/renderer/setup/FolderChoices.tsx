import { Plus, X } from "lucide-react";
import { Checkbox } from "@/components/ui/Checkbox";
import { plural } from "@/lib/format";
import type { FoundFile, WatchedFolder } from "../../shared/projects";
import { ActionButton } from "../local/StateBody";
import type { Act } from "../local/useAct";

const countOf = (count: number) => plural(count, "fichier projet", "fichiers projet");

/** The folders to follow: the DAWs' usual ones, that the user can leave out, and the user's own. */
export function FolderChoices({ folders, found, act }: { folders: readonly WatchedFolder[]; found: readonly FoundFile[] | null; act: Act }) {
    const isAutomatic = folders.some(({ dawName }) => dawName !== null);
    return (
        <section aria-labelledby="watched-folders" className="card flex flex-col items-start gap-[18px] px-[27px] py-6">
            <div className="flex w-full items-baseline justify-between gap-4">
                <h2 id="watched-folders" className="text-lg">Dossiers surveillés</h2>
                {isAutomatic && <p className="text-xs text-foreground-muted">Trouvés automatiquement</p>}
            </div>
            {folders.length === 0 ? (
                <p className="text-sm text-foreground-muted">StemHub n’a pas trouvé où ton logiciel sauvegarde ses projets. Ajoute le dossier où tu les sauvegardes.</p>
            ) : (
                <ul aria-label="Dossiers" className="w-full divide-y divide-line rounded-[13px] border border-line">
                    {folders.map(({ path, label, dawName, isOn }) => {
                        const count = found && countOf(found.filter(({ watchedIn }) => watchedIn === path).length);
                        return (
                            <li key={path} title={path} className="flex min-h-[53px] items-center gap-3 px-[17px] py-3 text-sm">
                                {dawName === null ? (
                                    <span className="min-w-0 flex-1 truncate font-mono text-[13px]">{label}</span>
                                ) : (
                                    <Checkbox checked={isOn} onChange={() => void act(isOn ? { type: "remove_folder", path } : { type: "follow_folder", path })} label={label} className="min-w-0 flex-1 font-mono text-[13px] wrap-anywhere text-foreground!" />
                                )}
                                <span className="shrink-0 text-xs text-foreground-muted">{[dawName && `Par défaut dans ${dawName}`, isOn && count].filter(Boolean).join(" · ")}</span>
                                {dawName === null && (
                                    <button type="button" aria-label={`Ne plus surveiller ${label}`} onClick={() => void act({ type: "remove_folder", path })} className="-mr-1 rounded-full! p-1 text-foreground-muted hover:bg-foreground/5 hover:text-foreground">
                                        <X size={13} aria-hidden="true" />
                                    </button>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
            <ActionButton button={{ label: folders.length === 0 ? "Ajouter un dossier" : "Ajouter un autre dossier", icon: <Plus size={15} aria-hidden="true" />, action: { type: "add_folder" }, variant: "secondary" }} act={act} />
        </section>
    );
}
