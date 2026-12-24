import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { MAX_MESSAGE_LENGTH } from "../../../shared/saveBox";

interface Props {
    /** "V16" */
    label: string;
    message: string | null;
    /** Gives why it couldn't be changed, or null. */
    onSave: (message: string | null) => Promise<string | null>;
    /** Whether it takes the keyboard's focus as it appears. */
    isFocused: boolean;
    /** The user is about to type. */
    onWriting: () => void;
    /** What closes the field, when the version has a message already. */
    onClose?: () => void;
}

export function MessageField({ label, message, isFocused, onWriting, onSave, onClose }: Props) {
    const [draft, setDraft] = useState(message ?? "");
    const [isSending, setIsSending] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const next = draft.trim();
    const save = async (event: FormEvent) => {
        event.preventDefault();
        if (isSending) return;
        if (next === (message ?? "")) return onClose?.();
        setIsSending(true);
        const refused = await onSave(next || null);
        setIsSending(false);
        setProblem(refused);
        if (refused === null) onClose?.();
    };
    return (
        <form onSubmit={(event) => void save(event)} onKeyDown={(event) => event.key === "Escape" && onClose?.()} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-start gap-2.5">
                <Input
                    aria-label={`Message de ${label}`}
                    aria-describedby={problem === null ? undefined : "message-problem"}
                    placeholder={"Ajoute un message, ex. slide de 808 sur le drop"}
                    value={draft}
                    maxLength={MAX_MESSAGE_LENGTH}
                    readOnly={isSending}
                    invalid={problem !== null}
                    autoFocus={isFocused}
                    onFocus={onWriting}
                    onChange={(event) => setDraft(event.target.value)}
                    className="min-w-48 flex-1"
                />
                <Button type="submit" variant="secondary" loading={isSending} disabled={!onClose && next === ""}>
                    {onClose ? "Enregistrer" : "Ajouter"}
                </Button>
                {onClose && <Button variant="ghost" onClick={onClose}>Annuler</Button>}
            </div>
            {problem !== null && <p id="message-problem" role="alert" className="text-sm text-signal-text">{problem}</p>}
        </form>
    );
}
