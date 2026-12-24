// The menu of the icon in the menu bar or the notification area.
import { useEffect, type ReactNode } from "react";
import { Settings } from "lucide-react";
import { BrandFigure } from "@/app/components/BrandMark";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { StatusLed } from "@/components/ui/StatusLed";
import { describeActivity } from "@/lib/activityText";
import { plural } from "@/lib/format";
import { formatTimeAgo } from "@/lib/time";
import type { LastSave, MenuState } from "../../shared/menu";
import { Switch } from "../Switch";
import { timeOf } from "../timeOf";
import { useReportedHeight } from "../useReportedHeight";
import { useMenuState } from "./useMenuState";

const nameOf = ({ number }: LastSave) => (number === null ? "cette version" : `v${number}`);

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
        <div className="max-h-screen overflow-y-auto rounded-[18px]">
            <div ref={menu} className="rounded-[18px] border border-line bg-(--surface) text-foreground">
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
                            {update.isReady ? `Redémarrer pour installer ${update.version}` : `Télécharger StemHub ${update.version}`}
                        </Button>
                    </Section>
                )}
                <div className="flex flex-col gap-3 px-5 pt-3.5 pb-4">
                    <Switch label="Mettre en pause pendant 1 heure" isOn={pausedUntil !== null} onChange={window.menu.pause} />
                    {opensAtLogin !== null && <Switch label="Ouvrir au démarrage de l’ordinateur" isOn={opensAtLogin} onChange={window.menu.openAtLogin} />}
                    <button type="button" onClick={() => window.menu.quit()} className="self-start text-[13px] text-foreground-muted hover:text-foreground">
                        Quitter StemHub
                    </button>
                </div>
            </div>
        </div>
    );
}

function Section({ children }: { children: ReactNode }) {
    return <div className="flex flex-col gap-3 border-b border-line px-5 py-4">{children}</div>;
}

function Header({ state: { isSignedIn, pausedUntil } }: { state: MenuState }) {
    const label = !isSignedIn ? "Connexion requise" : pausedUntil !== null ? `En pause jusqu’à ${timeOf(pausedUntil)}` : "Auto activé";
    return (
        <div className="flex items-center gap-3 border-b border-line px-5 py-4">
            <button type="button" aria-label="Ouvrir StemHub" title="Ouvrir StemHub" onClick={() => window.menu.open({ page: "home" })} className="shrink-0">
                <BrandFigure className="h-5 w-auto" />
            </button>
            <StatusLed status={isSignedIn && pausedUntil === null ? "active" : "idle"} label={label} className="flex-1" />
            <button
                type="button"
                aria-label="Réglages"
                title="Réglages"
                onClick={() => window.menu.open({ page: "settings" })}
                className="shrink-0 hover:text-foreground-muted"
            >
                <Settings size={16} aria-hidden="true" />
            </button>
        </div>
    );
}

function SignedOut() {
    return (
        <>
            <p className="text-[13px] leading-normal">Connecte-toi pour enregistrer tes versions sur StemHub.</p>
            <Button variant="secondary" size="sm" className="w-full" onClick={() => window.menu.open({ page: "home" })}>
                Se connecter
            </Button>
        </>
    );
}

/** What is late, and why. */
function Late({ state: { waiting, refused, notSaved } }: { state: MenuState }) {
    return (
        <>
            {waiting.count > 0 && (
                <p className="text-xs text-foreground-muted">
                    {plural(waiting.count, "version")} en attente d’envoi. {waiting.problem}
                </p>
            )}
            {refused.count > 0 && (
                <p className="text-xs text-signal-text">
                    {plural(refused.count, "version non envoyée, gardée", "versions non envoyées, gardées")} sur cet ordinateur. {refused.problem ?? "Des samples viennent d’en dehors du dossier du projet."}
                </p>
            )}
            {notSaved.map(({ fileName, problem }, index) => (
                <p key={index} className="text-xs text-signal-text">
                    {fileName} n’a pas encore de version. {problem}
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
                <p className="text-[13px] leading-normal text-foreground-muted">Sauvegarde un projet dans ton logiciel : StemHub en fait une version.</p>
                <Late state={state} />
            </>
        );
    }
    const label = lastSave.number === null ? "Version enregistrée" : `v${lastSave.number} enregistrée`;
    return (
        <>
            <p className="caps-label text-foreground-muted">Dernière sauvegarde dans {lastSave.dawName}</p>
            <p className="truncate text-2xl leading-tight font-[520] tracking-[-0.045em]" title={lastSave.projectName}>
                {lastSave.projectName}
            </p>
            <p className="flex items-center justify-between gap-3 rounded-[9px] bg-background-secondary px-3.5 py-2 text-[13px]">
                <span className="font-[550]">{label} {lastSave.isSent ? "automatiquement" : "sur cet ordinateur"}</span>
                <span className="text-xs text-foreground-muted tabular-nums">{timeOf(lastSave.savedAt)}</span>
            </p>
            <Late state={state} />
            <Button className="w-full" onClick={() => window.menu.writeMessage()}>
                {lastSave.message === null ? `Ajouter un message à ${nameOf(lastSave)}` : `Modifier le message de ${nameOf(lastSave)}`}
            </Button>
        </>
    );
}

function Activity({ activity }: { activity: NonNullable<MenuState["activity"]> }) {
    return (
        <>
            <p className="caps-label text-foreground-muted">Activité</p>
            <ul className="-mx-2 flex flex-col">
                {activity.map(({ item, projectId, projectName }) => (
                    <li key={item.id} className="flex items-center gap-2 pr-2">
                        <button
                            type="button"
                            onClick={() => window.menu.open({ page: "project", projectId })}
                            className="flex min-w-0 flex-1 items-center gap-3 rounded-[10px]! px-2 py-1.5 text-left hover:bg-foreground/5"
                        >
                            <Avatar alt="" name={item.actor?.username} className="size-8 rounded-full object-cover" />
                            <span className="min-w-0 flex-1">
                                <span className="line-clamp-2 text-[13px] leading-normal">{describeActivity(item).title}</span>
                                <span className="block truncate text-xs text-foreground-muted">
                                    {projectName} · {formatTimeAgo(item.occurred_at)}
                                </span>
                            </span>
                        </button>
                        {item.type === "version_saved" && item.version && (
                            <Button variant="secondary" size="sm" aria-label={`Restaurer la version enregistrée par ${item.actor?.username ?? "quelqu’un"} dans ${projectName}`} onClick={() => window.menu.open({ page: "restore", projectId, versionId: item.version!.id })}>
                                Restaurer
                            </Button>
                        )}
                    </li>
                ))}
            </ul>
        </>
    );
}
