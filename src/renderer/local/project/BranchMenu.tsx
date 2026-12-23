import { useId } from "react";
import { ChevronDown, GitBranch, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePopover } from "../../usePopover";

interface Props {
    branches: readonly { id: string; name: string }[];
    shown: { id: string; name: string };
    /** Those a file of this computer is on. */
    here: ReadonlySet<string>;
    onPick: (branchId: string) => void;
    /** From the version shown. null: not now. */
    onNew: (() => void) | null;
    /** "Once V3 is on StemHub.", or null. */
    whyNotNew: string | null;
}

/** The branch shown, to look at another one or make one. */
export function BranchMenu({ branches, shown, here, onPick, onNew, whyNotNew }: Props) {
    const { isOpen, setIsOpen, root, button } = usePopover();
    const whyId = useId();
    const close = (then: () => void) => {
        setIsOpen(false);
        button.current?.focus();
        then();
    };
    return (
        <div ref={root} className="relative min-w-0">
            <button
                ref={button}
                type="button"
                aria-expanded={isOpen}
                aria-label={`Branch: ${shown.name}`}
                onClick={() => setIsOpen(!isOpen)}
                className="relative flex h-9 max-w-60 items-center gap-2 border border-foreground px-3 caps-label focus-corners hover:bg-foreground/5"
            >
                <GitBranch size={14} aria-hidden="true" className="shrink-0" />
                <span className="truncate">{shown.name}</span>
                <ChevronDown size={14} aria-hidden="true" className={cn("shrink-0", isOpen && "rotate-180")} />
            </button>
            {isOpen && (
                <div className="absolute top-[calc(100%+0.25rem)] right-0 z-20 w-max max-w-72 min-w-full border-[1.5px] border-foreground bg-background shadow-[5px_5px_0_var(--panel-shadow)]">
                    <ul aria-label="Branches" className="max-h-80 overflow-y-auto py-1">
                        {branches.map(({ id, name }) => (
                            <li key={id}>
                                <button
                                    type="button"
                                    aria-current={id === shown.id ? "true" : undefined}
                                    onClick={() => close(() => onPick(id))}
                                    className={cn(
                                        "flex h-10 w-full items-center gap-2 px-3 text-left text-sm hover:bg-background-tertiary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground",
                                        id === shown.id ? "font-bold" : "text-foreground-muted hover:text-foreground",
                                    )}
                                >
                                    <GitBranch size={14} aria-hidden="true" className="shrink-0" />
                                    <span className="truncate">{name}</span>
                                    {" "}
                                    {here.has(id) && <span className="ml-auto shrink-0 pl-3 text-xs font-normal text-foreground-muted">On this computer</span>}
                                </button>
                            </li>
                        ))}
                    </ul>
                    <button
                        type="button"
                        disabled={onNew === null}
                        aria-describedby={whyNotNew !== null ? whyId : undefined}
                        onClick={() => onNew && close(onNew)}
                        className="flex h-11 w-full items-center gap-2 border-t border-line px-3 text-left caps-label hover:bg-background-tertiary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground disabled:opacity-40"
                    >
                        <Plus size={14} aria-hidden="true" className="shrink-0" />
                        New branch
                    </button>
                    {whyNotNew !== null && <p id={whyId} className="px-3 pb-2.5 text-xs text-foreground-muted">{whyNotNew}</p>}
                </div>
            )}
        </div>
    );
}
