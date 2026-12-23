import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SetupStep } from "../modes";

const STEPS = ["Sign in", "Your projects", "After each save"];

/** How far the first launch is, in the title bar. */
export function SetupSteps({ current }: { current: SetupStep }) {
    return (
        <ol aria-label="First launch" className="flex items-center gap-7 caps-label text-foreground-muted">
            {STEPS.map((name, index) => {
                const step = index + 1;
                const isCurrent = step === current;
                return (
                    <li key={name} aria-current={isCurrent ? "step" : undefined} className={cn("flex items-center gap-2", isCurrent && "text-foreground dark:text-accent")}>
                        {isCurrent && <span aria-hidden="true" className="lime-marker size-2" />}
                        {step < current && <Check size={12} strokeWidth={3} role="img" aria-label="Done:" className="text-foreground dark:text-accent" />}
                        {step} {name}
                    </li>
                );
            })}
        </ol>
    );
}
