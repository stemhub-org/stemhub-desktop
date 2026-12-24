// The box in the corner of the screen at each save in the DAW: a message for the
// version, or nothing to do. It goes away by itself once the version is made, unless the user is writing.
import { useEffect, useRef, useState, type FocusEvent, type FormEvent, type KeyboardEvent, type MouseEvent } from "react";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { StatusLed } from "@/components/ui/StatusLed";
import { branchDisplayName } from "@/lib/branchName";
import { cn } from "@/lib/utils";
import { MAX_MESSAGE_LENGTH } from "../../shared/saveBox";
import { useReportedHeight } from "../useReportedHeight";
import { useSavedVersion } from "./useSavedVersion";

const ADDED_MS = 2_000;
const FADE_MS = 200;

/** "Message ajouté", then the version's number once it is known. */
const numbered = (text: string, link: string, number: number | null) => (number === null ? text : `${text}${link}v${number}`);

export function SaveBox() {
    const latest = useSavedVersion();
    const [version, setVersion] = useState(latest);
    const versionId = version?.versionId;
    const asked = version?.asked ?? null;
    const [step, setStep] = useState<"waiting" | "sending" | "added">("waiting");
    const [isLeaving, setIsLeaving] = useState(false);
    const [draft, setDraft] = useState("");
    const [isFocused, setIsFocused] = useState(false);
    /** The message just added; empty when it was removed. */
    const [added, setAdded] = useState("");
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
            setError(`${numbered("Message pas ajouté", " à ", version.number)}. ${problem}`);
            return setStep("waiting");
        }
        setAdded(message);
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
    const { isSaving = false, problem } = version;
    const title = problem !== undefined ? "Pas enregistré" : isSaving ? "Enregistrement…" : numbered("Enregistré", " : ", version.number);

    return (
        <div ref={box} className={cn("save-box p-4", isSaving && "save-box-held", isLeaving && "opacity-0")}>
            <form
                onSubmit={(event) => void add(event)}
                onKeyDown={onKeyDown}
                onFocus={() => setIsFocused(true)}
                onBlur={onBlur}
                onClick={onClick}
                className="floating flex flex-col gap-2.5 px-[17px] py-3.5 text-foreground"
            >
                <div className="flex items-center gap-2">
                    <p className="flex min-w-0 flex-1" title={version.projectName}>
                        <StatusLed status={problem !== undefined ? "failed" : isSaving ? "syncing" : "active"} label={`${title} · ${version.projectName}`} />
                    </p>
                    <button
                        type="button"
                        aria-label="Fermer"
                        onClick={() => setIsLeaving(true)}
                        className="-mr-1 flex size-6 shrink-0 items-center justify-center rounded-full! hover:bg-foreground/5"
                    >
                        <X size={16} aria-hidden="true" />
                    </button>
                </div>
                {version.ownBranch !== null && (
                    <p className="text-xs text-foreground-muted">
                        {version.ownBranch.from === null ? "Sa variante a été supprimée" : `« ${branchDisplayName(version.ownBranch.from)} » a des versions plus récentes`} : celle-ci est sur une nouvelle variante, <span className="text-foreground">{version.ownBranch.name}</span>
                    </p>
                )}
                {problem !== undefined && error === null && (
                    <p role="alert" className="text-xs text-signal-text">
                        {problem}
                    </p>
                )}
                {step === "added" ? (
                    <div className="flex items-start gap-2.5">
                        <Check size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
                        <div className="min-w-0">
                            <p role="status" className="text-sm font-[550]">{added === "" ? numbered("Message retiré", " de ", version.number) : numbered("Message ajouté", " à ", version.number)}</p>
                            {added !== "" && <p className="truncate text-xs text-foreground-muted">{added}</p>}
                        </div>
                    </div>
                ) : (problem === undefined || isWriting) && (
                    <div className="flex items-center gap-2">
                        <Input
                            ref={field}
                            aria-label="Message"
                            aria-describedby={error === null ? undefined : "save-box-error"}
                            placeholder="Ajoute un message (facultatif)"
                            value={draft}
                            maxLength={MAX_MESSAGE_LENGTH}
                            readOnly={step === "sending"}
                            invalid={error !== null}
                            onChange={(event) => setDraft(event.target.value)}
                            className="min-w-0 flex-1"
                        />
                        {isWriting && (
                            <Button type="submit" loading={step === "sending"}>
                                Ajouter <span aria-hidden="true" className="opacity-60">↵</span>
                            </Button>
                        )}
                    </div>
                )}
                {error !== null && (
                    <p id="save-box-error" role="alert" className="text-xs text-signal-text">
                        {error}
                    </p>
                )}
                {step === "waiting" && !isWriting && (
                    <>
                        <div className="flex items-center justify-between gap-3 text-xs text-foreground-muted">
                            <p>{version.keptBy !== undefined && `Clique pour écrire. ${version.keptBy} garde le clavier.`}</p>
                            <span key={news} aria-hidden="true" className="save-box-seconds font-mono" />
                        </div>
                        <div aria-hidden="true" className="h-[3px] overflow-hidden rounded-full bg-background-tertiary">
                            <div key={news} data-testid="time" onAnimationEnd={() => setIsLeaving(true)} className="save-box-time h-full rounded-full bg-(--focus)" />
                        </div>
                    </>
                )}
            </form>
        </div>
    );
}
