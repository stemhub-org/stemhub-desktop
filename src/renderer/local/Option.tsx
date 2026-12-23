import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface Props {
    /** The same for the options of one choice. */
    group: string;
    isPicked: boolean;
    onPick: () => void;
    title: string;
    text?: string;
    badge?: ReactNode;
    children?: ReactNode;
}

/** One of a few choices, with what it does. */
export function Option({ group, isPicked, onPick, title, text, badge, children }: Props) {
    return (
        <div className={cn("border-[1.5px] px-4 py-3.5", isPicked ? "border-foreground bg-foreground/5" : "border-line")}>
            <label className="flex cursor-pointer items-start gap-3">
                <input
                    type="radio"
                    name={group}
                    checked={isPicked}
                    onChange={onPick}
                    className={cn(
                        "mt-px grid size-[18px] shrink-0 cursor-pointer appearance-none place-items-center rounded-full border-[1.5px] border-foreground/40 checked:border-foreground",
                        "before:size-2 before:rounded-full checked:before:bg-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground",
                    )}
                />
                <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2 text-sm font-bold break-words">{title}{badge}</span>
                    {text && <span className="text-xs text-foreground-muted">{text}</span>}
                </span>
            </label>
            {children && <div className="pl-[30px]">{children}</div>}
        </div>
    );
}
