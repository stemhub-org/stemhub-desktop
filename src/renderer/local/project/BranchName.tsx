// The name of a branch the user makes.
import { useId } from "react";
import { Input } from "@/components/ui/Input";
import { MAIN_BRANCH } from "@/lib/branchName";
import { isBranchNameTaken } from "../../../shared/branches";
import { branchNameFrom, MAX_BRANCH_NAME_LENGTH } from "../../../shared/projects";

/** Room for what is added to a name that is taken. */
const SUFFIX_LENGTH = 10;

export const isNameFree = (name: string, names: readonly string[]): boolean => branchNameFrom(name) !== "" && !isBranchNameTaken(name, names);

/** "drop-alt", then "drop-alt-2". From the main branch, whose name says nothing: "variante". */
export function nameFrom(branchName: string, names: readonly string[]): string {
    const wanted = branchName === MAIN_BRANCH ? "variante" : `${branchName.slice(0, MAX_BRANCH_NAME_LENGTH - SUFFIX_LENGTH)}-alt`;
    let name = wanted;
    for (let copy = 2; isBranchNameTaken(name, names); copy += 1) name = `${wanted}-${copy}`;
    return name;
}

interface Props {
    name: string;
    /** Those the project has. */
    names: readonly string[];
    onChange: (name: string) => void;
    /** Enter. */
    onDone: () => void;
}

export function BranchName({ name, names, onChange, onDone }: Props) {
    const errorId = useId();
    const isRefused = isBranchNameTaken(name, names);
    return (
        <div className="flex flex-col gap-1.5">
            <Input
                aria-label="Nom de la nouvelle variante"
                aria-describedby={isRefused ? errorId : undefined}
                value={name}
                maxLength={MAX_BRANCH_NAME_LENGTH}
                invalid={isRefused}
                onChange={(event) => onChange(event.target.value)}
                onKeyDown={(event) => event.key === "Enter" && onDone()}
            />
            {isRefused && <p id={errorId} role="alert" className="text-sm text-signal-text">Ce projet a déjà une variante avec ce nom.</p>}
        </div>
    );
}
