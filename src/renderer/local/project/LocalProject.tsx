// A project of the user, with this computer's files: its branches, its versions, and what each one changed.
import { useEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import type { Zoom } from "@/app/projects/history/arrangement";
import { ArrangementView, type HistoryLane, type HistoryVersion } from "@/app/projects/history/components/ArrangementView";
import { useToast } from "@/components/ToastProvider";
import { Button } from "@/components/ui/Button";
import { ChoiceChips } from "@/components/ui/ChoiceChips";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingSteps } from "@/components/ui/LoadingSteps";
import { StatusLed } from "@/components/ui/StatusLed";
import { errorMessage } from "@/lib/api";
import { MAIN_BRANCH, variationCountLabel } from "@/lib/branchName";
import { plural } from "@/lib/format";
import { useCurrentUser } from "@/lib/queries";
import { cn } from "@/lib/utils";
import type { LocalProjects, ProjectCard, ProjectFile, ProjectState } from "../../../shared/projects";
import { HOMES, projectPath } from "../../modes";
import { faceOf } from "../cardFace";
import { NotUpToDate } from "../NotUpToDate";
import { ActionButton, StateBody } from "../StateBody";
import { ask, useAct, type Act } from "../useAct";
import { useLocalProjects } from "../useLocalProjects";
import { WithSidebar } from "../WithSidebar";
import { BranchMenu } from "./BranchMenu";
import { DeleteBranchDialog } from "./DeleteBranchDialog";
import { FilesHere } from "./FilesHere";
import { fileHolding, fileOn, fileToMove, isWorkedOn } from "./files";
import { inText } from "../../../shared/branches";
import { isStartGone, labelOf, lastOn, mainLaneOf, selectionOf, type Selection } from "./lanes";
import { NewBranchDialog } from "./NewBranchDialog";
import { ReplaceMain } from "./ReplaceMain";
import { RestoreDialog, type RestoreFor } from "./RestoreDialog";
import { useProjectHistory, type ProjectHistory } from "./useProjectHistory";
import { useProjectRole } from "./useProjectRole";
import { VersionDetail } from "./VersionDetail";
import { VersionList } from "./VersionList";
import { WaitingVersions } from "./WaitingVersions";

const ZOOMS = [
    { value: "days", label: "Jours" },
    { value: "weeks", label: "Semaines" },
] as const;

/** Nothing to do about them that the page doesn't already offer. */
const QUIET = new Set<ProjectState["kind"]>(["up_to_date", "unchecked", "restored_copy", "empty"]);

export function LocalProject() {
    const { projectId = "" } = useParams();
    const projects = useLocalProjects();
    return (
        <WithSidebar projects={projects} current={projectId}>
            {projects ? <Project projectId={projectId} projects={projects} /> : <LoadingSteps label="Chargement du projet" />}
        </WithSidebar>
    );
}

function Project({ projectId, projects }: { projectId: string; projects: LocalProjects }) {
    const files = projects.files.filter((file) => file.projectId === projectId);
    const waiting = projects.waiting.filter((version) => version.projectId === projectId);
    const card = projects.cards.find(({ id }) => id === projectId) ?? null;
    const elsewhere = projects.elsewhere.find((project) => project.projectId === projectId) ?? null;
    const restoring = card?.state.kind === "restoring" ? card.state : elsewhere?.restoring ? { kind: "restoring" as const, ...elsewhere.restoring } : null;
    const history = useProjectHistory(projectId, files, waiting, projects.messages);
    const act = useAct();
    const [asked, setAsked] = useSearchParams();
    /** The file the user last made a branch for: the page goes with it. */
    const [moved, setMoved] = useState<string | null>(null);
    const usual = files.find(({ file }) => file === moved) ?? files.find(({ file }) => file === card?.file);
    const selection = selectionOf(history.lanes ?? [], { versionId: asked.get("version"), branchId: asked.get("branch") }, usual?.branchId ?? null);
    const pick = (what: "version" | "branch", id: string) => setAsked({ [what]: id }, { replace: true });
    const shownVersion = selection?.version ?? null;
    const lanes = history.lanes ?? [];
    const last = selection && lastOn(lanes, selection.lane);
    /** Whether it can be brought back now, or a branch made from it. */
    const isReady = (version: HistoryVersion | null): version is HistoryVersion => version !== null && whyNot(version) === null;
    const whyNot = (version: HistoryVersion): string | null => {
        if (restoring !== null) return "Une fois le projet restauré.";
        return waiting.some(({ versionId }) => versionId === version.entry.version.id) ? `Une fois ${version.label} sur StemHub.` : null;
    };
    const askRestore = (wanted: RestoreFor, what: "version" | "branch", id: string) => setAsked({ [what]: id, restore: wanted }, { replace: true });
    const restored = restoreAsked(asked, selection, last);
    const base = shownVersion ?? last;
    const [branching, setBranching] = useState<{ file: ProjectFile; version: HistoryVersion } | null>(null);
    const startBranch = (version: HistoryVersion, branchId: string) => {
        const { id } = version.entry.version;
        const file = fileToMove(files, id, branchId);
        if (file) setBranching({ file, version });
        else askRestore("new_branch", "version", id);
    };
    const { data: me } = useCurrentUser();
    const isMine = ({ entry }: HistoryVersion) => me !== undefined && entry.version.author?.id === me.id;
    const isOwner = useProjectRole(projectId) === "owner";
    const [deletedId, setDeletedId] = useState<string | null>(null);
    const deleted = lanes.find(({ branch }) => branch.id === deletedId);
    // As from the menu. Left in the address, it would open by itself at the end.
    const isRefused = asked.has("restore") && restoring !== null;
    const { error: tell } = useToast();
    useEffect(() => {
        if (!isRefused) return;
        tell("Ce projet est déjà en cours de restauration. Attends la fin, ou annule-la.");
        setAsked((now) => without(now, "restore"), { replace: true });
    }, [isRefused, tell, setAsked]);
    useFollowedFile(projectId, card?.file ?? null, projects.files, elsewhere !== null);
    const name = history.name ?? card?.name ?? elsewhere?.name ?? "Projet";
    const problem = projects.problem ?? (history.lanes !== null && history.error ? errorMessage(history.error) : null);

    return (
        <main className="app-page flex flex-col gap-5">
            <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                <h1 className="project-title min-w-0">{name}</h1>
                {selection && (
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <BranchMenu
                            branches={lanes.map(({ branch }) => branch)}
                            shown={selection.lane.branch}
                            here={new Set(lanes.flatMap(({ branch }) => (fileOn(files, branch.id) ? [branch.id] : [])))}
                            onPick={(id) => pick("branch", id)}
                            onNew={isReady(base) ? () => startBranch(base, selection.lane.branch.id) : null}
                            whyNotNew={base && whyNot(base)}
                            onDelete={isOwner ? setDeletedId : null}
                        />
                        <OpenButton selection={selection} files={files} act={act} />
                        {isReady(last) && isWorkedOn(files) && !fileOn(files, selection.lane.branch.id) && (
                            <Button variant="secondary" className="max-w-60" onClick={() => askRestore("switch", "branch", selection.lane.branch.id)}>
                                <span className="truncate">Passer sur {inText(selection.lane.branch.name)}</span>
                            </Button>
                        )}
                        <ReplaceMain
                            projectId={projectId}
                            lanes={lanes}
                            lane={selection.lane}
                            files={files}
                            onRefresh={history.refresh}
                            onDone={(mainId) => {
                                pick("branch", mainId);
                                history.refresh();
                            }}
                        />
                    </div>
                )}
            </header>
            {problem !== null && <NotUpToDate problem={problem} />}
            <Notice state={restoring ?? card?.state ?? null} projectId={projectId} card={card} isChecked={projects.isChecked} act={act} onBranch={(id) => (lanes.some(({ branch }) => branch.id === id) ? () => pick("branch", id) : null)} />
            <History history={history} projectId={projectId} selection={selection} onPick={(id) => pick("version", id)} />
            <WaitingVersions versions={waiting} isShown={history.lanes === null} />
            <div className="grid items-start gap-5 min-[1100px]:grid-cols-[minmax(0,1fr)_minmax(340px,36%)]">
                <div className="min-w-0">
                    {selection?.lane.versions && shownVersion && (
                        <VersionList
                            branchName={selection.lane.branch.name}
                            versions={selection.lane.versions}
                            selectedId={shownVersion.entry.version.id}
                            isMine={isMine}
                            onSelect={(id) => pick("version", id)}
                            onMessage={(versionId, message) => ask({ type: "set_message", versionId, message })}
                        />
                    )}
                    {selection && !shownVersion && <NoVersion lanes={lanes} lane={selection.lane} files={files} />}
                </div>
                <div className="flex min-w-0 flex-col gap-5">
                    {selection && shownVersion && (
                        <VersionDetail
                            version={shownVersion}
                            branchName={selection.lane.branch.name}
                            comparedTo={labelOf(lanes, shownVersion.entry.compared_to_version_id, selection.lane.branch.id)}
                            isMine={isMine(shownVersion)}
                            onRestore={isReady(shownVersion) && !fileToOpen(selection, files) ? () => askRestore("version", "version", shownVersion.entry.version.id) : null}
                        />
                    )}
                    <FilesHere projectId={projectId} files={files} versionOf={(id) => labelOf(lanes, id)} nextOn={(file) => nextOn(lanes, file)} act={act} />
                </div>
            </div>
            {selection && restored && isReady(restored.version) && (
                <RestoreDialog
                    key={`${restored.wanted} ${restored.version.entry.version.id}`}
                    projectId={projectId}
                    projectName={name}
                    version={restored.version}
                    wanted={restored.wanted}
                    branch={selection.lane.branch}
                    isLatest={restored.version === last}
                    branchNames={lanes.map(({ branch }) => branch.name)}
                    act={act}
                    onClose={() => setAsked((now) => without(now, "restore"), { replace: true })}
                />
            )}
            {deleted && (
                <DeleteBranchDialog
                    projectId={projectId}
                    lane={deleted}
                    files={files}
                    onClose={() => setDeletedId(null)}
                    onDone={() => {
                        setDeletedId(null);
                        const main = mainLaneOf(lanes);
                        if (main && selection?.lane === deleted) pick("branch", main.branch.id);
                        history.refresh();
                    }}
                />
            )}
            {branching && (
                <NewBranchDialog
                    file={branching.file}
                    versionId={branching.version.entry.version.id}
                    versionLabel={labelOf(lanes, branching.version.entry.version.id) ?? branching.version.label}
                    branchName={lanes.find(({ branch }) => branch.id === branching.file.branchId)?.branch.name ?? MAIN_BRANCH}
                    branchNames={lanes.map(({ branch }) => branch.name)}
                    onClose={() => setBranching(null)}
                    onMade={() => {
                        setBranching(null);
                        setMoved(branching.file.file);
                        // Back to the file's branch: the new one.
                        setAsked({}, { replace: true });
                    }}
                />
            )}
        </main>
    );
}

/** The project is made anew: the page goes with its file. Taken off the list, there is nothing left to show, unless StemHub has it. */
function useFollowedFile(projectId: string, current: string | null, files: readonly ProjectFile[], isElsewhere: boolean): void {
    const navigate = useNavigate();
    /** The one it had here, as last seen. */
    const last = useRef<string | null>(null);
    useEffect(() => {
        if (files.some((file) => file.projectId === projectId)) {
            last.current = current;
            return;
        }
        if (last.current === null) return;
        const next = files.find(({ file }) => file === last.current);
        if (next) void navigate(projectPath(next.projectId), { replace: true });
        else if (!isElsewhere) void navigate(HOMES.local, { replace: true });
    }, [projectId, current, files, isElsewhere, navigate]);
}

const without = (asked: URLSearchParams, name: string) => new URLSearchParams([...asked].filter(([key]) => key !== name));

/** The restore the address asks for, so that the menu leads to it too: only once what it names is shown. */
function restoreAsked(asked: URLSearchParams, selection: Selection | null, last: HistoryVersion | null): { wanted: RestoreFor; version: HistoryVersion | null } | null {
    const wanted = asked.get("restore");
    if (wanted === "switch") return selection?.lane.branch.id === asked.get("branch") ? { wanted, version: last } : null;
    if (wanted !== "version" && wanted !== "new_branch") return null;
    const version = selection?.version ?? null;
    return version?.entry.version.id === asked.get("version") ? { wanted, version } : null;
}

/** The branch a file's next saves go on, when the version it holds is on another. */
function nextOn(lanes: readonly HistoryLane[], { branchId, versionId, isListenOnly, isStopped }: ProjectFile): string | null {
    const lane = lanes.find(({ branch }) => branch.id === branchId);
    if (!lane?.versions || versionId === null || isListenOnly || isStopped) return null;
    return lane.versions.some(({ entry }) => entry.version.id === versionId) ? null : inText(lane.branch.name);
}

interface OpenProps {
    selection: Selection;
    files: readonly ProjectFile[];
    act: Act;
}

/** The file that goes on with the version shown on its branch, or that will make the first of its branch. */
function fileToOpen({ lane, version }: Selection, files: readonly ProjectFile[]): ProjectFile | null {
    const here = version ? fileHolding(files, version.entry.version.id, lane.branch.id) : lane.versions && fileOn(files, lane.branch.id);
    return here?.dawName ? here : null;
}

/** Without a file to open, a version has to be restored. */
function OpenButton({ selection, files, act }: OpenProps) {
    const here = fileToOpen(selection, files);
    if (!here) return null;
    return <ActionButton key={here.file} button={{ label: `Ouvrir dans ${here.dawName}`, icon: <ExternalLink size={16} aria-hidden="true" />, action: { type: "open", file: here.file }, variant: "primary", size: "md" }} act={act} />;
}

interface NoticeProps {
    state: ProjectState | null;
    projectId: string;
    card: ProjectCard | null;
    isChecked: boolean;
    act: Act;
    /** What shows a branch, or null when it isn't there. */
    onBranch: (branchId: string) => (() => void) | null;
}

/** What is going on with the project, or needs the user. */
function Notice({ state, projectId, card, isChecked, act, onBranch }: NoticeProps) {
    const missingSamples = card?.missingSamples ?? [];
    if (!state || (QUIET.has(state.kind) && missingSamples.length === 0)) return null;
    const shown = card ?? { id: projectId, projectId, name: "", file: "", dawName: null, version: null, missingSamples };
    const face = faceOf({ ...shown, state }, isChecked);
    // Opening is up there already, and stopping with the files.
    const buttons = face.buttons.filter(({ action }) => action.type !== "open" && action.type !== "stop");
    const showOther = state.kind === "own_branch" ? onBranch(state.fromId) : null;
    return (
        <section aria-label="État" className={cn("flex flex-col items-start gap-3 border px-5 py-4", face.tone === "new" ? "border-slate" : "border-line")}>
            <StatusLed status={face.led} label={face.label} className={face.tone === "alert" ? "text-signal-text!" : undefined} />
            <StateBody face={{ ...face, buttons }} missingSamples={missingSamples} act={act} />
            {showOther && state.kind === "own_branch" && <Button variant="secondary" size="sm" className="max-w-full" onClick={showOther}><span className="truncate">Voir {inText(state.from)}</span></Button>}
        </section>
    );
}

function History({ history: { lanes, error, retry }, projectId, selection, onPick }: { history: ProjectHistory; projectId: string; selection: Selection | null; onPick: (versionId: string) => void }) {
    const [zoom, setZoom] = useState<Zoom>("days");
    if (lanes === null) return error ? <ErrorState title="Impossible de charger l’historique" error={error} onRetry={retry} /> : <LoadingSteps label="Chargement de l’historique" />;
    const versions = lanes.flatMap((lane) => lane.versions ?? []);
    const isLoading = lanes.some((lane) => !lane.versions);
    if (!isLoading && versions.length === 0) {
        return (
            <section className="flex flex-col items-start gap-2 border border-line p-6">
                <h2 className="text-lg">Pas encore de version</h2>
                <p className="text-sm text-foreground-muted">Sauvegarde le projet dans ton logiciel : chaque sauvegarde apparaît ici.</p>
            </section>
        );
    }
    return (
        <div className="flex flex-col gap-3">
            <div className="lanes">
                <ArrangementView projectId={projectId} lanes={lanes as HistoryLane[]} zoom={zoom} selectedId={selection?.version?.entry.version.id ?? null} onSelect={onPick} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[13px] text-foreground-muted tabular-nums">
                    {[variationCountLabel(lanes.map(({ branch }) => branch.name)), ...(isLoading ? [] : [plural(versions.length, "version")]), "une par sauvegarde"].join(" · ")}
                </p>
                <ChoiceChips legend="Zoom" hideLegend variant="joined" options={ZOOMS} value={zoom} onChange={setZoom} />
            </div>
        </div>
    );
}

/** While it loads, or when nothing at all is saved, the arrangement says so. */
function NoVersion({ lanes, lane, files }: { lanes: readonly HistoryLane[]; lane: HistoryLane; files: readonly ProjectFile[] }) {
    if (!lane.versions || lanes.every(({ versions }) => !versions?.length)) return null;
    const isOn = fileOn(files, lane.branch.id) !== undefined;
    return (
        <p className="card px-6 py-5 text-sm text-foreground-muted">
            Pas encore de version sur {inText(lane.branch.name)}.{isOn && " Ta prochaine sauvegarde crée la première."}
            {!isOn && isStartGone(lanes, lane) && " La version dont elle part a été supprimée avec sa variante."}
        </p>
    );
}
