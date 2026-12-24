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
        <div className={cn("rounded-[13px] border transition-colors", isPicked ? "border-foreground-muted bg-background-secondary" : "border-line hover:border-foreground-muted")}>
            <label className="flex cursor-pointer items-start gap-3 px-4 py-3.5">
                <input
                    type="radio"
                    name={group}
                    checked={isPicked}
                    onChange={onPick}
                    className={cn(
                        "mt-px grid size-[18px] shrink-0 cursor-pointer appearance-none place-items-center rounded-full border-foreground-muted! checked:border-foreground!",
                        "before:size-2 before:rounded-full checked:before:bg-foreground",
                    )}
                />
                {/* The website lights the text next to a picked radio; here the frame is lit. */}
                <span className="flex min-w-0 flex-col gap-1 bg-transparent! shadow-none!">
                    <span className="flex flex-wrap items-center gap-2 text-sm font-[550] break-words">{title}{badge}</span>
                    {text && <span className="text-xs text-foreground-muted">{text}</span>}
                </span>
            </label>
            {children && <div className="pr-4 pb-4 pl-[46px]">{children}</div>}
        </div>
    );
}
