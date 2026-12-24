// Deletes a branch, such as one main was replaced with.
import { useEffect, useRef } from "react";
import type { HistoryLane } from "@/app/projects/history/components/ArrangementView";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { plural } from "@/lib/format";
import type { ProjectFile } from "../../../shared/projects";
import { filesOn } from "./files";
import { useToldAct } from "./useToldAct";

interface Props {
    projectId: string;
    lane: HistoryLane;
    files: readonly ProjectFile[];
    onClose: () => void;
    onDone: () => void;
}

export function DeleteBranchDialog({ projectId, lane: { branch, versions }, files, onClose, onDone }: Props) {
    const { isBusy, problem, run, close } = useToldAct({ onClose, onDone });
    const cancel = useRef<HTMLButtonElement>(null);
    useEffect(() => cancel.current?.focus(), []);
    const what = versions?.length ? `${branch.name} et ${versions.length === 1 ? "sa version" : `ses ${plural(versions.length, "version")}`} disparaissent` : `${branch.name} disparaît`;
    return (
        <Dialog
            open
            onClose={close}
            title="Supprimer cette variante ?"
            footer={
                <>
                    <Button ref={cancel} variant="ghost" disabled={isBusy} onClick={close}>Annuler</Button>
                    <Button variant="danger" loading={isBusy} onClick={() => void run({ type: "delete_branch", projectId, branchId: branch.id })}>Supprimer</Button>
                </>
            }
        >
            <div className="flex flex-col gap-4 text-sm break-words">
                <p>{what} de StemHub, pour tes collaborateurs aussi. Tu ne pourras pas revenir en arrière. Le mix original ne change pas.</p>
                {filesOn(files, branch.id).map(({ file, name, folder }) => (
                    <p key={file} className="text-foreground-muted">{name} reste où il est, dans {folder}. Sa prochaine sauvegarde commencera une nouvelle variante.</p>
                ))}
                {problem !== null && <p role="alert" className="text-signal-text">{problem}</p>}
            </div>
        </Dialog>
    );
}
