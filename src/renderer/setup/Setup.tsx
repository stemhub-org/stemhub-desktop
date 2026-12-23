// The first launch, once signed in: the folders and projects StemHub starts with, then what it shows after each save.
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { DevicePanel } from "@/components/ui/DevicePanel";
import { LoadingSteps } from "@/components/ui/LoadingSteps";
import { useLogout } from "@/lib/useLogout";
import type { FoundFile, LocalProjects } from "../../shared/projects";
import type { AppSettings } from "../../shared/settings";
import { AfterSaveChoices } from "../local/AfterSaveChoices";
import { ask, useAct } from "../local/useAct";
import { useLocalProjects } from "../local/useLocalProjects";
import { SETUP_PATHS } from "../modes";
import { useSettings } from "../useSettings";
import { BoxPreview } from "./BoxPreview";
import { FolderChoices } from "./FolderChoices";
import { FoundFiles } from "./FoundFiles";
import { pickedOf, type Ticks } from "./pickedFiles";
import { SetupPage } from "./SetupPage";
import { useFoundFiles } from "./useFoundFiles";

/** One component for both steps: what was ticked stays when going back. */
export function Setup() {
    const { step } = useParams();
    const projects = useLocalProjects();
    const settings = useSettings();
    const found = useFoundFiles(projects);
    const [ticks, setTicks] = useState<Ticks>({});
    const picked = pickedOf(found ?? [], ticks);
    const dawName = dawNameOf(projects);
    if (step !== undefined) return <AfterSaves settings={settings} dawName={dawName} picked={found && [...picked]} />;
    const onTick = (files: readonly string[], isTicked: boolean) => setTicks((now) => ({ ...now, ...Object.fromEntries(files.map((file) => [file, isTicked])) }));
    return <YourProjects projects={projects} found={found} picked={picked} onTick={onTick} dawName={dawName} />;
}

/** The DAWs whose folders are on this computer. */
const dawNameOf = (projects: LocalProjects | null) => [...new Set(projects?.folders.flatMap(({ dawName }) => dawName ?? []))].join(" or ") || "your DAW";

/** As the DAWs do on this system. */
const saveKeys = () => (navigator.platform.startsWith("Mac") ? "⌘S" : "Ctrl+S");

interface YourProjectsProps {
    projects: LocalProjects | null;
    found: readonly FoundFile[] | null;
    picked: ReadonlySet<string>;
    onTick: (files: readonly string[], isTicked: boolean) => void;
    dawName: string;
}

function YourProjects({ projects, found, picked, onTick, dawName }: YourProjectsProps) {
    const navigate = useNavigate();
    const act = useAct();
    const logout = useLogout();
    return (
        <SetupPage
            step="Step 2 of 3"
            title="Where do you make music?"
            text={`StemHub watches these folders. Each time ${dawName} saves a project in them, StemHub saves it as a version on your account. Only the files that changed are uploaded.`}
            points={[`Keep saving in ${dawName} as usual`, "Each save becomes a version, nothing to click", "Add a message from the box that appears after each save"]}
        >
            {projects ? <FolderChoices folders={projects.folders} found={found} act={act} /> : <LoadingSteps label="Looking for the folders" />}
            {projects?.problem && <p role="status" className="text-sm text-foreground-muted">{projects.problem}</p>}
            {projects && <FoundFiles found={found} picked={picked} onTick={onTick} />}
            <div className="flex flex-wrap justify-end gap-3">
                <Button variant="ghost" onClick={() => void logout()}>Use another account</Button>
                <Button onClick={() => void navigate(SETUP_PATHS.afterSave)}>Continue</Button>
            </div>
        </SetupPage>
    );
}

/** `picked`: the files to send. null: not known yet. */
function AfterSaves({ settings, dawName, picked }: { settings: AppSettings | null; dawName: string; picked: readonly string[] | null }) {
    const navigate = useNavigate();
    const [isStarting, setIsStarting] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const start = async () => {
        setIsStarting(true);
        const failed = picked && picked.length > 0 ? await ask({ type: "send_files", files: picked }) : null;
        setProblem(failed);
        setIsStarting(false);
        // The page is left once the app says it is done.
        if (failed === null) window.stemhub.settings.change({ isSetUp: true });
    };
    return (
        <SetupPage
            step="Step 3 of 3"
            title="After each save"
            text={`Every time you press ${saveKeys()} in ${dawName}, StemHub saves a version and shows a small box in the corner of the screen. Give it a message if this one deserves a name, or ignore it: it fades away.`}
            points={[`Press ${saveKeys()} in ${dawName}: StemHub saves a version`, "A box appears in the corner. You can go on working", "Click it, type a message, Enter. Or let it fade"]}
        >
            {settings ? (
                <>
                    <DevicePanel label="After each save" serial="You can change it later">
                        <BoxPreview afterSave={settings.afterSave} dawName={dawName} />
                        <fieldset className="flex min-w-0 flex-col gap-1.5">
                            <legend className="sr-only">After each save</legend>
                            <AfterSaveChoices picked={settings.afterSave} isAdvised />
                        </fieldset>
                    </DevicePanel>
                    {settings.opensAtLogin !== null && (
                        <Checkbox
                            checked={settings.opensAtLogin}
                            onChange={(event) => window.stemhub.settings.change({ opensAtLogin: event.target.checked })}
                            className="bg-background-secondary px-3 py-2.5"
                            label={
                                <span className="flex flex-col gap-0.5">
                                    <span className="font-bold text-foreground">Open StemHub when the computer starts</span>
                                    <span className="text-xs">Saves only become versions while StemHub runs.</span>
                                </span>
                            }
                        />
                    )}
                </>
            ) : (
                <LoadingSteps label="Loading the settings" />
            )}
            {problem !== null && <p role="alert" className="text-sm text-signal-text">{problem}</p>}
            <div className="flex flex-wrap justify-end gap-3">
                <Button variant="ghost" onClick={() => void navigate(SETUP_PATHS.projects)}>Back</Button>
                <Button loading={isStarting} disabled={picked === null} onClick={() => void start()}>Start using StemHub</Button>
            </div>
        </SetupPage>
    );
}
