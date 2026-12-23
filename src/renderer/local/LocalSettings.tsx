// The app's settings on this computer. Those of the account are the website's.
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { LoadingSteps } from "@/components/ui/LoadingSteps";
import type { AfterSave, AppSettings } from "../../shared/settings";
import { SETTINGS_PATHS } from "../modes";
import { Switch } from "../Switch";
import { FolderBar } from "./FolderBar";
import { Option } from "./Option";
import { useAct } from "./useAct";
import { useLocalProjects } from "./useLocalProjects";
import { WithSidebar } from "./WithSidebar";

const CHOICES: readonly { value: AfterSave; title: string; text: string }[] = [
    { value: "box", title: "Show the message box", text: "In a corner of the screen, for a few seconds. Your DAW keeps the keyboard until you click the box." },
    { value: "ask", title: "Ask for a message every time", text: "The box takes the keyboard and waits. Enter adds the message, or skips it when it is empty." },
    { value: "nothing", title: "Nothing", text: "You are only told when a version couldn't go on its branch." },
];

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
                            {CHOICES.map(({ value, title, text }) => (
                                <Option key={value} group="after-save" isPicked={settings.afterSave === value} onPick={() => window.stemhub.settings.change({ afterSave: value })} title={title} text={text} />
                            ))}
                        </fieldset>
                        {settings.opensAtLogin !== null && (
                            <Part title="This computer" text="StemHub only makes versions while it runs. What you saved meanwhile gets one when it starts.">
                                <Switch label="Open when the computer starts" isOn={settings.opensAtLogin} onChange={(opensAtLogin) => window.stemhub.settings.change({ opensAtLogin })} className="border border-line text-sm" />
                            </Part>
                        )}
                        <Part title="Your account" text="Your profile, your password and your account are the same on the website.">
                            <Link to={SETTINGS_PATHS.web} className="relative self-start caps-label underline underline-offset-4 focus-corners">Account settings</Link>
                        </Part>
                        <p className="text-xs text-foreground-muted">StemHub {settings.appVersion}</p>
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

/** null while they aren't known. */
function useSettings(): AppSettings | null {
    const [settings, setSettings] = useState<AppSettings | null>(null);
    useEffect(() => {
        const stop = window.stemhub.settings.onChange(setSettings);
        // What came meanwhile is newer.
        void window.stemhub.settings.read().then((read) => setSettings((now) => now ?? read));
        return stop;
    }, []);
    return settings;
}
