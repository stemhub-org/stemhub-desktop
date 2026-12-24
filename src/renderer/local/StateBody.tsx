// What a project's state says and offers, on its card and on its page.
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { cn } from "@/lib/utils";
import type { ProjectAction } from "../../shared/projects";
import type { CardButton, CardFace } from "./cardFace";
import type { Act } from "./useAct";

/** Longer lists scroll. */
const NAMES_IN_VIEW = 4;

export function StateBody({ face, missingSamples, act }: { face: CardFace; missingSamples: readonly string[]; act: Act }) {
    const [asking, setAsking] = useState<Confirmed | null>(null);
    return (
        <>
            {face.text && <p className="max-w-full text-xs break-words text-foreground-muted">{face.text}</p>}
            {face.items && <FileNames names={face.items} />}
            {missingSamples.length > 0 && (
                <div className="max-w-full text-xs text-signal-text">
                    <p>{missingSamples.length === 1 ? "Il manque peut-être un sample :" : `Il manque peut-être ${missingSamples.length} samples :`}</p>
                    <FileNames names={missingSamples} />
                </div>
            )}
            {face.buttons.length > 0 && (
                <div className="relative z-10 mt-auto flex w-full flex-wrap items-center gap-2 pt-1.5">
                    {face.buttons.map((button) => <ActionButton key={JSON.stringify(button.action)} button={button} act={async (action) => (button.confirm ? setAsking({ ...button.confirm, action }) : act(action))} />)}
                </div>
            )}
            {/* outside of the buttons' layer, or the next cards' would show over it */}
            {asking && <Confirm asking={asking} act={act} onClose={() => setAsking(null)} />}
        </>
    );
}

function FileNames({ names }: { names: readonly string[] }) {
    const isLong = names.length > NAMES_IN_VIEW;
    return (
        <ul tabIndex={isLong ? 0 : undefined} aria-label="Samples" className={cn("max-w-full text-xs text-foreground-muted", isLong && "relative z-10 max-h-20 overflow-y-auto")}>
            {names.map((name) => <li key={name} className="break-all">{name}</li>)}
        </ul>
    );
}

export function ActionButton({ button, act }: { button: CardButton; act: Act }) {
    const [isBusy, setIsBusy] = useState(false);
    const run = async () => {
        setIsBusy(true);
        await act(button.action);
        setIsBusy(false);
    };
    return (
        <Button variant={button.variant} size={button.size ?? "sm"} icon={button.icon} loading={isBusy} onClick={() => void run()} className="max-w-full">
            <span className="truncate">{button.label}</span>
        </Button>
    );
}

type Confirmed = NonNullable<CardButton["confirm"]> & { action: ProjectAction };

function Confirm({ asking: { title, text, button, cancel, isSafe = false, action }, act, onClose }: { asking: Confirmed; act: Act; onClose: () => void }) {
    const confirm = () => {
        onClose();
        void act(action);
    };
    return (
        <Dialog
            open
            onClose={onClose}
            title={title}
            footer={
                <>
                    <Button variant="ghost" onClick={onClose}>{cancel}</Button>
                    <Button variant={isSafe ? "primary" : "danger"} onClick={confirm}>{button}</Button>
                </>
            }
        >
            <p className="text-sm text-foreground-muted">{text}</p>
        </Dialog>
    );
}
