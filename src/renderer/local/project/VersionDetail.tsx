// The version picked: when it was saved, and what it changed in the mixer. Its message is in the list.
import { History } from "lucide-react";
import { ChangeRows } from "@/app/projects/components/ChangeRows";
import { changeCountOf, type HistoryVersion } from "@/app/projects/history/components/ArrangementView";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { branchDisplayName } from "@/lib/branchName";
import { plural } from "@/lib/format";
import { serverMessage } from "@/lib/serverMessages";
import { formatDateTime } from "@/lib/time";
import { savedWhen } from "../../timeOf";

interface Props {
    version: HistoryVersion;
    branchName: string;
    /** "V15": the version it was compared with. */
    comparedTo: string | null;
    /** Saved by the user signed in. */
    isMine: boolean;
    /** null: it can't be brought back now, or a file here holds it, which the page opens. */
    onRestore: (() => void) | null;
}

export function VersionDetail({ version: { entry, label }, branchName, comparedTo, isMine, onRestore }: Props) {
    const { author, created_at: savedAt, source_daw: daw, source_project_filename: file } = entry.version;
    return (
        <section aria-labelledby="version-detail" className="version-detail flex min-w-0 flex-col gap-4 border border-line px-5 py-4">
            <div className="flex min-w-0 flex-col gap-2">
                <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
                    <h2 id="version-detail" className="min-w-0 leading-none"><Badge tone="inverse">{label} · {branchDisplayName(branchName)}</Badge></h2>
                    {onRestore && <Button variant="ghost" size="sm" className="-mr-3" icon={<History size={14} aria-hidden="true" />} onClick={onRestore}>Restaurer cette version</Button>}
                </div>
                <p className="text-[13px] text-foreground-muted">
                    Enregistrée{!isMine && ` par ${author?.username ?? "quelqu’un"}`} <time dateTime={savedAt} title={formatDateTime(savedAt)} className="font-[inherit]! tracking-[inherit]!">{savedWhen(savedAt)}</time>
                    {daw && ` depuis ${daw}`}
                    {file && <span className="break-all"> · {file}</span>}
                </p>
            </div>
            <Mixer entry={entry} comparedTo={comparedTo} />
        </section>
    );
}

function Mixer({ entry, comparedTo }: { entry: HistoryVersion["entry"]; comparedTo: string | null }) {
    const changes = changeCountOf(entry);
    const since = comparedTo ? ` depuis ${comparedTo}` : "";
    return (
        <div className="flex flex-col gap-1">
            <h3 className="caps-label text-foreground-muted">{changes === null ? "Mixeur" : `Mixeur · ${plural(changes, "changement")}${since}`}</h3>
            {changes !== null && changes > 0 && entry.changes.length > 0 ? (
                <ChangeRows changes={entry.changes} />
            ) : (
                <p className="text-[13px] text-foreground-muted">{withoutChanges(entry, comparedTo)}</p>
            )}
        </div>
    );
}

function withoutChanges({ status, status_message: reason }: HistoryVersion["entry"], comparedTo: string | null): string {
    if (status === "initial") return "Première version de cette variante : rien à comparer pour l’instant.";
    if (status === "unsupported") return reason ? serverMessage(reason) : "Impossible de comparer le mixeur de cette version.";
    return `Même mixeur que ${comparedTo ?? "la version d’avant"}. Les changements sont ailleurs dans le projet.`;
}
