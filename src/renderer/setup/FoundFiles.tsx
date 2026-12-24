import { FileMusic } from "lucide-react";
import { Checkbox } from "@/components/ui/Checkbox";
import { LoadingSteps } from "@/components/ui/LoadingSteps";
import { plural } from "@/lib/format";
import { MAX_FOUND, type FoundFile } from "../../shared/projects";
import { isPickable } from "./pickedFiles";

interface Props {
    found: readonly FoundFile[] | null;
    picked: ReadonlySet<string>;
    onTick: (files: readonly string[], isTicked: boolean) => void;
}

const WHAT: Record<FoundFile["kind"], (projectName: string | null) => string> = {
    known: () => "Déjà sur StemHub",
    alike: (projectName) => `Ressemble à ton projet « ${projectName} »`,
    new: () => "Nouveau projet",
};

const titleOf = (count: number) => (count >= MAX_FOUND ? `Les ${MAX_FOUND} derniers fichiers projet sauvegardés` : plural(count, "fichier projet trouvé", "fichiers projet trouvés"));

/** The project files already in the folders, to send now or not. */
export function FoundFiles({ found, picked, onTick }: Props) {
    if (found === null) return <LoadingSteps label="Recherche de tes fichiers projet" />;
    if (found.length === 0) return <p className="text-sm text-foreground-muted">Pas encore de fichier projet dans ces dossiers. Le prochain que tu y sauvegardes aura sa première version.</p>;
    const pickable = found.filter(isPickable).map(({ file }) => file);
    const isEach = picked.size === pickable.length;
    return (
        <section aria-labelledby="files-found" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-4">
                <h2 id="files-found" className="caps-label text-foreground-muted">{titleOf(found.length)}</h2>
                {pickable.length > 1 && (
                    <button type="button" onClick={() => onTick(pickable, !isEach)} className="text-[13px] text-foreground-muted underline underline-offset-4 hover:text-foreground">
                        {isEach ? "Tout décocher" : "Tout cocher"}
                    </button>
                )}
            </div>
            <ul className="card max-h-80 divide-y divide-line overflow-y-auto">
                {found.map(({ file, name, kind, projectName }) => (
                    <li key={file} title={file} className="flex items-center gap-4 px-[17px] py-2">
                        <FileMusic size={16} strokeWidth={1.8} aria-hidden="true" className="shrink-0" />
                        <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate text-sm leading-snug font-[550]">{name}</span>
                            <span className="truncate text-xs leading-normal text-foreground-muted">{WHAT[kind](projectName)}</span>
                        </span>
                        {kind !== "known" && <Checkbox checked={picked.has(file)} onChange={(event) => onTick([file], event.target.checked)} aria-label={`Envoyer ${name} sur StemHub`} label="Envoyer sur StemHub" className="shrink-0" />}
                    </li>
                ))}
            </ul>
            {pickable.length > 0 && <p className="text-xs text-foreground-muted">Ceux que tu ne coches pas restent sur cet ordinateur jusqu’à ta prochaine sauvegarde.</p>}
        </section>
    );
}
