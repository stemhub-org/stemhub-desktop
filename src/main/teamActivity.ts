// What the others did lately in the user's projects, from each project's activity on StemHub.
import type { ActivityItem, ActivityType } from "@/types/activity";
import type { ApiClient } from "./api/client";
import { ApiError } from "./api/errors";
import type { Activity } from "./api/schemas";

/** One request each. */
const MAX_PROJECTS = 20;
/** The user's own saves are among them, and there can be many. */
const ITEMS_READ = 100;
const ITEMS_KEPT = 3;

const TYPES: Record<ActivityType, true> = {
    version_saved: true,
    version_deleted: true,
    branch_created: true,
    branch_deleted: true,
    pull_request_opened: true,
    pull_request_merged: true,
    pull_request_closed: true,
};

export interface TeamActivity {
    item: ActivityItem;
    projectId: string;
    projectName: string;
}

type SignedIn = () => Promise<{ account: string; api: Pick<ApiClient, "listProjects" | "listActivity"> }>;

export async function teamActivity(signedIn: SignedIn): Promise<TeamActivity[]> {
    const { account, api } = await signedIn();
    /** An event without an author can be the user's own. */
    const isTheirs = (item: Activity): item is ActivityItem => Object.hasOwn(TYPES, item.type) && item.actor !== null && item.actor.id !== account;
    const projects = (await api.listProjects()).slice(0, MAX_PROJECTS);
    const answers = await Promise.allSettled(
        projects.map(async ({ id, name }) => (await api.listActivity(id, ITEMS_READ)).filter(isTheirs).map((item) => ({ item, projectId: id, projectName: name }))),
    );
    const activities = answers.flatMap((answer) => (answer.status === "fulfilled" ? [answer.value] : []));
    const failures = answers.flatMap((answer) => (answer.status === "rejected" ? [answer.reason as unknown] : []));
    // One that failed, as a project just deleted, doesn't hide the others.
    if (failures.length > 0 && activities.length === 0) throw failures[0];
    for (const failure of failures) if (!(failure instanceof ApiError)) console.error("Couldn't read a project's activity:", failure);
    return activities
        .flat()
        .toSorted((a, b) => Date.parse(b.item.occurred_at) - Date.parse(a.item.occurred_at))
        .slice(0, ITEMS_KEPT);
}
