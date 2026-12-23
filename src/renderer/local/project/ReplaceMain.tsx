// Replaces main with the branch shown: main gets its last version, as a new one.
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { HistoryLane } from "@/app/projects/history/components/ArrangementView";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { apiFetch, errorMessage } from "@/lib/api";
import { projectRole } from "@/lib/pullRequestPermissions";
import { useCollaborators, useCurrentUser, useProjectSummary } from "@/lib/queries";
import type { Branch } from "@/types/project";
import type { ProjectFile } from "../../../shared/projects";
import { filesAt, filesOn } from "./files";
import { mainLaneOf, savedSince, startOf, type MainVersion } from "./lanes";
import { useToldAct } from "./useToldAct";

interface Props {
    projectId: string;
    lanes: readonly HistoryLane[];
    /** The branch shown. */
    lane: HistoryLane;
    files: readonly ProjectFile[];
    /** Asks for the history again. */
    onRefresh: () => void;
    onDone: (mainId: string) => void;
}

/** Only for those StemHub lets do it: the others propose their branch in Web. */
export function ReplaceMain({ projectId, lanes, lane, files, onRefresh, onDone }: Props) {
    /** The page may show another branch meanwhile: the dialog stays with the one it was opened for. */
    const [asked, setAsked] = useState<Branch | null>(null);
    const { data: me } = useCurrentUser();
    const { data: collaborators } = useCollaborators(projectId);
    const owner = useProjectSummary(projectId, null).data?.summary.project.owner.id;
    const role = owner ? projectRole(owner, me?.id, collaborators) : null;
    const main = mainLaneOf(lanes);
    if (!main) return null;
    const isOffered = main !== lane && lane.versions?.[0] !== undefined && (role === "owner" || role === "Admin");
    return (
        <>
            {isOffered && (
                <Button variant="secondary" size="sm" className="max-w-60" onClick={() => setAsked(lane.branch)}>
                    <span className="truncate">Replace {main.branch.name}</span>
                </Button>
            )}
            {asked && (
                <ReplaceDialog
                    projectId={projectId}
                    lanes={lanes}
                    branch={asked}
                    main={main}
                    files={files}
                    onRefresh={onRefresh}
                    onClose={() => setAsked(null)}
                    onDone={() => {
                        setAsked(null);
                        onDone(main.branch.id);
                    }}
                />
            )}
        </>
    );
}

/** main's last ones: enough to tell those of the branch from the others. */
const VERSIONS_READ = 20;
const OFFLINE = "You are offline. Try again once you are back.";

interface DialogProps extends Omit<Props, "lane" | "onDone"> {
    branch: Branch;
    main: HistoryLane;
    onClose: () => void;
    onDone: () => void;
}

function ReplaceDialog({ projectId, lanes, branch, main: { branch: main }, files, onRefresh, onClose, onDone }: DialogProps) {
    // The history doesn't tell which of main's versions came from a branch. Asked anew each time: it is what the user agrees to replace.
    const { data: saved, error, fetchStatus, refetch } = useQuery({
        queryKey: ["branches", main.id, "to-replace"],
        queryFn: () => apiFetch<MainVersion[]>(`/branches/${main.id}/versions/?limit=${VERSIONS_READ}`),
        gcTime: 0,
        staleTime: 0,
    });
    const look = () => {
        void refetch();
        onRefresh();
    };
    // Something changed since: shown before the user tries again.
    const { isBusy, problem, run, close } = useToldAct({ onClose, onDone, onRefused: look });
    const cancel = useRef<HTMLButtonElement>(null);
    useEffect(() => cancel.current?.focus(), []);

    const lane = lanes.find((one) => one.branch.id === branch.id);
    const last = lane?.versions?.[0];
    const versionId = last?.entry.version.id;
    const isLoaded = saved !== undefined && lanes.every(({ versions, error: failed }) => versions || failed);
    const isSame = saved !== undefined && saved[0]?.merged_version_id === versionId;
    const moving = versionId ? filesAt(files, branch.id, versionId) : [];
    const unread = saved ? null : error ? errorMessage(error) : fetchStatus === "paused" ? OFFLINE : null;
    const canRun = isLoaded && versionId !== undefined && !(isSame && moving.length === 0);
    const replace = () => {
        if (canRun) void run({ type: "replace_main", projectId, branchId: branch.id, versionId, mainId: main.id, mainVersionId: saved[0]?.id ?? startOf(main) });
    };

    return (
        <Dialog
            open
            onClose={close}
            title={`Replace ${main.name}`}
            footer={
                <>
                    <Button ref={cancel} variant="ghost" disabled={isBusy} onClick={close}>Cancel</Button>
                    <Button loading={isBusy} disabled={!canRun} onClick={replace}>{isSame && moving.length > 0 ? `Go on with ${main.name}` : "Replace"}</Button>
                </>
            }
        >
            <div className="flex flex-col gap-4 text-sm break-words">
                {!last && <p>{branch.name} isn&apos;t there anymore.</p>}
                {last && isSame && <p>{main.name} is already the same as {last.label} of {branch.name}{moving.length === 0 && ": there is nothing to replace"}.</p>}
                {last && !isSame && <p>{main.name} gets a new version, the same as {last.label} of {branch.name}. Everything saved on {main.name} before stays in its history.</p>}
                {lane && isLoaded && !isSame && <SavedSince count={savedSince(saved, lanes, lane)} branchName={branch.name} mainName={main.name} />}
                {moving.map(({ file, name, folder }) => (
                    <p key={file} className="text-foreground-muted">{name} stays where it is, in {folder}, and its next saves go on {main.name}.</p>
                ))}
                {!isSame && filesOn(files, main.id).map(({ file, name, folder }) => (
                    <p key={file} className="text-foreground-muted">{name}, in {folder}, keeps {main.name} as it is now. Its next save will start a branch of its own.</p>
                ))}
                {unread !== null && (
                    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-signal-text">
                        <p className="min-w-0 flex-1">{unread}</p>
                        <Button variant="ghost" size="sm" onClick={look}>Try again</Button>
                    </div>
                )}
                {problem !== null && <p role="alert" className="text-signal-text">{problem}</p>}
            </div>
        </Dialog>
    );
}

/** What the new version won't have. `count`: null when it can't be told. */
function SavedSince({ count, branchName, mainName }: { count: number | null; branchName: string; mainName: string }) {
    if (count === 0) return null;
    return (
        <p role="alert" className="border-l-2 border-signal pl-3">
            {count === null
                ? `${branchName} doesn't come from the last versions of ${mainName}. What they changed may not be in the new version.`
                : `${count} ${count === 1 ? "version was" : "versions were"} saved on ${mainName} since ${branchName} started. What ${count === 1 ? "it" : "they"} changed won't be in the new version.`}
        </p>
    );
}
