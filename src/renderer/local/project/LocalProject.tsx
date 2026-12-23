// A project of the user, with this computer's files: its branches, its versions, and what each one changed.
import { useState } from "react";
import { useParams, useSearchParams } from "react-router";
import type { Zoom } from "@/app/projects/history/arrangement";
import { ArrangementView, type HistoryLane } from "@/app/projects/history/components/ArrangementView";
import { BranchVersions } from "@/app/projects/history/components/BranchVersions";
import { ChoiceChips } from "@/components/ui/ChoiceChips";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingSteps } from "@/components/ui/LoadingSteps";
import { StatusLed } from "@/components/ui/StatusLed";
import { errorMessage } from "@/lib/api";
import { useCurrentUser } from "@/lib/queries";
import { cn } from "@/lib/utils";
import type { LocalProjects, ProjectCard, ProjectFile, ProjectState } from "../../../shared/projects";
import { faceOf } from "../cardFace";
import { NotUpToDate } from "../NotUpToDate";
import { ActionButton, StateBody } from "../StateBody";
import { ask, useAct, type Act } from "../useAct";
import { useLocalProjects } from "../useLocalProjects";
import { BranchMenu } from "./BranchMenu";
import { FilesHere } from "./FilesHere";
import { labelOf, selectionOf, type Selection } from "./lanes";
import { Sidebar } from "./Sidebar";
import { useProjectHistory, type ProjectHistory } from "./useProjectHistory";
import { VersionDetail } from "./VersionDetail";

const ZOOMS = [
    { value: "days", label: "Days" },
    { value: "weeks", label: "Weeks" },
] as const;

/** Nothing to do about them that the page doesn't already offer. */
const QUIET = new Set<ProjectState["kind"]>(["up_to_date", "unchecked", "restored_copy", "empty"]);

export function LocalProject() {
    const { projectId = "" } = useParams();
    const projects = useLocalProjects();
    return (
        <div className="grid h-full grid-cols-[14.5rem_minmax(0,1fr)]">
            <Sidebar projects={projects} current={projectId} />
            {/* another project starts anew, at its top */}
            <div key={projectId} className="min-w-0 overflow-y-auto px-8 py-6">
                {projects ? <Project projectId={projectId} projects={projects} /> : <LoadingSteps label="Loading the project" />}
            </div>
        </div>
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
    const selection = selectionOf(history.lanes ?? [], { versionId: asked.get("version"), branchId: asked.get("branch") }, files.find(({ file }) => file === card?.file)?.branchId ?? null);
    const pick = (what: "version" | "branch", id: string) => setAsked({ [what]: id }, { replace: true });
    const problem = projects.problem ?? (history.lanes !== null && history.error ? errorMessage(history.error) : null);

    return (
        <main className="flex flex-col gap-5">
            <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
                <h1 className="min-w-0 font-display text-3xl leading-none font-extrabold tracking-[-0.02em] break-words uppercase lining-nums">{history.name ?? card?.name ?? elsewhere?.name ?? "Project"}</h1>
                {selection && (
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <BranchMenu branches={history.lanes!.map(({ branch }) => branch)} shown={selection.lane.branch} onPick={(id) => pick("branch", id)} />
                        <OpenButton projectId={projectId} selection={selection} files={files} isWaiting={isWaiting(selection, waiting)} isRestoring={restoring !== null} act={act} />
                    </div>
                )}
            </header>
            {problem !== null && <NotUpToDate problem={problem} />}
            <Notice state={restoring ?? card?.state ?? null} projectId={projectId} card={card} isChecked={projects.isChecked} act={act} />
            <History history={history} projectId={projectId} selection={selection} onPick={(id) => pick("version", id)} />
            <div className="grid items-start gap-5 min-[1100px]:grid-cols-[minmax(0,1fr)_21.25rem]">
                <div className="min-w-0">{selection && <Selected history={history} selection={selection} files={files} onWriting={(id) => pick("version", id)} />}</div>
                <div className="flex min-w-0 flex-col gap-5">
                    {selection?.lane.versions && selection.version && (
                        <BranchVersions branchName={selection.lane.branch.name} versions={selection.lane.versions} selectedId={selection.version.entry.version.id} onSelect={(id) => pick("version", id)} />
                    )}
                    <FilesHere projectId={projectId} files={files} versionOf={(id) => labelOf(history.lanes ?? [], id)} act={act} />
                </div>
            </div>
        </main>
    );
}

const isWaiting = ({ version }: Selection, waiting: LocalProjects["waiting"]) => waiting.some(({ versionId }) => versionId === version?.entry.version.id);
const fileHolding = (files: readonly ProjectFile[], versionId: string) => files.find((file) => file.isThere && file.versionId === versionId && !file.isOther);

interface OpenProps {
    projectId: string;
    selection: Selection;
    files: readonly ProjectFile[];
    isWaiting: boolean;
    isRestoring: boolean;
    act: Act;
}

/** Opens the version shown, never by changing the user's file into it. */
function OpenButton({ projectId, selection: { version }, files, isWaiting, isRestoring, act }: OpenProps) {
    if (!version) return null;
    const { id: versionId, source_daw: savedIn } = version.entry.version;
    const here = fileHolding(files, versionId);
    // Only its file has it, and that one isn't there any more: nothing to bring yet.
    if (!here && (isWaiting || isRestoring)) return null;
    const dawName = here?.dawName ?? savedIn;
    const label = [here ? "Open" : `Open ${version.label}`, ...(dawName ? [`in ${dawName}`] : [])].join(" ");
    return <ActionButton key={versionId} button={{ label, action: { type: "open_version", projectId, versionId }, variant: "secondary" }} act={act} />;
}

/** What is going on with the project, or needs the user. */
function Notice({ state, projectId, card, isChecked, act }: { state: ProjectState | null; projectId: string; card: ProjectCard | null; isChecked: boolean; act: Act }) {
    const missingSamples = card?.missingSamples ?? [];
    if (!state || (QUIET.has(state.kind) && missingSamples.length === 0)) return null;
    const shown = card ?? { id: projectId, projectId, name: "", file: "", dawName: null, version: null, missingSamples };
    const face = faceOf({ ...shown, state }, isChecked);
    // Opening is up there already, and stopping with the files.
    const buttons = face.buttons.filter(({ action }) => action.type !== "open" && action.type !== "stop");
    return (
        <section aria-label="State" className={cn("flex flex-col items-start gap-3 border px-5 py-4", face.tone === "new" ? "border-slate" : "border-line")}>
            <StatusLed status={face.led} label={face.label} className={face.tone === "alert" ? "text-signal-text!" : undefined} />
            <StateBody face={{ ...face, buttons }} missingSamples={missingSamples} act={act} />
        </section>
    );
}

const countOf = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function History({ history: { lanes, error, retry }, projectId, selection, onPick }: { history: ProjectHistory; projectId: string; selection: Selection | null; onPick: (versionId: string) => void }) {
    const [zoom, setZoom] = useState<Zoom>("days");
    if (lanes === null) return error ? <ErrorState title="Couldn't load the history" error={error} onRetry={retry} /> : <LoadingSteps label="Loading the history" />;
    const versions = lanes.flatMap((lane) => lane.versions ?? []);
    const isLoading = lanes.some((lane) => !lane.versions);
    if (!isLoading && versions.length === 0) {
        return (
            <section className="flex flex-col items-start gap-2 border border-line p-6">
                <p className="text-lg font-bold">No version yet</p>
                <p className="text-sm text-foreground-muted">Save the project in its DAW: each save shows up here.</p>
            </section>
        );
    }
    return (
        <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <StatusLed status="active" label={[countOf(lanes.length, "branch", "branches"), ...(isLoading ? [] : [countOf(versions.length, "version", "versions")]), "one per save"].join(" · ")} />
                <ChoiceChips legend="Zoom" hideLegend variant="joined" options={ZOOMS} value={zoom} onChange={setZoom} />
            </div>
            <ArrangementView projectId={projectId} lanes={lanes as HistoryLane[]} zoom={zoom} selectedId={selection?.version?.entry.version.id ?? null} onSelect={onPick} />
        </div>
    );
}

function Selected({ history: { lanes }, selection: { lane, version }, files, onWriting }: { history: ProjectHistory; selection: Selection; files: readonly ProjectFile[]; onWriting: (versionId: string) => void }) {
    const { data: me } = useCurrentUser();
    const { branch, versions } = lane;
    if (!version) {
        // While it loads, or nothing at all is saved, the arrangement says so.
        if (!versions || lanes!.every((other) => !other.versions?.length)) return null;
        return <p className="border border-line px-6 py-5 text-sm text-foreground-muted">No version on {branch.name} yet.</p>;
    }
    const { version: saved, compared_to_version_id: comparedTo } = version.entry;
    return (
        <VersionDetail
            key={saved.id}
            version={version}
            branchName={branch.name}
            comparedTo={labelOf(lanes!, comparedTo, branch.id)}
            isMine={me !== undefined && saved.author?.id === me.id}
            isHere={fileHolding(files, saved.id) !== undefined}
            onWriting={() => onWriting(saved.id)}
            onMessage={(message) => ask({ type: "set_message", versionId: saved.id, message })}
        />
    );
}
