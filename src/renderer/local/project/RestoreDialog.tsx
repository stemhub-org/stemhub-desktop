// Brings a version back to this computer: the project's file becomes it, or it goes in a new folder when there is none.
import { useCallback, useEffect, useRef, useState } from "react";
import { GitBranch, History } from "lucide-react";
import type { HistoryVersion } from "@/app/projects/history/components/ArrangementView";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Dialog } from "@/components/ui/Dialog";
import { branchNameFrom, type RestorePlan, type RestoreRequested } from "../../../shared/projects";
import { PROBLEM, type Act } from "../useAct";
import { BranchName, isNameFree, nameFrom } from "./BranchName";
import { inText } from "../../../shared/branches";

/**
 * What the user asked for:
 * - version: this version
 * - new_branch: the same, to go on with it on a new branch
 * - switch: to work on the branch, from this version
 */
export type RestoreFor = "version" | "new_branch" | "switch";

interface Props {
    projectId: string;
    projectName: string;
    version: HistoryVersion;
    wanted: RestoreFor;
    /** Its branch, or the one it is brought back for. */
    branch: { id: string; name: string };
    /** Nothing was saved on this branch since. */
    isLatest: boolean;
    /** All the project's. */
    branchNames: readonly string[];
    act: Act;
    onClose: () => void;
}

export function RestoreDialog({ projectId, projectName, version: { entry, label }, wanted, branch, isLatest, branchNames, act, onClose }: Props) {
    const { id: versionId, message } = entry.version;
    const requested: RestoreRequested = { projectId, versionId, number: Number(label.slice(1)) || null };
    const { plan, problem, ask } = usePlan(requested);
    const [name, setName] = useState(() => nameFrom(branch.name, branchNames));
    const [isOpened, setIsOpened] = useState(true);
    // The keyboard starts in the dialog, which gives it back at its end: it has to look first where it was.
    const body = useRef<HTMLDivElement>(null);
    const main = useRef<HTMLButtonElement>(null);
    const isPlanned = plan !== null;
    useEffect(() => {
        const field = body.current?.querySelector("input");
        field?.focus();
        field?.select();
    }, []);
    useEffect(() => {
        // Nothing to type: on what does it, once it can. Not when the user is on "Change".
        if (isPlanned && !body.current?.contains(document.activeElement)) main.current?.focus();
    }, [isPlanned]);
    const isNew = wanted === "new_branch";
    const canRestore = plan !== null && (!isNew || isNameFree(name, branchNames));

    const change = async () => {
        await act({ type: "choose_restore_folder", projectId });
        await ask();
    };
    const restore = () => {
        if (!canRestore) return;
        onClose();
        const then = isNew ? { kind: "new_branch" as const, name: branchNameFrom(name) } : { kind: "continue" as const, branchId: branch.id };
        void act({ type: "restore_version", ...requested, then, file: plan.file?.path ?? null, isOpened: isOpened && plan.dawName !== null });
    };

    return (
        <Dialog
            open
            onClose={onClose}
            className="max-w-[560px]"
            title={{ switch: `Passer sur ${inText(branch.name)}`, new_branch: "Nouvelle variante", version: `Restaurer ${label}` }[wanted]}
            footer={
                <>
                    {plan?.dawName && <Checkbox label={`Ouvrir dans ${plan.dawName} une fois prête`} checked={isOpened} onChange={(event) => setIsOpened(event.target.checked)} className="mr-auto self-center" />}
                    <Button variant="ghost" onClick={onClose}>Annuler</Button>
                    <Button ref={main} icon={wanted === "version" ? <History size={16} aria-hidden="true" /> : <GitBranch size={16} aria-hidden="true" />} disabled={!canRestore} onClick={restore}>
                        {{ switch: "Changer de variante", new_branch: "Créer", version: "Restaurer" }[wanted]}
                    </Button>
                </>
            }
        >
            <div ref={body} className="flex flex-col gap-5">
                <p className="text-sm break-words text-foreground-muted">{[...(wanted === "version" ? [] : [label]), message || "Sans message", projectName].join(" · ")}</p>
                {isNew && <BranchName name={name} names={branchNames} onChange={setName} onDone={restore} />}
                {plan === null && problem === null ? <p className="text-sm">…</p> : plan?.file ? (
                    <div className="flex flex-col gap-2 text-sm break-words">
                        <p title={plan.file.path}>{plan.file.name}, dans {plan.folder}, devient {label}. Ce qu’il contient maintenant reste sur StemHub.</p>
                        {plan.dawName && <p>S’il est ouvert dans {plan.dawName}, ferme-le d’abord : {plan.dawName} ne verrait pas qu’il a changé.</p>}
                    </div>
                ) : (
                    <div className="flex flex-col gap-2">
                        <h3 className="text-[13px] font-[550]">Dans un nouveau dossier</h3>
                        <div className="flex items-center gap-2">
                            <p title={plan?.folder} className="flex h-11 min-w-0 flex-1 items-center rounded-[10px] border border-line bg-background/60 px-4 text-sm">
                                {/* the end tells the most: which project, which version */}
                                <span dir="rtl" className="truncate"><bdi dir="ltr">{plan?.folder}</bdi></span>
                            </p>
                            <Button variant="secondary" onClick={() => void change()}>Modifier</Button>
                        </div>
                    </div>
                )}
                <p className="text-sm break-words text-foreground-muted">{nextSaves(wanted, isLatest, label, inText(branch.name))}</p>
                {problem !== null && (
                    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-signal-text">
                        <p className="min-w-0 flex-1">{problem}</p>
                        <Button variant="ghost" size="sm" onClick={() => void ask()}>Réessayer</Button>
                    </div>
                )}
                {plan?.newer && (
                    <p role="alert" className="border-l-2 border-signal pl-3 text-sm">
                        Enregistrée avec {plan.newer.saved}. Cet ordinateur a {plan.newer.here}, qui risque de ne pas l’ouvrir, ou de perdre ce qu’elle a de nouveau.
                    </p>
                )}
                {isOpened && plan?.openingHint && <p className="text-xs text-foreground-muted">{plan.openingHint}</p>}
            </div>
        </Dialog>
    );
}

/** Where the saves that follow go. */
function nextSaves(wanted: RestoreFor, isLatest: boolean, label: string, branch: string): string {
    if (wanted === "new_branch") return "Tes prochaines sauvegardes vont sur cette variante.";
    if (isLatest) return `Tes prochaines sauvegardes vont sur ${branch}.`;
    return `Si tu sauvegardes ensuite, une nouvelle variante commence toute seule. Les versions d’après ${label} restent sur ${branch}.`;
}

/** What restoring would do, as the app core tells. */
function usePlan({ projectId, versionId, number }: RestoreRequested) {
    const [answer, setAnswer] = useState<RestorePlan | { problem: string } | null>(null);
    const asks = useRef(0);
    const ask = useCallback(async () => {
        const mine = ++asks.current;
        const told = await window.stemhub.projects.planRestore({ projectId, versionId, number }).catch(() => ({ problem: PROBLEM }));
        // An earlier answer may come last, with the folder from before.
        if (mine === asks.current) setAnswer(told);
    }, [projectId, versionId, number]);
    useEffect(() => void ask(), [ask]);
    const isProblem = answer !== null && "problem" in answer;
    return { plan: isProblem ? null : answer, problem: isProblem ? answer.problem : null, ask };
}
