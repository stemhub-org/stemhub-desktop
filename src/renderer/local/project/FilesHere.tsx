import { X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { StatusLed } from "@/components/ui/StatusLed";
import type { ProjectFile } from "../../../shared/projects";
import { ActionButton } from "../StateBody";
import type { Act } from "../useAct";

interface Props {
    projectId: string;
    files: readonly ProjectFile[];
    /** "V3 · Mix original", or null when it isn't known. */
    versionOf: (versionId: string | null) => string | null;
    /** The name of the branch its next saves go on, when its version is on another. */
    nextOn: (file: ProjectFile) => string | null;
    act: Act;
}

/** The project's files on this computer: "Song" is still there once "Song_2" is, and so are the copies of older versions. */
export function FilesHere({ projectId, files, versionOf, nextOn, act }: Props) {
    const isFollowed = files.some((file) => !file.isStopped && !file.isListenOnly);
    return (
        <section aria-labelledby="files-here" className="flex min-w-0 flex-col border border-line">
            <h2 id="files-here" className="border-b border-line px-5 py-4 caps-label text-foreground-muted">Sur cet ordinateur</h2>
            {files.length === 0 && <p className="px-5 py-4 text-sm text-foreground-muted">Pas encore ici. Restaurer une version l’y met, dans un nouveau dossier.</p>}
            <ul className="max-h-80 overflow-y-auto">
                {files.map((file) => <FileLine key={file.file} file={file} version={versionOf(file.versionId)} next={nextOn(file)} act={act} />)}
            </ul>
            {isFollowed && (
                <div className="border-t border-line px-2 py-1.5" title="Les nouvelles sauvegardes n’auront plus de versions. Celles sur StemHub y restent.">
                    <ActionButton button={{ label: "Arrêter le suivi", action: { type: "stop", projectId }, variant: "ghost" }} act={act} />
                </div>
            )}
        </section>
    );
}

/** What the file holds. null while it isn't known. */
function contentsOf({ versionId, isOther, isListenOnly }: ProjectFile, version: string | null): string | null {
    if (versionId === null) return "Pas encore de version";
    if (isListenOnly) return version === null ? "Juste à écouter" : `${version} · juste à écouter`;
    return version !== null && isOther ? `Modifié depuis ${version}` : version;
}

function FileLine({ file: one, version, next, act }: { file: ProjectFile; version: string | null; next: string | null; act: Act }) {
    const { file, name, folder, dawName, isThere, missingSamples } = one;
    return (
        <li title={file} className="flex items-center justify-between gap-3 border-b border-line px-5 py-2.5 last:border-b-0">
            <div className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate text-sm font-[550]">{name}</span>
                <span className="truncate text-xs text-foreground-muted">{folder}</span>
                {isThere ? <span className="truncate text-xs text-foreground-muted">{contentsOf(one, version)}</span> : <StatusLed status="failed" label="Introuvable" className="text-signal-text!" />}
                {isThere && next !== null && <span className="truncate text-xs text-foreground-muted">Prochaines sauvegardes sur {next}</span>}
                {isThere && missingSamples.length > 0 && <span title={missingSamples.join("\n")} className="text-xs text-signal-text">Il manque peut-être des samples</span>}
            </div>
            {isThere
                ? dawName !== null && <ActionButton key="open" button={{ label: "Ouvrir", action: { type: "open", file }, variant: "ghost" }} act={act} />
                : (
                    <div className="flex shrink-0 items-center">
                        <ActionButton key="locate" button={{ label: "Localiser", action: { type: "locate", file }, variant: "ghost" }} act={act} />
                        <Button variant="icon" size="sm" aria-label={`Retirer ${name} de la liste`} title="Retirer de la liste" icon={<X size={14} aria-hidden="true" />} onClick={() => void act({ type: "remove_file", file })} />
                    </div>
                )}
        </li>
    );
}
