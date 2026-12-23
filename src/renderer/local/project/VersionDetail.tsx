// The version picked: its message, which can be changed, and what it changed in the mixer.
import { useEffect, useRef, useState } from "react";
import { History } from "lucide-react";
import { changeCountOf, type HistoryVersion } from "@/app/projects/history/components/ArrangementView";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { formatDateTime, formatTimeAgo } from "@/lib/time";
import type { MixerDiffChange } from "@/types/project";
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

// The server numbers the mixer from the Master (0).
const placeOf = ({ insert_index: index, insert_name: name }: MixerDiffChange) => {
    if (index === null) return "Project";
    return index === 0 ? "Master" : name || `Insert ${index}`;
};

export function VersionDetail({ version: { entry, label }, branchName, comparedTo, isMine, isHere, onRestore, onWriting, onMessage }: Props) {
    const [isEditing, setIsEditing] = useState(false);
    const editButton = useRef<HTMLButtonElement>(null);
    /** The field goes away with the keyboard's focus: "Edit" takes it, once it is back. */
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
    return (
        <section aria-labelledby="version-detail" className="flex min-w-0 flex-col gap-5 border border-line px-6 py-5">
            <div className="flex min-w-0 flex-col items-start gap-2.5">
                <Badge tone="inverse">{label} · {branchName}</Badge>
                <div className="flex w-full items-start justify-between gap-4">
                    <h2 id="version-detail" className="min-w-0 text-2xl leading-tight font-extrabold break-words">{message || "No message"}</h2>
                    {isMine && message && !isEditing && <Button ref={editButton} variant="ghost" size="sm" onClick={() => setIsEditing(true)}>Edit</Button>}
                </div>
                <p className="text-sm text-foreground-muted">
                    {author?.username ?? "Someone"} · saved <time dateTime={savedAt} title={formatDateTime(savedAt)}>{formatTimeAgo(savedAt)}</time>
                    {daw && ` from ${daw}`}
                    {file && <span className="break-all"> · {file}</span>}
                </p>
                {onRestore && <Button size="sm" variant={isHere ? "secondary" : "primary"} icon={<History size={15} aria-hidden="true" />} onClick={onRestore} className="my-1">Restore this version</Button>}
                {isMine && (isEditing || !message) && (
                    <div className="w-full">
                        <MessageField label={label} message={message} onWriting={write} onSave={onMessage} onClose={isEditing ? () => setIsEditing(false) : undefined} />
                    </div>
                )}
            </div>
            <Mixer entry={entry} comparedTo={comparedTo} />
        </section>
    );
}

function Mixer({ entry, comparedTo }: { entry: HistoryVersion["entry"]; comparedTo: string | null }) {
    const changes = changeCountOf(entry);
    const since = comparedTo ? ` since ${comparedTo}` : "";
    return (
        <div className="flex flex-col gap-2">
            <h3 className="caps-label text-foreground-muted">{changes === null ? "Mixer" : `Mixer · ${changes} ${changes === 1 ? "change" : "changes"}${since}`}</h3>
            {changes !== null && changes > 0 && entry.changes.length > 0 ? (
                <ul className="border-t border-line">
                    {entry.changes.map((change, index) => (
                        <li key={index} className="grid grid-cols-[9.375rem_minmax(0,1fr)] gap-4 border-b border-line py-2.5 text-[13px] leading-normal">
                            <span title={placeOf(change)} className="truncate font-bold uppercase">{placeOf(change)}</span>
                            <span className="break-words text-foreground-muted">{change.message}</span>
                        </li>
                    ))}
                </ul>
            ) : (
                <p className="text-sm text-foreground-muted">{withoutChanges(entry, comparedTo)}</p>
            )}
        </div>
    );
}

function withoutChanges({ status, status_message: reason }: HistoryVersion["entry"], comparedTo: string | null): string {
    if (status === "initial") return "The first version of this branch: there is nothing to compare it with yet.";
    if (status === "unsupported") return reason || "The mixer of this version can't be compared.";
    return `Same mixer as ${comparedTo ?? "the version before"}. The changes are elsewhere in the project.`;
}
