// Starts a branch from the version a file here holds. The file goes on there, where it is.
import { useEffect, useRef, useState } from "react";
import { GitBranch } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { branchNameFrom, type ProjectFile } from "../../../shared/projects";
import { ask } from "../useAct";
import { BranchName, isNameFree, nameFrom } from "./BranchName";

interface Props {
    file: ProjectFile;
    versionId: string;
    /** "V11 · main". */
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
    const [isMaking, setIsMaking] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const body = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const field = body.current?.querySelector("input");
        field?.focus();
        field?.select();
    }, []);

    const make = async () => {
        if (isMaking || !isNameFree(name, branchNames)) return;
        setIsMaking(true);
        setProblem(null);
        const refused = await ask({ type: "new_branch", file: file.file, versionId, name: branchNameFrom(name) });
        setIsMaking(false);
        if (refused === null) onMade();
        else setProblem(refused);
    };

    // Its end has to be told.
    const close = () => {
        if (!isMaking) onClose();
    };

    return (
        <Dialog
            open
            onClose={close}
            title="New branch"
            footer={
                <>
                    <Button variant="ghost" disabled={isMaking} onClick={close}>Cancel</Button>
                    <Button icon={<GitBranch size={16} aria-hidden="true" />} loading={isMaking} disabled={!isNameFree(name, branchNames)} onClick={() => void make()}>Create</Button>
                </>
            }
        >
            <div ref={body} className="flex flex-col gap-4">
                <p className="text-sm break-words text-foreground-muted">Starts from {versionLabel}.</p>
                {/* once made, its name is taken: by itself */}
                <BranchName name={name} names={isMaking ? [] : branchNames} onChange={setName} onDone={() => void make()} />
                <p className="text-sm break-words text-foreground-muted">
                    {file.name} stays where it is, in {file.folder}, and its next saves go on this branch. {branchName} stays as it is now.
                </p>
                {problem !== null && <p role="alert" className="text-sm break-words text-signal-text">{problem}</p>}
            </div>
        </Dialog>
    );
}
