// The first launch, once signed in: the folders and projects StemHub starts with, then what it shows after each save.
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { Button } from "@/components/ui/Button";
import { LoadingSteps } from "@/components/ui/LoadingSteps";
import { useLogout } from "@/lib/useLogout";
import type { FoundFile, LocalProjects } from "../../shared/projects";
import type { AppSettings } from "../../shared/settings";
import { AfterSaveChoices } from "../local/AfterSaveChoices";
import { ask, useAct } from "../local/useAct";
import { useLocalProjects } from "../local/useLocalProjects";
import { SETUP_PATHS } from "../modes";
import { Switch } from "../Switch";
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
    const dawName = dawNameOf(projects) ?? "ton logiciel";
    if (step !== undefined) return <AfterSaves settings={settings} dawName={dawName} picked={found && [...picked]} />;
    const onTick = (files: readonly string[], isTicked: boolean) => setTicks((now) => ({ ...now, ...Object.fromEntries(files.map((file) => [file, isTicked])) }));
    return <YourProjects projects={projects} found={found} picked={picked} onTick={onTick} dawName={dawName} />;
}

/** The DAWs whose folders are on this computer. null: none. */
const dawNameOf = (projects: LocalProjects | null) => [...new Set(projects?.folders.flatMap(({ dawName }) => dawName ?? []))].join(" ou ") || null;

/** To start a sentence with it. */
const capitalized = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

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
            step="Étape 2 sur 3"
            title={{ lead: "Où fais-tu ta", accent: "musique ?" }}
            text={`StemHub surveille ces dossiers. Chaque fois que ${dawName} y sauvegarde un projet, StemHub l’enregistre comme version sur ton compte. Seuls les fichiers modifiés sont envoyés.`}
            points={[`Continue à sauvegarder dans ${dawName} comme d’habitude`, "Chaque sauvegarde devient une version, sans rien cliquer", "Ajoute un message dans la fenêtre qui apparaît après chaque sauvegarde"]}
        >
            {projects ? <FolderChoices folders={projects.folders} found={found} act={act} /> : <LoadingSteps label="Recherche des dossiers" />}
            {projects?.problem && <p role="status" className="text-sm text-foreground-muted">{projects.problem}</p>}
            {projects && <FoundFiles found={found} picked={picked} onTick={onTick} />}
            <div className="flex flex-wrap justify-end gap-3">
                <Button variant="ghost" onClick={() => void logout()}>Changer de compte</Button>
                <Button onClick={() => void navigate(SETUP_PATHS.afterSave)}>Continuer</Button>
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
            step="Étape 3 sur 3"
            title={{ lead: "Après chaque", accent: "sauvegarde" }}
            text={`Chaque fois que tu fais ${saveKeys()} dans ${dawName}, StemHub enregistre une version et affiche une petite fenêtre dans le coin de l’écran. Ajoute un message si cette version mérite un nom, ou ignore-la : elle disparaît toute seule.`}
            points={[`Fais ${saveKeys()} dans ${dawName} : StemHub enregistre une version`, "Une fenêtre apparaît dans le coin, sans t’interrompre", "Clique dessus, écris un message, Entrée. Ou laisse-la disparaître"]}
        >
            {settings ? (
                <>
                    <section className="card flex flex-col gap-3 p-[27px]">
                        <BoxPreview afterSave={settings.afterSave} dawName={capitalized(dawName)} />
                        <fieldset className="flex min-w-0 flex-col gap-3">
                            <legend className="sr-only">Après chaque sauvegarde</legend>
                            <AfterSaveChoices picked={settings.afterSave} dawName={capitalized(dawName)} isAdvised />
                        </fieldset>
                    </section>
                    {settings.opensAtLogin !== null && (
                        <section className="card px-[27px] py-4">
                            <Switch
                                label="Ouvrir StemHub au démarrage de l’ordinateur"
                                text="L’enregistrement auto marche seulement quand StemHub tourne."
                                isOn={settings.opensAtLogin}
                                onChange={(opensAtLogin) => window.stemhub.settings.change({ opensAtLogin })}
                                className="text-sm font-[550]"
                            />
                        </section>
                    )}
                </>
            ) : (
                <LoadingSteps label="Chargement des réglages" />
            )}
            {problem !== null && <p role="alert" className="text-sm text-signal-text">{problem}</p>}
            <div className="flex flex-wrap justify-end gap-3">
                <Button variant="ghost" onClick={() => void navigate(SETUP_PATHS.projects)}>Retour</Button>
                <Button loading={isStarting} disabled={picked === null} onClick={() => void start()}>Commencer avec StemHub</Button>
            </div>
        </SetupPage>
    );
}
