import { Checkbox } from "@/components/ui/Checkbox";
import { LoadingSteps } from "@/components/ui/LoadingSteps";
import { cn } from "@/lib/utils";
import { MAX_FOUND, type FoundFile } from "../../shared/projects";
import { isPickable } from "./pickedFiles";

interface Props {
    found: readonly FoundFile[] | null;
    picked: ReadonlySet<string>;
    onTick: (files: readonly string[], isTicked: boolean) => void;
}

const WHAT: Record<FoundFile["kind"], (projectName: string | null) => string> = {
    known: () => "Already on StemHub",
    alike: (projectName) => `Looks like your project "${projectName}"`,
    new: () => "New project",
};

const titleOf = (count: number) => (count >= MAX_FOUND ? `The last ${MAX_FOUND} project files saved` : count === 1 ? "1 project file found" : `${count} project files found`);

/** The project files already in the folders, to send now or not. */
export function FoundFiles({ found, picked, onTick }: Props) {
    if (found === null) return <LoadingSteps label="Looking for your project files" />;
    if (found.length === 0) return <p className="text-sm text-foreground-muted">No project file in these folders yet. The next one you save there gets its first version.</p>;
    const pickable = found.filter(isPickable).map(({ file }) => file);
    const isEach = picked.size === pickable.length;
    return (
        <section aria-labelledby="files-found" className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-4">
                <h2 id="files-found" className="caps-label text-foreground-muted">{titleOf(found.length)}</h2>
                {pickable.length > 1 && (
                    <button type="button" onClick={() => onTick(pickable, !isEach)} className="relative caps-label text-foreground-muted underline underline-offset-4 focus-corners hover:text-foreground">
                        {isEach ? "Untick all" : "Tick all"}
                    </button>
                )}
            </div>
            <ul className="max-h-72 overflow-y-auto">
                {found.map(({ file, name, kind, projectName }) => (
                    <li key={file} title={file} className="flex items-center gap-3.5 px-3 py-2.5 odd:bg-background-secondary">
                        <span aria-hidden="true" className={cn("size-2 shrink-0", kind === "new" ? "bg-slate" : "lime-marker")} />
                        <span className="min-w-0 flex-1 truncate text-sm font-bold">{name}</span>
                        <span className="max-w-60 shrink truncate text-xs text-foreground-muted">{WHAT[kind](projectName)}</span>
                        {kind !== "known" && <Checkbox checked={picked.has(file)} onChange={(event) => onTick([file], event.target.checked)} aria-label={`Upload ${name} to StemHub`} label="Upload" className="shrink-0 text-xs text-foreground!" />}
                    </li>
                ))}
            </ul>
            {pickable.length > 0 && <p className="text-xs text-foreground-muted">Those you don&apos;t tick stay on this computer until the next time you save them.</p>}
        </section>
    );
}
