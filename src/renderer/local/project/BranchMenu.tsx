import { useId } from "react";
import { ChevronDown, GitBranch, Plus, Trash2 } from "lucide-react";
import { buttonClasses } from "@/components/ui/Button";
import { branchDisplayName, MAIN_BRANCH } from "@/lib/branchName";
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
    /** "Une fois V3 sur StemHub.", or null. */
    whyNotNew: string | null;
    /** Never for main. null: not for this user. */
    onDelete: ((branchId: string) => void) | null;
}

/** The branch shown, to look at another one or make one. */
export function BranchMenu({ branches, shown, here, onPick, onNew, whyNotNew, onDelete }: Props) {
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
                aria-label={`Variante : ${branchDisplayName(shown.name)}`}
                onClick={() => setIsOpen(!isOpen)}
                className={cn(buttonClasses("secondary"), "max-w-60 gap-2.5")}
            >
                <GitBranch size={16} aria-hidden="true" className="shrink-0" />
                <span className="truncate">{branchDisplayName(shown.name)}</span>
                <ChevronDown size={16} aria-hidden="true" className={cn("shrink-0", isOpen && "rotate-180")} />
            </button>
            {isOpen && (
                <div className="floating under-button absolute top-[calc(100%+0.5rem)] right-0 z-20 w-max max-w-72 min-w-full overflow-hidden">
                    <ul aria-label="Variantes" className="max-h-80 overflow-y-auto p-1.5">
                        {branches.map(({ id, name }) => (
                            <li key={id} className="flex items-center">
                                <button
                                    type="button"
                                    aria-current={id === shown.id ? "true" : undefined}
                                    onClick={() => close(() => onPick(id))}
                                    className={cn(
                                        "flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-[11px]! px-3 text-left text-sm hover:bg-background-secondary focus-visible:-outline-offset-2!",
                                        id === shown.id ? "bg-background-tertiary font-semibold" : "text-foreground-muted hover:text-foreground",
                                    )}
                                >
                                    <GitBranch size={14} aria-hidden="true" className="shrink-0" />
                                    <span className="truncate">{branchDisplayName(name)}</span>
                                    {" "}
                                    {here.has(id) && <span className="ml-auto shrink-0 pl-3 text-xs font-normal text-foreground-muted">Sur cet ordinateur</span>}
                                </button>
                                {onDelete && name !== MAIN_BRANCH && (
                                    <button
                                        type="button"
                                        aria-label={`Supprimer la variante ${name}`}
                                        title="Supprimer la variante"
                                        onClick={() => close(() => onDelete(id))}
                                        className="flex size-10 shrink-0 items-center justify-center rounded-[11px]! text-foreground-muted hover:text-signal-text focus-visible:-outline-offset-2!"
                                    >
                                        <Trash2 size={14} aria-hidden="true" />
                                    </button>
                                )}
                            </li>
                        ))}
                    </ul>
                    <div className="border-t border-line p-1.5">
                    <button
                        type="button"
                        disabled={onNew === null}
                        aria-describedby={whyNotNew !== null ? whyId : undefined}
                        onClick={() => onNew && close(onNew)}
                        className="flex h-10 w-full items-center gap-2.5 rounded-[11px]! px-3 text-left caps-label hover:bg-background-secondary focus-visible:-outline-offset-2! disabled:opacity-40"
                    >
                        <Plus size={14} aria-hidden="true" className="shrink-0" />
                        Nouvelle variante
                    </button>
                    {whyNotNew !== null && <p id={whyId} className="px-3 pb-2 text-xs text-foreground-muted">{whyNotNew}</p>}
                    </div>
                </div>
            )}
        </div>
    );
}
