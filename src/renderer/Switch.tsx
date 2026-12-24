import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface Props {
    label: string;
    /** What a screen reader calls it, when the label changes with its state. */
    name?: string;
    /** Under the label. */
    text?: ReactNode;
    isOn: boolean;
    onChange: (isOn: boolean) => void;
    className?: string;
}

/** A line with its switch on the right. */
export function Switch({ label, name = label, text, isOn, onChange, className }: Props) {
    const textId = useId();
    return (
        <button type="button" role="switch" aria-checked={isOn} aria-label={name} aria-describedby={text ? textId : undefined} onClick={() => onChange(!isOn)} className={cn("flex w-full items-center justify-between gap-4 text-left text-[13px]", className)}>
            <span className="flex min-w-0 flex-col gap-0.5">
                {label}
                {text && <span id={textId} className="text-xs font-normal text-foreground-muted">{text}</span>}
            </span>
            <span aria-hidden="true" className="switch-knob" />
        </button>
    );
}
