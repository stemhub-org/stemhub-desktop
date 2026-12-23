// Brings a version back to this computer: where, and what for. The user's own files stay as they are.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { History } from "lucide-react";
import type { HistoryVersion } from "@/app/projects/history/components/ArrangementView";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { cn } from "@/lib/utils";
import { MAX_BRANCH_NAME_LENGTH, type RestorePlan, type RestoreRequested, type RestoreThen } from "../../../shared/projects";
import type { Act } from "../useAct";

interface Props {
    projectId: string;
    projectName: string;
    version: HistoryVersion;
    branchName: string;
    /** Nothing was saved on its branch since. */
    isLatest: boolean;
    /** All the project's. */
    branchNames: readonly string[];
    act: Act;
    onClose: () => void;
}

const isTaken = (name: string, names: readonly string[]) => names.some((other) => other.toLowerCase() === name.toLowerCase());

/** "main-alt", then "main-alt-2". */
export function nameFrom(branchName: string, names: readonly string[]): string {
    const wanted = `${branchName.slice(0, MAX_BRANCH_NAME_LENGTH - 10)}-alt`;
    let name = wanted;
    for (let copy = 2; isTaken(name, names); copy += 1) name = `${wanted}-${copy}`;
    return name;
}

export function RestoreDialog({ projectId, projectName, version: { entry, label }, branchName, isLatest, branchNames, act, onClose }: Props) {
    const { id: versionId, message } = entry.version;
    const requested: RestoreRequested = { projectId, versionId, number: Number(label.slice(1)) || null };
    const { plan, problem, ask } = usePlan(requested);
    const [picked, setThen] = useState<RestoreThen["kind"]>(isLatest ? "continue" : "new_branch");
    // Someone may save on the branch meanwhile.
    const then = picked === "continue" && !isLatest ? "new_branch" : picked;
    const [name, setName] = useState(() => nameFrom(branchName, branchNames));
    const [isOpened, setIsOpened] = useState(true);
    const nameId = useId();
    // The keyboard starts in the dialog, which gives it back at its end: it has to look first where it was.
    const choices = useRef<HTMLFieldSetElement>(null);
    useEffect(() => choices.current?.querySelector<HTMLInputElement>("input:checked")?.focus(), []);
    const isNameTaken = then === "new_branch" && isTaken(name.trim(), branchNames);
    const canRestore = plan !== null && !(then === "new_branch" && (isNameTaken || name.trim() === ""));

    const change = async () => {
        await act({ type: "choose_restore_folder", projectId });
        await ask();
    };
    const restore = () => {
        if (!canRestore) return;
        onClose();
        void act({ type: "restore_version", ...requested, then: then === "new_branch" ? { kind: then, name: name.trim() } : { kind: then }, isOpened: isOpened && plan.dawName !== null });
    };

    return (
        <Dialog
            open
            onClose={onClose}
            title={`Restore ${label}`}
            footer={
                <>
                    {plan?.dawName && <Checkbox label={`Open in ${plan.dawName} when ready`} checked={isOpened} onChange={(event) => setIsOpened(event.target.checked)} className="mr-auto self-center" />}
                    <Button variant="ghost" onClick={onClose}>Cancel</Button>
                    <Button icon={<History size={16} aria-hidden="true" />} disabled={!canRestore} onClick={restore}>Restore</Button>
                </>
            }
        >
            <div className="flex flex-col gap-5">
                <p className="text-sm break-words text-foreground-muted">{message || "No message"} · {projectName}</p>
                <div className="flex flex-col gap-2">
                    <h3 className="caps-label text-foreground-muted">Into a new folder</h3>
                    <div className="flex items-center gap-2">
                        <p title={plan?.folder} className="flex h-11 min-w-0 flex-1 items-center border border-line px-3 text-sm">
                            {/* the end tells the most: which project, which version */}
                            <span dir="rtl" className="truncate"><bdi dir="ltr">{plan?.folder ?? (problem === null ? "…" : "")}</bdi></span>
                        </p>
                        <Button variant="secondary" onClick={() => void change()}>Change</Button>
                    </div>
                </div>
                {problem !== null && (
                    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-signal-text">
                        <p className="min-w-0 flex-1">{problem}</p>
                        <Button variant="ghost" size="sm" onClick={() => void ask()}>Try again</Button>
                    </div>
                )}
                {plan?.newer && (
                    <p role="alert" className="border-l-2 border-signal pl-3 text-sm">
                        Saved with {plan.newer.saved}. This computer has {plan.newer.here}, which may not open it, or may lose what is new in it.
                    </p>
                )}
                <fieldset ref={choices} className="flex min-w-0 flex-col gap-2">
                    <legend className="mb-2 caps-label text-foreground-muted">Then</legend>
                    {isLatest && <Option isPicked={then === "continue"} onPick={() => setThen("continue")} title={`Keep working on ${branchName}`} text="Your next saves go on this branch." />}
                    <Option isPicked={then === "new_branch"} onPick={() => setThen("new_branch")} title="Keep working from it on a new branch">
                        {then === "new_branch" && (
                            <div className="flex flex-col gap-1.5 pt-2.5">
                                <Input id={nameId} aria-label="Name of the new branch" aria-describedby={isNameTaken ? `${nameId}-error` : undefined} value={name} maxLength={MAX_BRANCH_NAME_LENGTH} invalid={isNameTaken} onChange={(event) => setName(event.target.value)} onKeyDown={(event) => event.key === "Enter" && restore()} />
                                {isNameTaken && <p id={`${nameId}-error`} role="alert" className="text-sm text-signal-text">This project already has a branch with this name.</p>}
                            </div>
                        )}
                    </Option>
                    <Option isPicked={then === "listen"} onPick={() => setThen("listen")} title="Just listen or take a part from it" text="A copy to look at. StemHub saves no versions from it." />
                </fieldset>
                {isOpened && plan?.openingHint && <p className="text-xs text-foreground-muted">{plan.openingHint}</p>}
            </div>
        </Dialog>
    );
}

/** What restoring would do, as the app core tells. */
function usePlan({ projectId, versionId, number }: RestoreRequested) {
    const [answer, setAnswer] = useState<RestorePlan | { problem: string } | null>(null);
    const asks = useRef(0);
    const ask = useCallback(async () => {
        const mine = ++asks.current;
        const told = await window.stemhub.projects.planRestore({ projectId, versionId, number }).catch(() => ({ problem: "Something went wrong. Try again." }));
        // An earlier answer may come last, with the folder from before.
        if (mine === asks.current) setAnswer(told);
    }, [projectId, versionId, number]);
    useEffect(() => void ask(), [ask]);
    const isProblem = answer !== null && "problem" in answer;
    return { plan: isProblem ? null : answer, problem: isProblem ? answer.problem : null, ask };
}

function Option({ isPicked, onPick, title, text, children }: { isPicked: boolean; onPick: () => void; title: string; text?: string; children?: ReactNode }) {
    return (
        <div className={cn("border-[1.5px] px-4 py-3.5", isPicked ? "border-foreground bg-foreground/5" : "border-line")}>
            <label className="flex cursor-pointer items-start gap-3">
                <input
                    type="radio"
                    name="then"
                    checked={isPicked}
                    onChange={onPick}
                    className={cn(
                        "mt-px grid size-[18px] shrink-0 cursor-pointer appearance-none place-items-center rounded-full border-[1.5px] border-foreground/40 checked:border-foreground",
                        "before:size-2 before:rounded-full checked:before:bg-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground",
                    )}
                />
                <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-sm font-bold break-words">{title}</span>
                    {text && <span className="text-xs text-foreground-muted">{text}</span>}
                </span>
            </label>
            {children && <div className="pl-[30px]">{children}</div>}
        </div>
    );
}
