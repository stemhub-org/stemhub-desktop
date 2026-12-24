import { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { formatDateTime, formatTimeAgo } from "@/lib/time";
import type { WaitingVersion } from "../../../shared/projects";
import { ask } from "../useAct";
import { MessageField } from "./MessageField";

interface Props {
    versions: readonly WaitingVersion[];
    /** The history they go in can't be shown. */
    isShown: boolean;
}

/** The versions only this computer has. The one whose message is being written stays until the end, whatever comes meanwhile. */
export function WaitingVersions({ versions, isShown }: Props) {
    const [writing, setWriting] = useState<WaitingVersion | null>(null);
    const isWritten = ({ versionId }: WaitingVersion) => versionId === writing?.versionId;
    const listed = isShown ? versions.toReversed() : [];
    const shown = writing === null || listed.some(isWritten) ? listed : [writing, ...listed];
    if (shown.length === 0) return null;
    return (
        <section aria-labelledby="waiting" className="flex min-w-0 flex-col border border-line">
            <h2 id="waiting" className="border-b border-line px-5 py-4 caps-label text-foreground-muted">{isShown ? "Enregistrées sur cet ordinateur, pas encore sur StemHub" : "Le message que tu écrivais"}</h2>
            <ul className="max-h-96 overflow-y-auto">
                {shown.map((version) => <Line key={version.versionId} version={version} isWriting={isWritten(version)} onWriting={(isWriting) => setWriting(isWriting ? version : null)} />)}
            </ul>
        </section>
    );
}

interface LineProps {
    version: WaitingVersion;
    isWriting: boolean;
    onWriting: (isWriting: boolean) => void;
}

function Line({ version: { versionId, message, savedAt, dawName, fileName }, isWriting, onWriting }: LineProps) {
    const button = useRef<HTMLButtonElement>(null);
    const close = () => {
        onWriting(false);
        // It is hidden until then.
        setTimeout(() => button.current?.focus());
    };
    return (
        <li className="flex flex-col gap-2 border-b border-line px-5 py-3.5 last:border-b-0">
            <div className="flex items-start justify-between gap-4">
                <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="text-sm font-[550] break-words">{message || "Sans message"}</p>
                    <p className="text-xs break-all text-foreground-muted">
                        <time dateTime={savedAt} title={formatDateTime(savedAt)}>{formatTimeAgo(savedAt)}</time> · {dawName} · {fileName}
                    </p>
                </div>
                {!isWriting && <Button ref={button} variant="ghost" size="sm" onClick={() => onWriting(true)}>{message ? "Modifier" : "Ajouter un message"}</Button>}
            </div>
            {isWriting && <MessageField label={fileName} message={message} isFocused onWriting={() => undefined} onSave={(next) => ask({ type: "set_message", versionId, message: next })} onClose={close} />}
        </li>
    );
}
