// The name of a branch the user makes.
import { useId } from "react";
import { Input } from "@/components/ui/Input";
import { branchNameFrom, isSameBranchName, MAX_BRANCH_NAME_LENGTH } from "../../../shared/projects";

/** Room for what is added to a name that is taken. */
const SUFFIX_LENGTH = 10;

const isTaken = (name: string, names: readonly string[]) => names.some((other) => isSameBranchName(other, name));

export const isNameFree = (name: string, names: readonly string[]): boolean => branchNameFrom(name) !== "" && !isTaken(name, names);

/** "main-alt", then "main-alt-2". */
export function nameFrom(branchName: string, names: readonly string[]): string {
    const wanted = `${branchName.slice(0, MAX_BRANCH_NAME_LENGTH - SUFFIX_LENGTH)}-alt`;
    let name = wanted;
    for (let copy = 2; isTaken(name, names); copy += 1) name = `${wanted}-${copy}`;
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
    const isRefused = isTaken(name, names);
    return (
        <div className="flex flex-col gap-1.5">
            <Input
                aria-label="Name of the new branch"
                aria-describedby={isRefused ? errorId : undefined}
                value={name}
                maxLength={MAX_BRANCH_NAME_LENGTH}
                invalid={isRefused}
                onChange={(event) => onChange(event.target.value)}
                onKeyDown={(event) => event.key === "Enter" && onDone()}
            />
            {isRefused && <p id={errorId} role="alert" className="text-sm text-signal-text">This project already has a branch with this name.</p>}
        </div>
    );
}
