import { ChevronDown, GitBranch } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePopover } from "../../usePopover";

interface Props {
    branches: readonly { id: string; name: string }[];
    shown: { id: string; name: string };
    onPick: (branchId: string) => void;
}

/** The branch shown, to go to another one. */
export function BranchMenu({ branches, shown, onPick }: Props) {
    const { isOpen, setIsOpen, root, button } = usePopover();
    const pick = (branchId: string) => {
        setIsOpen(false);
        button.current?.focus();
        onPick(branchId);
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
                <ul aria-label="Branches" className="absolute top-[calc(100%+0.25rem)] right-0 z-20 max-h-80 w-max max-w-72 min-w-full overflow-y-auto border-[1.5px] border-foreground bg-background py-1 shadow-[5px_5px_0_var(--panel-shadow)]">
                    {branches.map(({ id, name }) => (
                        <li key={id}>
                            <button
                                type="button"
                                aria-current={id === shown.id ? "true" : undefined}
                                onClick={() => pick(id)}
                                className={cn(
                                    "flex h-10 w-full items-center gap-2 px-3 text-left text-sm hover:bg-background-tertiary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground",
                                    id === shown.id ? "font-bold" : "text-foreground-muted hover:text-foreground",
                                )}
                            >
                                <GitBranch size={14} aria-hidden="true" className="shrink-0" />
                                <span className="truncate">{name}</span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
