// The version picked: its message, which can be changed, and what it changed in the mixer.
import { useEffect, useRef, useState } from "react";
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
import { MessageField } from "./MessageField";

interface Props {
    version: HistoryVersion;
    branchName: string;
    /** "V15": the version it was compared with. */
    comparedTo: string | null;
    /** Saved by the user signed in, who can change its message. */
    isMine: boolean;
    /** Whether a file of this computer holds it, to be opened. */
    isHere: boolean;
    /** null: it can't be brought back now. */
    onRestore: (() => void) | null;
    /** The user is about to write its message: another version saved meanwhile mustn't take its place. */
    onWriting: () => void;
    onMessage: (message: string | null) => Promise<string | null>;
}

export function VersionDetail({ version: { entry, label }, branchName, comparedTo, isMine, isHere, onRestore, onWriting, onMessage }: Props) {
    const [isEditing, setIsEditing] = useState(false);
    const editButton = useRef<HTMLButtonElement>(null);
    /** The field goes away with the keyboard's focus: "Modifier le message" takes it, once it is back. */
    const wasWriting = useRef(false);
    useEffect(() => {
        if (!wasWriting.current || isEditing || !editButton.current) return;
        wasWriting.current = false;
        if (document.activeElement === document.body) editButton.current.focus();
    });
    const write = () => {
        wasWriting.current = true;
        onWriting();
    };
    const { author, created_at: savedAt, message, source_daw: daw, source_project_filename: file } = entry.version;
    const isWriting = isMine && (isEditing || !message);
    return (
        <section aria-labelledby="version-detail" className="version-detail flex min-w-0 flex-col gap-5 border border-line px-[22px] py-5">
            <div className="flex min-w-0 flex-col items-start gap-3">
                <Badge tone="inverse">{label} · {branchDisplayName(branchName)}</Badge>
                <h2 id="version-detail" className="text-2xl leading-tight break-words">{message || "Sans message"}</h2>
                <p className="text-[13px] text-foreground-muted">
                    Enregistrée{!isMine && ` par ${author?.username ?? "quelqu’un"}`} <time dateTime={savedAt} title={formatDateTime(savedAt)} className="font-[inherit]! tracking-[inherit]!">{savedWhen(savedAt)}</time>
                    {daw && ` depuis ${daw}`}
                    {file && <span className="break-all"> · {file}</span>}
                </p>
                {isWriting && (
                    <div className="w-full">
                        <MessageField label={label} message={message} onWriting={write} onSave={onMessage} onClose={isEditing ? () => setIsEditing(false) : undefined} />
                    </div>
                )}
                {(onRestore || (isMine && !isWriting)) && (
                    <div className="flex flex-wrap items-center gap-2">
                        {onRestore && <Button variant={isHere ? "secondary" : "primary"} icon={<History size={16} aria-hidden="true" />} onClick={onRestore}>Restaurer cette version</Button>}
                        {isMine && !isWriting && <Button ref={editButton} variant="ghost" onClick={() => setIsEditing(true)}>Modifier le message</Button>}
                    </div>
                )}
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
