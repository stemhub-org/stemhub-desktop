// The Local pages' side in the app core: only the app's own pages can ask.
import { z } from "zod";
import { PROJECTS_CHANNELS, type ProjectAction } from "../../shared/projects";
import { MAX_MESSAGE_LENGTH } from "../../shared/saveBox";
import { isAppUrl } from "../routes";
import type { Dialogs, LocalProjects } from "./localProjects";

/** Progress comes many times a second. */
const TELL_MS = 100;

const file = z.string().min(1);
const versionId = z.guid();
const projectId = z.guid();
const actionSchema: z.ZodType<ProjectAction> = z.discriminatedUnion("type", [
    z.object({ type: z.literal("open"), file }),
    z.object({ type: z.literal("open_version"), projectId, versionId }),
    z.object({ type: z.literal("set_message"), versionId, message: z.string().max(MAX_MESSAGE_LENGTH).nullable() }),
    z.object({ type: z.enum(["stop", "resume", "restore", "cancel_restore"]), projectId }),
    z.object({ type: z.enum(["approve", "retry", "discard"]), versionId }),
    z.object({ type: z.literal("answer"), file, projectId: projectId.nullable() }),
    z.object({ type: z.literal("locate"), file }),
    z.object({ type: z.literal("add_folder") }),
    z.object({ type: z.literal("remove_folder"), path: z.string().min(1) }),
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
    projects: () => Pick<LocalProjects, "read" | "refresh" | "act"> | null;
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
        if (!fromApp(event) || !action.success || core === null) return "StemHub can't do this now.";
        return core.act(action.data, dialogs, openPath);
    });
    return {
        changed() {
            timer ??= setTimeout(() => {
                timer = undefined;
                send(PROJECTS_CHANNELS.changed);
            }, TELL_MS).unref();
        },
    };
}
