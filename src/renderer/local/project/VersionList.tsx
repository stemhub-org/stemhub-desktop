// The versions of the branch shown, with their messages: the one picked can be given another there.
import { useEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import type { HistoryVersion } from "@/app/projects/history/components/ArrangementView";
import { Selection } from "@/components/StudioMotion";
import { Button } from "@/components/ui/Button";
import { branchDisplayName, MAIN_BRANCH } from "@/lib/branchName";
import { formatDateTime, formatTimeAgo } from "@/lib/time";
import { cn } from "@/lib/utils";
import { MessageField } from "./MessageField";

interface Props {
    branchName: string;
    /** Newest first. */
    versions: readonly HistoryVersion[];
    selectedId: string;
    /** Saved by the user signed in, who can change its message. */
    isMine: (version: HistoryVersion) => boolean;
    onSelect: (versionId: string) => void;
    /** Gives why it couldn't be changed, or null. */
    onMessage: (versionId: string, message: string | null) => Promise<string | null>;
}

export function VersionList({ branchName, versions, selectedId, isMine, onSelect, onMessage }: Props) {
    return (
        <section aria-labelledby="branch-versions" className="flex min-w-0 flex-col border border-line">
            <h2 id="branch-versions" className="flex min-w-0 gap-1 border-b border-line px-5 py-4 caps-label text-foreground-muted">
                <span className="shrink-0">{branchName === MAIN_BRANCH ? "Historique du" : "Historique de"}</span>
                <span title={branchDisplayName(branchName)} className="truncate text-foreground">{branchName === MAIN_BRANCH ? "mix original" : branchName}</span>
            </h2>
            <ol className="version-list max-h-[36rem] overflow-y-auto">
                {versions.map((version) => {
                    const { id, created_at: savedAt } = version.entry.version;
                    const isShown = id === selectedId;
                    // Another version saved while its message is typed mustn't take its place: writing picks it.
                    const pick = () => onSelect(id);
                    return (
                        <li key={id} data-shown={isShown || undefined} className={cn("grid min-h-12 grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-3 py-1.5 pr-5 pl-[38px] text-sm", !isShown && "hover:bg-foreground/[0.03]")}>
                            {isShown && <Selection group="version-row" />}
                            <span className="text-xs font-extrabold tabular-nums">{version.label}</span>
                            {isShown && isMine(version)
                                ? <OwnMessage version={version} onPick={pick} onSave={(message) => onMessage(id, message)} />
                                : <Message version={version} isShown={isShown} onPick={pick} />}
                            <time dateTime={savedAt} title={formatDateTime(savedAt)} className="text-xs text-foreground-muted tabular-nums">{formatTimeAgo(savedAt)}</time>
                        </li>
                    );
                })}
            </ol>
        </section>
    );
}

/** The whole row picks the version. */
function Message({ version: { entry, label }, isShown, onPick }: { version: HistoryVersion; isShown: boolean; onPick: () => void }) {
    const text = entry.version.message || "Sans message";
    return (
        <button
            type="button"
            aria-current={isShown ? "true" : undefined}
            aria-label={`${label} · ${text}`}
            onClick={onPick}
            className={cn("min-w-0 text-left break-words after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-foreground", !isShown && "line-clamp-2", !entry.version.message && "text-foreground-muted")}
        >
            {text}
        </button>
    );
}

function OwnMessage({ version, onPick, onSave }: { version: HistoryVersion; onPick: () => void; onSave: (message: string | null) => Promise<string | null> }) {
    const { message } = version.entry.version;
    const [isEditing, setIsEditing] = useState(false);
    const editButton = useRef<HTMLButtonElement>(null);
    /** The field goes away with the keyboard's focus: the pencil takes it, once it is back. */
    const wasWriting = useRef(false);
    useEffect(() => {
        if (!wasWriting.current || isEditing || !editButton.current) return;
        wasWriting.current = false;
        if (document.activeElement === document.body) editButton.current.focus();
    });
    const write = () => {
        wasWriting.current = true;
        onPick();
    };
    if (isEditing || !message) {
        return (
            <div className="min-w-0 py-1.5">
                <MessageField label={version.label} message={message} onWriting={write} onSave={onSave} onClose={isEditing ? () => setIsEditing(false) : undefined} />
            </div>
        );
    }
    return (
        <div className="flex min-w-0 items-center gap-1">
            <Message version={version} isShown onPick={onPick} />
            <Button ref={editButton} variant="icon" size="sm" aria-label="Modifier le message" title="Modifier le message" className="z-10" icon={<Pencil size={14} aria-hidden="true" />} onClick={() => setIsEditing(true)} />
        </div>
    );
}
