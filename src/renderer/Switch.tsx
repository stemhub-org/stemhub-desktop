import { cn } from "@/lib/utils";

/** A line with its switch on the right. */
export function Switch({ label, isOn, onChange, className }: { label: string; isOn: boolean; onChange: (isOn: boolean) => void; className?: string }) {
    return (
        <button type="button" role="switch" aria-checked={isOn} onClick={() => onChange(!isOn)} className={cn("flex items-center justify-between gap-4 px-4 py-3.5 text-left hover:bg-foreground/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground", className)}>
            {label}
            <span aria-hidden="true" className={cn("flex h-[18px] w-8 shrink-0 items-center border-[1.5px] px-[2.5px]", isOn ? "justify-end border-foreground" : "border-line")}>
                <span className={cn("size-2.5", isOn ? "lime-marker" : "bg-foreground-muted")} />
            </span>
        </button>
    );
}
