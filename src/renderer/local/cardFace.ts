// What a project's card says and offers in each state.
import type { ReactNode } from "react";
import type { LedStatus } from "@/components/ui/StatusLed";
import type { ProjectAction, ProjectCard } from "../../shared/projects";

export interface CardButton {
    label: string;
    icon?: ReactNode;
    action: ProjectAction;
    variant: "secondary" | "ghost" | "danger";
    /** Asked before doing it: it can't be undone. */
    confirm?: { title: string; text: string; button: string; cancel: string };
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

const PROGRESS = (word: string, done: number, total: number) => (total > 0 ? `${word} ${done} of ${total}` : word);

const DISCARD = {
    title: "Discard this version?",
    text: "It is only on this computer: it can't be brought back. Your project file stays as it is.",
    button: "Discard",
    cancel: "Keep it",
};

const plain = (led: LedStatus, label: string, more: Partial<CardFace> = {}): CardFace => ({ led, label, tone: "plain", text: null, buttons: [], ...more });
const alert = (label: string, more: Partial<CardFace>): CardFace => plain("failed", label, { tone: "alert", ...more });

const unsentText = (count: number) => (count === 0 ? "" : count === 1 ? " Your last version couldn't be sent." : ` Your last ${count} versions couldn't be sent.`);

const newProject = (file: string, unsent: number): CardButton => ({
    label: "Make it a new project",
    action: { type: "new_project", file, unsent },
    variant: "secondary",
    ...(unsent > 0 && {
        confirm: {
            title: "Make it a new project?",
            text: `Its first version will be the project as it is now. ${unsent === 1 ? "The version that couldn't be sent is only on this computer: it" : `The ${unsent} versions that couldn't be sent are only on this computer: they`} will be discarded.`,
            button: "Make it",
            cancel: "Cancel",
        },
    }),
});

export function faceOf({ id, state, projectId, file, dawName }: ProjectCard, isChecked: boolean): CardFace {
    const open: CardButton[] = dawName === null ? [] : [{ label: `Open in ${dawName}`, action: { type: "open", file }, variant: "ghost" }];
    const forProject = (type: "stop" | "resume" | "restore" | "cancel_restore" | "seen_own_branch", label: string, variant: CardButton["variant"] = "secondary"): CardButton[] =>
        projectId === null ? [] : [{ label, action: { type, projectId }, variant }];
    const discard = (versionId: string, label: string): CardButton => ({ label, action: { type: "discard", versionId }, variant: "ghost", confirm: DISCARD });

    switch (state.kind) {
        case "restoring":
            return plain("syncing", PROGRESS("Restoring", state.done, state.total), { buttons: forProject("cancel_restore", "Cancel", "ghost") });
        case "missing":
            return alert("Project file missing", {
                text: state.drive === null ? `It isn't in ${state.folder} any more.` : `Was on the drive "${state.drive}", not plugged in.`,
                buttons: [{ label: "Locate file", action: { type: "locate", file }, variant: "secondary" }, ...forProject("restore", "Restore latest", "ghost")],
            });
        case "unsure": {
            const answer = (id: string | null, label: string, variant: CardButton["variant"]): CardButton => ({ label, action: { type: "answer", file, projectId: id }, variant });
            return plain("active", "Which project is this?", {
                text: state.candidates.length === 0 ? "It was saved while StemHub was closed." : "It looks like a project you already have.",
                buttons: [...state.candidates.map(({ projectId: id, projectName, isShared }) => answer(id, `Add to ${projectName}${isShared ? " (shared with you)" : ""}`, "secondary")), answer(null, "A new project", state.candidates.length === 0 ? "secondary" : "ghost"), { label: "Not now", action: { type: "dismiss", file }, variant: "ghost" }],
            });
        }
        case "refused":
            return alert("Version not sent", {
                text: state.problem,
                buttons: [{ label: "Try again", action: { type: "retry", versionId: state.versionId }, variant: "secondary" }, discard(state.versionId, "Discard it")],
            });
        case "needs_approval":
            return plain("active", "Upload these samples too?", {
                text: "They come from outside the project's folder. Your collaborators will get them.",
                items: state.samples.map(({ source }) => source),
                buttons: [{ label: "Upload them", action: { type: "approve", versionId: state.versionId }, variant: "secondary" }, discard(state.versionId, "Discard this version")],
            });
        case "not_saved":
            return alert("Save not versioned", { text: state.problem });
        case "sending":
            return plain("syncing", PROGRESS("Uploading", state.done, state.total), { buttons: [discard(state.versionId, "Discard it")] });
        case "waiting":
            return plain("syncing", "Not on StemHub yet", { text: state.problem });
        case "stopped":
            return plain("idle", "Versioning stopped", { text: "Its versions stay on StemHub. New saves aren't sent.", buttons: forProject("resume", "Start again") });
        case "restored_copy":
            return plain("idle", "Restored copy", { buttons: open });
        case "listen_only":
            // The project itself, when nothing else of it is here.
            return plain("idle", "Copy to listen to", { text: "StemHub saves no versions from it.", buttons: [...(id === projectId ? forProject("restore", "Restore to this computer") : []), ...open] });
        case "gone":
            return alert("No longer on StemHub", { text: `It was deleted, or you no longer have access. Your file stays on this computer.${unsentText(state.unsent)}`, buttons: [newProject(file, state.unsent), ...open] });
        case "own_branch":
            return plain("active", "On a branch of its own", {
                tone: "new",
                text: `${state.from} had later versions when you saved. Yours are safe on "${state.name}", and your next saves go there too.`,
                buttons: [...forProject("seen_own_branch", "Got it"), ...open],
            });
        case "branch_gone":
            return plain("idle", "Branch deleted", { text: "Your next save starts a new branch.", buttons: open });
        case "unchecked":
            return plain("idle", isChecked ? "Not compared with StemHub" : "Checking", { buttons: open });
        case "empty":
            return plain("idle", "No version yet", { text: "Save it to make the first one.", buttons: open });
        case "new_project":
            return plain("syncing", "New project · Uploaded", { tone: "new", buttons: [...forProject("stop", "Stop versioning"), ...open] });
        case "newer":
            return plain("active", state.isMine ? "Newer version on StemHub" : `New version from ${state.author ?? "someone else"}`, {
                text: "If you save the file you have here first, it goes on a branch of its own.",
                buttons: [...forProject("restore", "Restore to this computer"), ...open],
            });
        case "up_to_date":
            return plain("idle", "Up to date", { buttons: open });
    }
}
