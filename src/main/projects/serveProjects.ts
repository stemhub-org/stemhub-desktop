// The Local pages' side in the app core: only the app's own pages can ask.
import { z } from "zod";
import { branchNameFrom, MAX_BRANCH_NAME_LENGTH, MAX_FOUND, PROJECTS_CHANNELS, type ProjectAction, type RestoreThen } from "../../shared/projects";
import { MAX_MESSAGE_LENGTH } from "../../shared/saveBox";
import { isAppUrl } from "../routes";
import type { Dialogs, LocalProjects } from "./localProjects";

/** Progress comes many times a second. */
const TELL_MS = 100;

const file = z.string().min(1);
const versionId = z.guid();
const projectId = z.guid();
const branchName = z.string().max(MAX_BRANCH_NAME_LENGTH).transform(branchNameFrom).pipe(z.string().min(1).max(MAX_BRANCH_NAME_LENGTH));
const thenSchema: z.ZodType<RestoreThen> = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("continue"), branchId: z.guid() }),
    z.object({ kind: z.literal("new_branch"), name: branchName }),
    z.object({ kind: z.literal("listen") }),
]);
const requestedSchema = z.object({ projectId, versionId, number: z.int().positive().nullable() });
const actionSchema: z.ZodType<ProjectAction> = z.discriminatedUnion("type", [
    z.object({ type: z.literal("open"), file }),
    requestedSchema.extend({ type: z.literal("restore_version"), then: thenSchema, isOpened: z.boolean() }),
    z.object({ type: z.literal("new_branch"), file, versionId, name: branchName }),
    z.object({ type: z.literal("replace_main"), projectId, branchId: z.guid(), versionId, mainId: z.guid(), mainVersionId: versionId.nullable() }),
    z.object({ type: z.literal("delete_branch"), projectId, branchId: z.guid() }),
    z.object({ type: z.literal("choose_restore_folder"), projectId }),
    z.object({ type: z.literal("set_message"), versionId, message: z.string().max(MAX_MESSAGE_LENGTH).nullable() }),
    z.object({ type: z.enum(["stop", "resume", "restore", "cancel_restore", "seen_own_branch"]), projectId }),
    z.object({ type: z.literal("new_project"), file, unsent: z.int().nonnegative() }),
    z.object({ type: z.literal("remove_project"), projectId, unsent: z.int().nonnegative() }),
    z.object({ type: z.enum(["approve", "retry", "discard"]), versionId }),
    z.object({ type: z.literal("answer"), file, projectId: projectId.nullable() }),
    z.object({ type: z.enum(["dismiss", "locate", "remove_file"]), file }),
    z.object({ type: z.literal("send_files"), files: z.array(file).max(MAX_FOUND) }),
    z.object({ type: z.literal("add_folder") }),
    z.object({ type: z.enum(["follow_folder", "remove_folder"]), path: z.string().min(1) }),
]);

interface ProjectsEvent {
    senderFrame: { url: string } | null;
}

interface Options {
    ipc: {
        handle(channel: string, listener: (event: ProjectsEvent, ...args: unknown[]) => unknown): unknown;
        on(channel: string, listener: (event: ProjectsEvent, ...args: unknown[]) => void): unknown;
    };
    appOrigin: string;
    /** Sends to the app's window. */
    send(channel: string): void;
    /** null while the app core isn't open. */
    projects: () => Pick<LocalProjects, "read" | "refresh" | "act" | "planRestore" | "found"> | null;
    dialogs: Dialogs;
    /** Opens a file with the application the computer has for it: an error message, or "". */
    openPath: (file: string) => Promise<string>;
}

export interface ServedProjects {
    /** What the home shows may have changed. */
    changed(): void;
}

export function serveProjects({ ipc, appOrigin, send, projects, dialogs, openPath }: Options): ServedProjects {
    const fromApp = ({ senderFrame }: ProjectsEvent) => senderFrame !== null && isAppUrl(senderFrame.url, appOrigin);
    let timer: NodeJS.Timeout | undefined;

    ipc.handle(PROJECTS_CHANNELS.read, (event) => (fromApp(event) ? (projects()?.read() ?? null) : null));
    ipc.on(PROJECTS_CHANNELS.refresh, (event) => {
        if (fromApp(event)) void projects()?.refresh();
    });
    ipc.handle(PROJECTS_CHANNELS.act, (event, value) => {
        const action = actionSchema.safeParse(value);
        const core = projects();
        if (!fromApp(event) || !action.success || core === null) return "StemHub ne peut pas faire ça maintenant.";
        return core.act(action.data, dialogs, openPath);
    });
    ipc.handle(PROJECTS_CHANNELS.planRestore, (event, value) => {
        const version = requestedSchema.safeParse(value);
        const core = projects();
        if (!fromApp(event) || !version.success || core === null) return { problem: "StemHub ne peut pas faire ça maintenant." };
        return core.planRestore(version.data);
    });
    ipc.handle(PROJECTS_CHANNELS.found, (event) => (fromApp(event) ? (projects()?.found() ?? null) : null));
    return {
        changed() {
            timer ??= setTimeout(() => {
                timer = undefined;
                send(PROJECTS_CHANNELS.changed);
            }, TELL_MS).unref();
        },
    };
}
