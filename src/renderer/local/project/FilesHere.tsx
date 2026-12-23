import { StatusLed } from "@/components/ui/StatusLed";
import type { ProjectFile } from "../../../shared/projects";
import { ActionButton } from "../StateBody";
import type { Act } from "../useAct";

interface Props {
    projectId: string;
    files: readonly ProjectFile[];
    /** "V3 · main", or null when it isn't known. */
    versionOf: (versionId: string | null) => string | null;
    act: Act;
}

/** The project's files on this computer: "Song" is still there once "Song_2" is, and so are the copies of older versions. */
export function FilesHere({ projectId, files, versionOf, act }: Props) {
    const isStopped = files.length > 0 && files.every((file) => file.isStopped);
    const lineOf = (versionId: string | null, isOther: boolean) => {
        if (versionId === null) return "No version yet";
        const label = versionOf(versionId);
        return label !== null && isOther ? `Changed since ${label}` : label;
    };
    return (
        <section aria-labelledby="files-here" className="flex min-w-0 flex-col border border-line">
            <h2 id="files-here" className="border-b border-line px-5 py-4 caps-label text-foreground-muted">On this computer</h2>
            {files.length === 0 && <p className="px-5 py-4 text-sm text-foreground-muted">Not here yet. Opening a version brings it, in a new folder.</p>}
            <ul className="max-h-80 overflow-y-auto">
                {files.map(({ file, name, folder, versionId, isOther, dawName, isThere }) => (
                    <li key={file} title={file} className="flex items-center justify-between gap-3 border-b border-line px-5 py-2.5 last:border-b-0">
                        <div className="flex min-w-0 flex-col gap-0.5">
                            <span className="truncate text-sm font-bold">{name}</span>
                            <span className="truncate text-xs text-foreground-muted">{folder}</span>
                            {isThere ? <span className="truncate text-xs text-foreground-muted">{lineOf(versionId, isOther)}</span> : <StatusLed status="failed" label="Missing" className="text-signal-text!" />}
                        </div>
                        {isThere
                            ? dawName !== null && <ActionButton key="open" button={{ label: "Open", action: { type: "open", file }, variant: "ghost" }} act={act} />
                            : <ActionButton key="locate" button={{ label: "Locate", action: { type: "locate", file }, variant: "ghost" }} act={act} />}
                    </li>
                ))}
            </ul>
            {files.length > 0 && !isStopped && (
                <div className="border-t border-line px-5 py-1.5" title="New saves won't get versions. Those on StemHub stay there.">
                    <ActionButton button={{ label: "Stop versioning", action: { type: "stop", projectId }, variant: "ghost" }} act={act} />
                </div>
            )}
        </section>
    );
}
