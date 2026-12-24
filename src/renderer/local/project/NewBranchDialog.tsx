// Starts a branch from the version a file here holds. The file goes on there, where it is.
import { useEffect, useRef, useState } from "react";
import { GitBranch } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { branchNameFrom, type ProjectFile } from "../../../shared/projects";
import { BranchName, isNameFree, nameFrom } from "./BranchName";
import { inText } from "../../../shared/branches";
import { useToldAct } from "./useToldAct";

interface Props {
    file: ProjectFile;
    versionId: string;
    /** "V11 · Mix original". */
    versionLabel: string;
    /** The one the file is on. */
    branchName: string;
    /** All the project's. */
    branchNames: readonly string[];
    onClose: () => void;
    onMade: () => void;
}

export function NewBranchDialog({ file, versionId, versionLabel, branchName, branchNames, onClose, onMade }: Props) {
    const [name, setName] = useState(() => nameFrom(branchName, branchNames));
    const { isBusy: isMaking, problem, run, close } = useToldAct({ onClose, onDone: onMade });
    const body = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const field = body.current?.querySelector("input");
        field?.focus();
        field?.select();
    }, []);

    const make = () => {
        if (isNameFree(name, branchNames)) void run({ type: "new_branch", file: file.file, versionId, name: branchNameFrom(name) });
    };

    return (
        <Dialog
            open
            onClose={close}
            title="Nouvelle variante"
            footer={
                <>
                    <Button variant="ghost" disabled={isMaking} onClick={close}>Annuler</Button>
                    <Button icon={<GitBranch size={16} aria-hidden="true" />} loading={isMaking} disabled={!isNameFree(name, branchNames)} onClick={make}>Créer</Button>
                </>
            }
        >
            <div ref={body} className="flex flex-col gap-4">
                <p className="text-sm break-words text-foreground-muted">Part de {versionLabel}.</p>
                {/* once made, its name is taken: by itself */}
                <BranchName name={name} names={isMaking ? [] : branchNames} onChange={setName} onDone={make} />
                <p className="text-sm break-words text-foreground-muted">
                    {file.name} reste où il est, dans {file.folder}, et ses prochaines sauvegardes vont sur cette variante. {inText(branchName, "Le")} reste tel quel.
                </p>
                {problem !== null && <p role="alert" className="text-sm break-words text-signal-text">{problem}</p>}
            </div>
        </Dialog>
    );
}
