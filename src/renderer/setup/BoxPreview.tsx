import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AfterSave } from "../../shared/settings";

/** What the corner of the screen shows after a save, drawn only: nothing works in it. */
export function BoxPreview({ afterSave, dawName }: { afterSave: AfterSave; dawName: string }) {
    const isAsking = afterSave === "ask";
    return (
        <div aria-hidden="true" data-testid="preview" className="flex min-h-40 items-end justify-end bg-well p-4 shadow-[inset_0_2px_0_var(--well-edge),inset_0_0_0_1px_var(--line)]">
            {afterSave === "nothing" ? (
                <p className="m-auto caps-label text-foreground-muted">Nothing shows</p>
            ) : (
                <div className="flex w-90 max-w-full flex-col gap-2.5 border-[1.5px] border-foreground bg-background px-4 py-3.5 shadow-[5px_5px_0_var(--panel-shadow)]">
                    <div className="flex items-center gap-2 text-[13px] font-bold">
                        <span className="lime-marker size-2" />
                        <span className="flex-1">Saved as v17 · Night Drive</span>
                        <X size={16} className="text-foreground-muted" />
                    </div>
                    <div className={cn("flex h-11 items-center border-[1.5px] px-3.5 text-sm text-foreground-muted", isAsking ? "border-foreground dark:border-accent" : "border-line")}>
                        {isAsking && <span className="mr-0.5 h-4.5 w-px bg-foreground" />}
                        Add a message (optional)
                    </div>
                    <p className="text-xs text-foreground-muted">{isAsking ? "Type right away. Enter adds it." : `Click to type. ${dawName} keeps the keyboard.`}</p>
                    {!isAsking && (
                        <div className="h-0.5 bg-background-tertiary">
                            <div className="h-full w-3/5 lime-marker" />
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
