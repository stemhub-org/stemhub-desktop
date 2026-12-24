// What a project's card says and offers in each state.
import type { ReactNode } from "react";
import type { LedStatus } from "@/components/ui/StatusLed";
import { branchDisplayName } from "@/lib/branchName";
import type { ProjectAction, ProjectCard } from "../../shared/projects";

export interface CardButton {
    label: string;
    icon?: ReactNode;
    action: ProjectAction;
    variant: "primary" | "secondary" | "ghost" | "danger";
    size?: "sm" | "md";
    /** Asked before doing it. `isSafe`: it can be undone. */
    confirm?: { title: string; text: string; button: string; cancel: string; isSafe?: boolean };
}

export interface CardFace {
    led: LedStatus;
    label: string;
    tone: "plain" | "new" | "alert";
    text: string | null;
    /** Lines under the text, such as file names. */
    items?: readonly string[];
    buttons: readonly CardButton[];
}

const PROGRESS = (word: string, done: number, total: number) => (total > 0 ? `${word} : ${done} sur ${total}` : word);

const DISCARD = {
    title: "Supprimer cette version ?",
    text: "Elle n’est que sur cet ordinateur : tu ne pourras pas la récupérer. Ton fichier projet ne change pas.",
    button: "Supprimer",
    cancel: "La garder",
};

const plain = (led: LedStatus, label: string, more: Partial<CardFace> = {}): CardFace => ({ led, label, tone: "plain", text: null, buttons: [], ...more });
const alert = (label: string, more: Partial<CardFace>): CardFace => plain("failed", label, { tone: "alert", ...more });

/** Of versions that are only here. */
const lostText = (unsent: number) =>
    unsent === 0 ? "" : unsent === 1 ? " La version qui n’a pas pu être envoyée n’est que sur cet ordinateur : elle sera supprimée." : ` Les ${unsent} versions qui n’ont pas pu être envoyées ne sont que sur cet ordinateur : elles seront supprimées.`;

const unsentText = (count: number) => (count === 0 ? "" : count === 1 ? " Ta dernière version n’a pas pu être envoyée." : ` Tes ${count} dernières versions n’ont pas pu être envoyées.`);

const newProject = (file: string, unsent: number): CardButton => ({
    label: "En faire un nouveau projet",
    action: { type: "new_project", file, unsent },
    variant: "secondary",
    ...(unsent > 0 && {
        confirm: {
            title: "En faire un nouveau projet ?",
            text: `Sa première version sera le projet tel qu’il est maintenant.${lostText(unsent)}`,
            button: "Créer le projet",
            cancel: "Annuler",
        },
    }),
});

/** It is still on StemHub, to restore from there: only asked when the file may come back with its drive. */
const removeMissing = (projectId: string, drive: string | null): CardButton => ({
    label: "Retirer de la liste",
    action: { type: "remove_project", projectId, unsent: 0 },
    variant: "ghost",
    ...(drive !== null && {
        confirm: {
            title: "Retirer ce projet de la liste ?",
            text: `Son fichier est peut-être encore sur le disque « ${drive} ». Le projet reste sur StemHub.`,
            button: "Retirer",
            cancel: "Annuler",
        },
    }),
});

const removeGone = (projectId: string, unsent: number): CardButton => ({
    label: "Retirer de la liste",
    action: { type: "remove_project", projectId, unsent },
    variant: "ghost",
    confirm: {
        title: "Retirer ce projet de la liste ?",
        text: `Tes fichiers restent sur cet ordinateur. Si tu les sauvegardes encore, StemHub peut en refaire un projet.${lostText(unsent)}`,
        button: "Retirer",
        cancel: "Annuler",
    },
});

/** The file here becomes the last version. */
const restoreLast = (projectId: string, file: string, dawName: string | null): CardButton => ({
    label: "Restaurer la dernière",
    action: { type: "restore", projectId },
    variant: "secondary",
    confirm: {
        title: "Restaurer la dernière version ?",
        text: `${file.split(/[\\/]/).at(-1)} devient cette version. Ce qu’il contient maintenant reste sur StemHub.${dawName === null ? "" : ` S’il est ouvert dans ${dawName}, ferme-le d’abord : ${dawName} ne verrait pas qu’il a changé.`}`,
        button: "Restaurer",
        cancel: "Annuler",
        isSafe: true,
    },
});

export function faceOf({ id, state, projectId, file, dawName }: ProjectCard, isChecked: boolean): CardFace {
    const open: CardButton[] = dawName === null ? [] : [{ label: `Ouvrir dans ${dawName}`, action: { type: "open", file }, variant: "ghost" }];
    const forProject = (type: "stop" | "resume" | "restore" | "cancel_restore" | "seen_own_branch", label: string, variant: CardButton["variant"] = "secondary"): CardButton[] =>
        projectId === null ? [] : [{ label, action: { type, projectId }, variant }];
    const discard = (versionId: string, label: string): CardButton => ({ label, action: { type: "discard", versionId }, variant: "ghost", confirm: DISCARD });

    switch (state.kind) {
        case "restoring":
            return plain("syncing", PROGRESS("Restauration", state.done, state.total), { buttons: forProject("cancel_restore", "Annuler", "ghost") });
        case "missing":
            return alert("Fichier projet introuvable", {
                text: state.drive === null ? `Il n’est plus dans ${state.folder}.` : `Était sur le disque « ${state.drive} », non branché.`,
                buttons: [{ label: "Localiser", action: { type: "locate", file }, variant: "secondary" }, ...forProject("restore", "Restaurer la dernière", "ghost"), ...(projectId === null ? [] : [removeMissing(projectId, state.drive)])],
            });
        case "unsure": {
            const answer = (id: string | null, label: string, variant: CardButton["variant"]): CardButton => ({ label, action: { type: "answer", file, projectId: id }, variant });
            return plain("active", "C’est quel projet ?", {
                text: state.candidates.length === 0 ? "Il a été sauvegardé pendant que StemHub était fermé." : "Il ressemble à un projet que tu as déjà.",
                buttons: [
                    ...state.candidates.map(({ projectId: id, projectName, isShared }) => answer(id, `Ajouter à ${projectName}${isShared ? " (partagé avec toi)" : ""}`, "secondary")),
                    answer(null, "Un nouveau projet", state.candidates.length === 0 ? "secondary" : "ghost"),
                    { label: "Pas maintenant", action: { type: "dismiss", file }, variant: "ghost" },
                ],
            });
        }
        case "refused":
            return alert("Version non envoyée", {
                text: state.problem,
                buttons: [{ label: "Réessayer", action: { type: "retry", versionId: state.versionId }, variant: "secondary" }, discard(state.versionId, "La supprimer")],
            });
        case "needs_approval":
            return plain("active", "Envoyer aussi ces samples ?", {
                text: "Ils viennent d’en dehors du dossier du projet. Tes collaborateurs les recevront.",
                items: state.samples.map(({ source }) => source),
                buttons: [{ label: "Les envoyer", action: { type: "approve", versionId: state.versionId }, variant: "secondary" }, discard(state.versionId, "Supprimer cette version")],
            });
        case "not_saved":
            return alert("Sauvegarde sans version", { text: state.problem });
        case "sending":
            return plain("syncing", PROGRESS("Envoi", state.done, state.total), { buttons: [discard(state.versionId, "La supprimer")] });
        case "waiting":
            return plain("syncing", "Pas encore sur StemHub", { text: state.problem });
        case "stopped":
            return plain("idle", "Suivi arrêté", { text: "Ses versions restent sur StemHub. Les nouvelles sauvegardes ne sont pas envoyées.", buttons: forProject("resume", "Reprendre le suivi") });
        case "restored_copy":
            return plain("idle", "Copie restaurée", { buttons: open });
        case "listen_only":
            // The project itself, when nothing else of it is here.
            return plain("idle", "Copie à écouter", { text: "StemHub n’en enregistre aucune version.", buttons: [...(id === projectId ? forProject("restore", "Restaurer ici") : []), ...open] });
        case "gone":
            return alert("N’est plus sur StemHub", { text: `Il a été supprimé, ou tu n’y as plus accès. Ton fichier reste sur cet ordinateur.${unsentText(state.unsent)}`, buttons: [...(state.isFollowed ? [newProject(file, state.unsent)] : []), ...(projectId === null ? [] : [removeGone(projectId, state.unsent)]), ...open] });
        case "own_branch":
            return plain("active", "Sur sa propre variante", {
                tone: "new",
                text: `« ${branchDisplayName(state.from)} » avait des versions plus récentes quand tu as sauvegardé. Les tiennes sont en sécurité sur « ${state.name} », et tes prochaines sauvegardes y iront aussi.`,
                buttons: [...forProject("seen_own_branch", "Compris"), ...open],
            });
        case "branch_gone":
            return plain("idle", "Variante supprimée", { text: "Ta prochaine sauvegarde commence une nouvelle variante.", buttons: open });
        case "unchecked":
            return plain("idle", isChecked ? "Pas comparé avec StemHub" : "Vérification", { buttons: open });
        case "empty":
            return plain("idle", "Pas encore de version", { text: "Sauvegarde-le pour créer la première.", buttons: open });
        case "new_project":
            return plain("syncing", "Nouveau projet · envoyé", { tone: "new", buttons: [...forProject("stop", "Arrêter le suivi", "ghost"), ...open] });
        case "newer":
            return plain("active", state.isMine ? "Version plus récente sur StemHub" : `Nouvelle version de ${state.author ?? "quelqu’un d’autre"}`, {
                text: "Si tu sauvegardes d’abord le fichier que tu as ici, il ira sur sa propre variante.",
                buttons: [...(projectId === null ? [] : [restoreLast(projectId, file, dawName)]), ...open],
            });
        case "up_to_date":
            return plain("idle", "À jour", { buttons: open });
    }
}
