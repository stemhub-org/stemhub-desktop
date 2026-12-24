import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SetupStep } from "../modes";

const STEPS = ["Connexion", "Tes projets", "Après chaque sauvegarde"];

/** How far the first launch is, in the title bar. */
export function SetupSteps({ current }: { current: SetupStep }) {
    return (
        <ol aria-label="Premier lancement" className="flex items-center gap-7 text-[13px] font-[550] text-foreground-muted">
            {STEPS.map((name, index) => {
                const step = index + 1;
                const isCurrent = step === current;
                return (
                    <li key={name} aria-current={isCurrent ? "step" : undefined} className={cn("flex items-center gap-2", isCurrent && "text-foreground")}>
                        <span className={cn("grid size-5 place-items-center rounded-full border text-[11px]", isCurrent ? "border-foreground bg-foreground text-background" : "border-line")}>
                            {step < current ? <Check size={11} strokeWidth={2} role="img" aria-label="Terminé :" /> : step}
                        </span>
                        {name}
                    </li>
                );
            })}
        </ol>
    );
}
