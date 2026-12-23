// The app's settings on this computer. Those of the account are the website's.
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/Button";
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
            <main className="flex max-w-3xl flex-col gap-9">
                <h1 className="font-display text-3xl leading-none font-extrabold tracking-[-0.02em] uppercase">Settings</h1>
                {settings ? (
                    <>
                        <Part title="Watched folders" text="Each project saved in these folders gets versions. Removing a folder keeps the versions, and the projects you already have go on.">
                            {projects ? <FolderBar folders={projects.folders} act={act} /> : <LoadingSteps label="Looking for the folders" />}
                        </Part>
                        <fieldset className="flex min-w-0 flex-col gap-2">
                            <legend className="mb-3 text-lg font-bold">After each save in your DAW</legend>
                            <AfterSaveChoices picked={settings.afterSave} />
                        </fieldset>
                        {settings.opensAtLogin !== null && (
                            <Part title="This computer" text="StemHub only makes versions while it runs. What you saved meanwhile gets one when it starts.">
                                <Switch label="Open when the computer starts" isOn={settings.opensAtLogin} onChange={(opensAtLogin) => window.stemhub.settings.change({ opensAtLogin })} className="border border-line text-sm" />
                            </Part>
                        )}
                        <Part title="Your account" text="Your profile, your password and your account are the same on the website.">
                            <Link to={SETTINGS_PATHS.web} className="relative self-start caps-label underline underline-offset-4 focus-corners">Account settings</Link>
                        </Part>
                        <AppVersion version={settings.appVersion} />
                        <Part title="Something went wrong?" text="StemHub keeps a log of its errors on this computer. Send it to us, with what you were doing. It can name your folders and projects.">
                            <Button variant="secondary" size="sm" className="self-start" onClick={() => window.stemhub.settings.showLog()}>Show the log</Button>
                        </Part>
                    </>
                ) : (
                    <LoadingSteps label="Loading the settings" />
                )}
            </main>
        </WithSidebar>
    );
}

function Part({ title, text, children }: { title: string; text: string; children: ReactNode }) {
    return (
        <section className="flex min-w-0 flex-col gap-3">
            <h2 className="text-lg font-bold">{title}</h2>
            <p className="text-sm text-foreground-muted">{text}</p>
            {children}
        </section>
    );
}
