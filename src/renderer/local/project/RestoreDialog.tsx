// Brings a version back to this computer: where, and what for. The user's own files stay as they are.
import { useCallback, useEffect, useRef, useState } from "react";
import { GitBranch, History } from "lucide-react";
import type { HistoryVersion } from "@/app/projects/history/components/ArrangementView";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Dialog } from "@/components/ui/Dialog";
import { branchNameFrom, type RestorePlan, type RestoreRequested, type RestoreThen } from "../../../shared/projects";
import { Option } from "../Option";
import { PROBLEM, type Act } from "../useAct";
import { BranchName, isNameFree, nameFrom } from "./BranchName";
import { inText } from "../../../shared/branches";

/**
 * What the user asked for:
 * - version: this version, for what they choose there
 * - new_branch: the same, a new branch first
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
    const [picked, setThen] = useState<RestoreThen["kind"]>(isLatest && wanted !== "new_branch" ? "continue" : "new_branch");
    // Someone may save on the branch meanwhile.
    const then = picked === "continue" && !isLatest ? "new_branch" : picked;
    const [name, setName] = useState(() => nameFrom(branch.name, branchNames));
    const [isOpened, setIsOpened] = useState(true);
    // The keyboard starts in the dialog, which gives it back at its end: it has to look first where it was.
    const body = useRef<HTMLDivElement>(null);
    const main = useRef<HTMLButtonElement>(null);
    const isPlanned = plan !== null;
    useEffect(() => {
        if (wanted !== "switch") body.current?.querySelector<HTMLElement>("input:checked")?.focus();
        // Nothing to pick: on what does it, once it can. Not when the user is on "Change".
        else if (isPlanned && !body.current?.contains(document.activeElement)) main.current?.focus();
    }, [wanted, isPlanned]);
    const canRestore = plan !== null && (then !== "new_branch" || isNameFree(name, branchNames));
    const chosen: RestoreThen = then === "new_branch" ? { kind: then, name: branchNameFrom(name) } : then === "continue" ? { kind: then, branchId: branch.id } : { kind: then };

    const change = async () => {
        await act({ type: "choose_restore_folder", projectId });
        await ask();
    };
    const restore = () => {
        if (!canRestore) return;
        onClose();
        void act({ type: "restore_version", ...requested, then: chosen, isOpened: isOpened && plan.dawName !== null });
    };

    return (
        <Dialog
            open
            onClose={onClose}
            className="max-w-[560px]"
            title={wanted === "switch" ? `Passer sur ${inText(branch.name)}` : `Restaurer ${label}`}
            footer={
                <>
                    {plan?.dawName && <Checkbox label={`Ouvrir dans ${plan.dawName} une fois prête`} checked={isOpened} onChange={(event) => setIsOpened(event.target.checked)} className="mr-auto self-center" />}
                    <Button variant="ghost" onClick={onClose}>Annuler</Button>
                    <Button ref={main} icon={wanted === "switch" ? <GitBranch size={16} aria-hidden="true" /> : <History size={16} aria-hidden="true" />} disabled={!canRestore} onClick={restore}>
                        {wanted === "switch" ? "Changer de variante" : "Restaurer"}
                    </Button>
                </>
            }
        >
            <div ref={body} className="flex flex-col gap-5">
                <p className="text-sm break-words text-foreground-muted">{[...(wanted === "switch" ? [label] : []), message || "Sans message", projectName].join(" · ")}</p>
                <div className="flex flex-col gap-2">
                    <h3 className="text-[13px] font-[550]">Dans un nouveau dossier</h3>
                    <div className="flex items-center gap-2">
                        <p title={plan?.folder} className="flex h-11 min-w-0 flex-1 items-center rounded-[10px] border border-line bg-background/60 px-4 text-sm">
                            {/* the end tells the most: which project, which version */}
                            <span dir="rtl" className="truncate"><bdi dir="ltr">{plan?.folder ?? (problem === null ? "…" : "")}</bdi></span>
                        </p>
                        <Button variant="secondary" onClick={() => void change()}>Modifier</Button>
                    </div>
                </div>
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
                {wanted === "switch" && <p className="text-sm break-words">Tes fichiers restent tels quels. Cette variante arrive dans son propre dossier, et ce que tu y sauvegardes va dessus.</p>}
                {wanted !== "switch" && <fieldset className="flex min-w-0 flex-col gap-2">
                    <legend className="mb-2 text-[13px] font-[550]">Ensuite</legend>
                    {isLatest && <Option group="then" isPicked={then === "continue"} onPick={() => setThen("continue")} title={`Continuer sur ${inText(branch.name)}`} text="Tes prochaines sauvegardes vont sur cette variante." />}
                    <Option group="then" isPicked={then === "new_branch"} onPick={() => setThen("new_branch")} title="Continuer à partir d’elle sur une nouvelle variante">
                        {then === "new_branch" && (
                            <BranchName name={name} names={branchNames} onChange={setName} onDone={restore} />
                        )}
                    </Option>
                    <Option group="then" isPicked={then === "listen"} onPick={() => setThen("listen")} title="Juste écouter ou en reprendre un élément" text="Une copie à consulter. StemHub n’en enregistre aucune version." />
                </fieldset>}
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
        const told = await window.stemhub.projects.planRestore({ projectId, versionId, number }).catch(() => ({ problem: PROBLEM }));
        // An earlier answer may come last, with the folder from before.
        if (mine === asks.current) setAnswer(told);
    }, [projectId, versionId, number]);
    useEffect(() => void ask(), [ask]);
    const isProblem = answer !== null && "problem" in answer;
    return { plan: isProblem ? null : answer, problem: isProblem ? answer.problem : null, ask };
}
