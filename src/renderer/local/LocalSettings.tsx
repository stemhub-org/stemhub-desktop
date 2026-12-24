// The app's settings on this computer. Those of the account are the website's.
import type { ReactNode } from "react";
import { Link } from "react-router";
import { SectionHeading } from "@/components/SectionHeading";
import { Button, buttonClasses } from "@/components/ui/Button";
import { LoadingSteps } from "@/components/ui/LoadingSteps";
import { SETTINGS_PATHS } from "../modes";
import { Switch } from "../Switch";
import { useSettings } from "../useSettings";
import { AfterSaveChoices } from "./AfterSaveChoices";
import { AppVersion } from "./AppVersion";
import { FolderBar } from "./FolderBar";
import { useAct } from "./useAct";
import { useLocalProjects } from "./useLocalProjects";
import { WithSidebar } from "./WithSidebar";

export function LocalSettings() {
    const projects = useLocalProjects();
    const settings = useSettings();
    const act = useAct();
    return (
        <WithSidebar projects={projects} current="settings">
            <main className="app-page flex max-w-3xl flex-col gap-6">
                <SectionHeading lead="Tes" accent="réglages" />
                {settings ? (
                    // the website's settings, one panel per subject
                    <div className="settings-fields personal-settings flex flex-col gap-[18px]">
                        <Part title="Dossiers surveillés" text="Chaque projet sauvegardé dans ces dossiers a ses versions. Retirer un dossier garde les versions, et les projets que tu as déjà continuent.">
                            {projects ? <FolderBar folders={projects.folders} act={act} /> : <LoadingSteps label="Recherche des dossiers" />}
                        </Part>
                        <Part title="Après chaque sauvegarde">
                            <fieldset className="flex min-w-0 flex-col gap-2.5">
                                <legend className="sr-only">Après chaque sauvegarde</legend>
                                <AfterSaveChoices picked={settings.afterSave} />
                            </fieldset>
                        </Part>
                        {settings.opensAtLogin !== null && (
                            <section className="preference-panel">
                                <Switch
                                    label="Ouvrir StemHub au démarrage de l’ordinateur"
                                    text="L’enregistrement auto marche seulement quand StemHub tourne. Ce que tu as sauvegardé entre-temps a sa version à l’ouverture."
                                    isOn={settings.opensAtLogin}
                                    onChange={(opensAtLogin) => window.stemhub.settings.change({ opensAtLogin })}
                                    className="text-sm font-[550]"
                                />
                            </section>
                        )}
                        <Part title="Ton compte" text="Ton profil, ton mot de passe et ton compte sont les mêmes que sur le site.">
                            <Link to={SETTINGS_PATHS.web} className={buttonClasses("secondary", "sm") + " self-start"}>Réglages du compte</Link>
                        </Part>
                        <AppVersion version={settings.appVersion} />
                        <Part title="Un problème ?" text="StemHub garde un journal de ses erreurs sur cet ordinateur. Envoie-le-nous en disant ce que tu faisais. Il peut contenir le nom de tes dossiers et de tes projets.">
                            <Button variant="secondary" size="sm" className="self-start" onClick={() => window.stemhub.settings.showLog()}>Afficher le journal</Button>
                        </Part>
                    </div>
                ) : (
                    <LoadingSteps label="Chargement des réglages" />
                )}
            </main>
        </WithSidebar>
    );
}

function Part({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
    return (
        <section className="preference-panel">
            <div className="flex flex-col gap-1.5">
                <h2>{title}</h2>
                {text && <p className="text-[13px] text-foreground-muted">{text}</p>}
            </div>
            {children}
        </section>
    );
}
