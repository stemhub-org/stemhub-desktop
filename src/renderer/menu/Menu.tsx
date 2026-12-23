// The menu of the icon in the menu bar or the notification area.
import { useEffect, type ReactNode } from "react";
import { Check } from "lucide-react";
import { BrandFigure } from "@/app/components/BrandMark";
import { FadersIcon } from "@/components/StudioIcons";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { DeviceScreen } from "@/components/ui/DeviceScreen";
import { StatusLed } from "@/components/ui/StatusLed";
import { describeActivity } from "@/lib/activityText";
import { formatTimeAgo } from "@/lib/time";
import type { LastSave, MenuState } from "../../shared/menu";
import { timeOf } from "../timeOf";
import { useReportedHeight } from "../useReportedHeight";
import { useMenuState } from "./useMenuState";

const nameOf = ({ number }: LastSave) => (number === null ? "this version" : `v${number}`);

export function Menu() {
    const state = useMenuState();
    const menu = useReportedHeight(state !== null, (height) => window.menu.resize(height));

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") window.menu.close();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    if (!state) return null;
    const { isSignedIn, activity, pausedUntil, opensAtLogin, update } = state;

    return (
        // Scrolls on a screen too small for it.
        <div className="max-h-screen overflow-y-auto">
            <div ref={menu} className="border border-line bg-background text-foreground">
                <Header state={state} />
                <Section>{isSignedIn ? <LastVersion state={state} /> : <SignedOut />}</Section>
                {isSignedIn && activity !== null && activity.length > 0 && (
                    <Section>
                        <Activity activity={activity} />
                    </Section>
                )}
                {update && (
                    <Section>
                        <Button variant="secondary" size="sm" className="w-full" onClick={() => window.menu.installUpdate()}>
                            {update.isReady ? `Restart to update to ${update.version}` : `Download StemHub ${update.version}`}
                        </Button>
                    </Section>
                )}
                <div className="flex flex-col p-2">
                    <Choice label="Pause auto-save for 1 hour" isOn={pausedUntil !== null} onChange={window.menu.pause} />
                    {opensAtLogin !== null && <Choice label="Open when the computer starts" isOn={opensAtLogin} onChange={window.menu.openAtLogin} />}
                    <button type="button" onClick={() => window.menu.quit()} className="relative px-2 py-2.5 text-left text-[13px] leading-normal text-foreground-muted focus-corners hover:bg-foreground/5 hover:text-foreground">
                        Quit StemHub
                    </button>
                </div>
            </div>
        </div>
    );
}

function Section({ children }: { children: ReactNode }) {
    return <div className="flex flex-col gap-3 border-b border-line p-4">{children}</div>;
}

function Header({ state: { isSignedIn, pausedUntil } }: { state: MenuState }) {
    const label = !isSignedIn ? "Signed out" : pausedUntil !== null ? `Paused until ${timeOf(pausedUntil)}` : "Auto-save on";
    return (
        <div className="flex items-center gap-2.5 border-b border-line px-4 py-3.5">
            <button type="button" aria-label="Open StemHub" title="Open StemHub" onClick={() => window.menu.open({ page: "home" })} className="relative shrink-0 focus-corners">
                <BrandFigure className="h-5 w-4" />
            </button>
            <StatusLed status={isSignedIn && pausedUntil === null ? "active" : "idle"} label={label} className="flex-1" />
            <button
                type="button"
                aria-label="Settings"
                title="Settings"
                onClick={() => window.menu.open({ page: "settings" })}
                className="relative shrink-0 text-foreground-muted focus-corners hover:text-foreground"
            >
                <FadersIcon className="size-4" />
            </button>
        </div>
    );
}

function SignedOut() {
    return (
        <>
            <p className="text-[13px] leading-normal">Sign in to save versions on StemHub.</p>
            <Button variant="secondary" size="sm" className="w-full" onClick={() => window.menu.open({ page: "home" })}>
                Sign in
            </Button>
        </>
    );
}

const versions = (count: number) => (count === 1 ? "1 version" : `${count} versions`);

/** What is late, and why. */
function Late({ state: { waiting, refused, notSaved } }: { state: MenuState }) {
    return (
        <>
            {waiting.count > 0 && (
                <p className="text-xs text-foreground-muted">
                    {versions(waiting.count)} waiting to be sent. {waiting.problem}
                </p>
            )}
            {refused.count > 0 && (
                <p className="text-xs text-signal-text">
                    {versions(refused.count)} not sent, kept on this computer. {refused.problem ?? "Some samples come from outside the project's folder."}
                </p>
            )}
            {notSaved.map(({ fileName, problem }, index) => (
                <p key={index} className="text-xs text-signal-text">
                    {fileName} isn't saved yet. {problem}
                </p>
            ))}
        </>
    );
}

function LastVersion({ state }: { state: MenuState }) {
    const { lastSave } = state;
    if (!lastSave) {
        return (
            <>
                <p className="text-[13px] leading-normal text-foreground-muted">Save a project in your DAW: StemHub makes a version of it.</p>
                <Late state={state} />
            </>
        );
    }
    const label = lastSave.number === null ? "Saved" : `v${lastSave.number} saved`;
    return (
        <>
            <p className="caps-label text-foreground-muted">Last save in {lastSave.dawName}</p>
            <p className="truncate font-display text-2xl leading-none font-extrabold tracking-[-0.02em] uppercase" title={lastSave.projectName}>
                {lastSave.projectName}
            </p>
            <DeviceScreen
                className="px-3! py-2.5!"
                status={`${label} ${lastSave.isSent ? "automatically" : "on this computer"}`}
                meta={timeOf(lastSave.savedAt)}
            />
            <Late state={state} />
            <Button variant="secondary" size="sm" className="w-full" onClick={() => window.menu.writeMessage()}>
                {lastSave.message === null ? `Add a message to ${nameOf(lastSave)}` : `Change the message of ${nameOf(lastSave)}`}
            </Button>
        </>
    );
}

function Activity({ activity }: { activity: NonNullable<MenuState["activity"]> }) {
    return (
        <>
            <p className="caps-label text-foreground-muted">Activity</p>
            <ul className="-mx-2 flex flex-col">
                {activity.map(({ item, projectId, projectName }) => (
                    <li key={item.id} className="flex items-center gap-2 pr-2">
                        <button
                            type="button"
                            onClick={() => window.menu.open({ page: "project", projectId })}
                            className="relative flex min-w-0 flex-1 items-center gap-3 px-2 py-1.5 text-left focus-corners hover:bg-foreground/5"
                        >
                            <Avatar alt="" name={item.actor?.username} className="size-7" />
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-[13px] leading-normal">{describeActivity(item).title}</span>
                                <span className="block truncate text-xs text-foreground-muted">
                                    {projectName} · {formatTimeAgo(item.occurred_at)}
                                </span>
                            </span>
                        </button>
                        {item.type === "version_saved" && item.version && (
                            <Button variant="secondary" size="sm" aria-label={`Restore the version ${item.actor?.username ?? "someone"} saved in ${projectName}`} onClick={() => window.menu.open({ page: "restore", projectId, versionId: item.version!.id })}>
                                Restore
                            </Button>
                        )}
                    </li>
                ))}
            </ul>
        </>
    );
}

/** A line with its box on the right. */
function Choice({ label, isOn, onChange }: { label: string; isOn: boolean; onChange: (isOn: boolean) => void }) {
    return (
        <button
            type="button"
            role="checkbox"
            aria-checked={isOn}
            onClick={() => onChange(!isOn)}
            className="group relative flex items-center justify-between px-2 py-2.5 text-left text-[13px] leading-normal focus-corners hover:bg-foreground/5"
        >
            {label}
            <span aria-hidden="true" className="flex size-4 items-center justify-center border-[1.5px] border-line text-background group-aria-checked:border-foreground group-aria-checked:bg-foreground">
                {isOn && <Check size={12} strokeWidth={3} />}
            </span>
        </button>
    );
}
