import { X } from "lucide-react";
import { StatusLed } from "@/components/ui/StatusLed";
import { cn } from "@/lib/utils";
import type { AfterSave } from "../../shared/settings";

/** What the corner of the screen shows after a save, drawn only: nothing works in it. */
export function BoxPreview({ afterSave, dawName }: { afterSave: AfterSave; dawName: string }) {
    const isAsking = afterSave === "ask";
    return (
        <div aria-hidden="true" data-testid="preview" className="flex min-h-[172px] items-end justify-end rounded-[13px] bg-background-secondary p-3">
            {afterSave === "nothing" ? (
                <p className="m-auto text-[13px] text-foreground-muted">Rien ne s’affiche</p>
            ) : (
                <div className="floating flex w-90 max-w-full flex-col gap-2.5 px-[17px] py-3.5">
                    <div className="flex items-center gap-2">
                        <StatusLed status="active" label="Enregistré : v17 · Night Drive" className="flex-1" />
                        <X size={16} />
                    </div>
                    <div className={cn("flex h-11 items-center rounded-[10px] border bg-background px-3.5 text-sm text-foreground-muted", isAsking ? "border-foreground" : "border-line")}>
                        {isAsking && <span className="mr-0.5 h-4.5 w-px bg-foreground" />}
                        Ajoute un message (facultatif)
                    </div>
                    <p className="text-xs text-foreground-muted">{isAsking ? "Écris tout de suite. Entrée l’ajoute." : `Clique pour écrire. ${dawName} garde le clavier.`}</p>
                    {!isAsking && (
                        <div className="h-[3px] overflow-hidden rounded-full bg-background-tertiary">
                            <div className="h-full w-3/5 rounded-full bg-(--focus)" />
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
