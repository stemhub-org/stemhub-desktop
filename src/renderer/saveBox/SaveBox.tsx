// The box in the corner of the screen after each save in the DAW: a message for the
// version, or nothing to do. It goes away by itself, unless the user is writing.
import { useEffect, useRef, useState, type FocusEvent, type FormEvent, type KeyboardEvent, type MouseEvent } from "react";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { cn } from "@/lib/utils";
import { MAX_MESSAGE_LENGTH } from "../../shared/saveBox";
import { useReportedHeight } from "../useReportedHeight";
import { useSavedVersion } from "./useSavedVersion";

const ADDED_MS = 2_000;
const FADE_MS = 200;

const numbered = (text: string, link: string, number: number | null) => (number === null ? text : `${text} ${link} v${number}`);

export function SaveBox() {
    const latest = useSavedVersion();
    const [version, setVersion] = useState(latest);
    const versionId = version?.versionId;
    const asked = version?.asked ?? null;
    const [step, setStep] = useState<"waiting" | "sending" | "added">("waiting");
    const [isLeaving, setIsLeaving] = useState(false);
    const [draft, setDraft] = useState("");
    const [isFocused, setIsFocused] = useState(false);
    const [isRemoved, setIsRemoved] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const box = useReportedHeight(version !== null, (height) => window.saveBox.resize(height));
    const field = useRef<HTMLInputElement>(null);
    /** What the app wrote in the field, not the user. */
    const filled = useRef("");
    // Counted again from the start when there is something new to read.
    const news = version && `${versionId} ${version.ownBranch?.name} ${version.asked}`;

    // Not while a message is being added: the user has to know how it went for that version.
    useEffect(() => {
        if (step !== "sending") setVersion(latest);
    }, [latest, step]);

    // Another save: what was being written goes with the newest one.
    useEffect(() => {
        setStep("waiting");
        setIsLeaving(false);
        // The message the version has already, to be changed. It isn't for the next one.
        const untouched = filled.current;
        const message = asked === null ? "" : (version?.message ?? "");
        filled.current = message;
        setDraft((now) => (now === "" || now === untouched ? message : now));
    }, [news]);

    // Once the field is there: it isn't while a message was just added.
    useEffect(() => {
        if (asked !== null && step === "waiting") field.current?.focus();
    }, [asked, versionId, step]);

    useEffect(() => {
        if (step !== "added") return;
        const timer = setTimeout(() => setIsLeaving(true), ADDED_MS);
        return () => clearTimeout(timer);
    }, [step]);

    useEffect(() => {
        if (!isLeaving || versionId === undefined) return;
        const timer = setTimeout(() => window.saveBox.close(versionId), FADE_MS);
        return () => clearTimeout(timer);
    }, [isLeaving, versionId]);

    if (!version) return null;

    const add = async (event: FormEvent) => {
        event.preventDefault();
        const message = draft.trim();
        if (step !== "waiting") return;
        if (message === (version.message ?? "")) return setIsLeaving(true);
        setStep("sending");
        setError(null);
        const problem = await window.saveBox.addMessage(version.versionId, message);
        if (problem !== null) {
            setError(`${numbered("Not added", "to", version.number)}. ${problem}`);
            return setStep("waiting");
        }
        setIsRemoved(message === "");
        setDraft("");
        setIsFocused(false);
        setStep("added");
    };
    const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") setIsLeaving(true);
    };
    const onBlur = (event: FocusEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setIsFocused(false);
    };
    const onClick = (event: MouseEvent) => {
        if (!(event.target as Element).closest("button")) field.current?.focus();
    };
    const isWriting = isFocused || draft !== "";

    return (
        <div ref={box} className={cn("save-box pr-[5px] pb-[5px]", isLeaving && "opacity-0")}>
            <form
                onSubmit={(event) => void add(event)}
                onKeyDown={onKeyDown}
                onFocus={() => setIsFocused(true)}
                onBlur={onBlur}
                onClick={onClick}
                className="flex flex-col gap-2.5 border-[1.5px] border-foreground bg-background px-4 py-3.5 text-foreground shadow-[5px_5px_0_var(--panel-shadow)]"
            >
                <div className="flex items-center gap-2">
                    <span aria-hidden="true" className="lime-marker size-2 shrink-0" />
                    <p className="min-w-0 flex-1 truncate text-[13px] leading-normal font-bold" title={version.projectName}>
                        {numbered("Saved", "as", version.number)} · {version.projectName}
                    </p>
                    <button
                        type="button"
                        aria-label="Close"
                        onClick={() => setIsLeaving(true)}
                        className="relative flex size-6 shrink-0 items-center justify-center text-foreground-muted focus-corners hover:text-foreground"
                    >
                        <X size={16} strokeWidth={2.25} aria-hidden="true" />
                    </button>
                </div>
                {version.ownBranch !== null && (
                    <p className="text-xs text-foreground-muted">
                        {version.ownBranch.from === null ? "Its branch was deleted" : `${version.ownBranch.from} has later versions`}, so this one is on a new branch: <span className="text-foreground">{version.ownBranch.name}</span>
                    </p>
                )}
                {step === "added" ? (
                    <div role="status" className="flex items-center gap-3">
                        <span className="flex size-8 shrink-0 items-center justify-center bg-lime text-ink">
                            <Check size={18} strokeWidth={2.5} aria-hidden="true" />
                        </span>
                        <p className="text-[13px] leading-normal font-bold">{isRemoved ? numbered("Message removed", "from", version.number) : numbered("Message added", "to", version.number)}</p>
                    </div>
                ) : (
                    <div className="flex items-center gap-2">
                        <Input
                            ref={field}
                            aria-label="Message"
                            aria-describedby={error === null ? undefined : "save-box-error"}
                            placeholder="Add a message (optional)"
                            value={draft}
                            maxLength={MAX_MESSAGE_LENGTH}
                            readOnly={step === "sending"}
                            invalid={error !== null}
                            onChange={(event) => setDraft(event.target.value)}
                            className="min-w-0 flex-1 focus:border-accent!"
                        />
                        {isWriting && (
                            <Button type="submit" loading={step === "sending"}>
                                Add <span aria-hidden="true" className="opacity-60">↵</span>
                            </Button>
                        )}
                    </div>
                )}
                {error !== null && (
                    <p id="save-box-error" role="alert" className="text-xs text-signal-text">
                        {error}
                    </p>
                )}
                {step === "waiting" && !isWriting && version.keptBy !== undefined && <p className="text-xs text-foreground-muted">Click to type. {version.keptBy} keeps the keyboard.</p>}
                {step === "waiting" && !isWriting && (
                    <div aria-hidden="true" className="h-0.5 bg-background-tertiary">
                        <div key={news} data-testid="time" onAnimationEnd={() => setIsLeaving(true)} className="save-box-time h-full lime-marker" />
                    </div>
                )}
            </form>
        </div>
    );
}
