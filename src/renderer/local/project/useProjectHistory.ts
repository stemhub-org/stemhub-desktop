// A project's history: what the website shows of it, and the versions only this computer has yet.
import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { HistoryLane } from "@/app/projects/history/components/ArrangementView";
import { queryKeys, useBranchesDiffHistory, useCurrentUser, useProjectActivity, useProjectSummary, usePullRequests, type ProjectSummaryResult } from "@/lib/queries";
import type { ActivityStatsResponse } from "@/types/project";
import type { LocalProjects, ProjectFile, WaitingVersion } from "../../../shared/projects";
import { useWhileShown } from "../../useWhileShown";
import { inOrder, lanesOf } from "./lanes";

const OFFLINE = "Tu es hors ligne. L’historique s’affichera une fois la connexion revenue.";

export interface ProjectHistory {
    /** null while it isn't known. */
    name: string | null;
    /** null while they load, or if they couldn't. */
    lanes: readonly HistoryLane[] | null;
    /** Why they aren't there, or are those known before. */
    error: unknown;
    retry: () => void;
    /** Something was done on StemHub, which this computer's files may not show. */
    refresh: () => void;
}

export function useProjectHistory(projectId: string, files: readonly ProjectFile[], waiting: readonly WaitingVersion[], messages: LocalProjects["messages"]): ProjectHistory {
    const summary = useProjectSummary(projectId, null);
    const { data: me } = useCurrentUser();
    const { data: pullRequests } = usePullRequests(projectId);
    const refresh = useRefresh(projectId);
    const { leaving, refreshAll } = useLeaving(files, waiting, refresh);

    const branches = inOrder(summary.data?.summary.branches ?? []);
    const queries = useBranchesDiffHistory(branches.map(({ id }) => id));
    const histories = branches.map((branch, index) => {
        const query = queries[index]!;
        return {
            branch,
            entries: query.data,
            error: query.isError && !query.data ? query.error : undefined,
            onRetry: () => void query.refetch(),
            hasOpenPullRequest: pullRequests?.some(({ status, source_branch_id }) => status === "OPEN" && source_branch_id === branch.id) ?? false,
        };
    });

    const isOffline = summary.fetchStatus === "paused" && !summary.data;
    return {
        name: summary.data?.summary.project.name ?? null,
        lanes: summary.data ? lanesOf(histories, [...leaving, ...waiting], messages, me ? { id: me.id, username: me.username } : null) : null,
        error: isOffline ? new Error(OFFLINE) : (summary.error ?? queries.find(({ data, error }) => data && error)?.error ?? null),
        retry: () => void summary.refetch(),
        refresh: () => void refreshAll(true),
    };
}

/**
 * Asks for the project again, and for its versions only if there are new ones: comparing them is long for the server.
 * Gives whether all the answers came, and are the last ones asked for.
 */
function useRefresh(projectId: string): (isChangedHere: boolean) => Promise<boolean> {
    const client = useQueryClient();
    const { data: activity } = useProjectActivity(projectId);
    /** How many versions there were when they were last compared. */
    const compared = useRef<number | undefined>(undefined);
    compared.current ??= activity?.total_versions;
    const runs = useRef(0);
    return useCallback(
        async (isChangedHere) => {
            const run = ++runs.current;
            const hasAnswered = (queryKey: readonly unknown[]) => {
                const state = client.getQueryState(queryKey);
                return state?.status === "success" && !state.isInvalidated;
            };
            await client.invalidateQueries({ queryKey: queryKeys.project(projectId) });
            const summaryKey = queryKeys.projectSummary(projectId, null);
            const activityKey = queryKeys.projectActivity(projectId);
            const total = hasAnswered(activityKey) ? client.getQueryData<ActivityStatsResponse>(activityKey)?.total_versions : undefined;
            if (run !== runs.current || !hasAnswered(summaryKey)) return false;
            const isKnown = total === undefined ? !isChangedHere : total === compared.current;
            if (isKnown) return total !== undefined;
            const branches = client.getQueryData<ProjectSummaryResult>(summaryKey)?.summary.branches ?? [];
            const keys = branches.map(({ id }) => queryKeys.branchDiffHistory(id));
            await Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
            if (run !== runs.current || !keys.every(hasAnswered)) return false;
            // Only now: what couldn't be asked is asked again next time.
            compared.current = total;
            return true;
        },
        [client, projectId],
    );
}

/**
 * Refreshes regularly, and when this computer saved, sent or restored a version.
 * Gives the versions just sent (or discarded), until StemHub's answer tells what became of them.
 */
function useLeaving(files: readonly ProjectFile[], waiting: readonly WaitingVersion[], refresh: (isChangedHere: boolean) => Promise<boolean>): { leaving: readonly WaitingVersion[]; refreshAll: (isChangedHere: boolean) => Promise<void> } {
    const known = JSON.stringify([waiting.map(({ versionId }) => versionId), files.map(({ branchId, versionId }) => [branchId, versionId])]);
    const [last, setLast] = useState<{ known: string; waiting: readonly WaitingVersion[]; leaving: readonly WaitingVersion[] }>({ known, waiting, leaving: [] });
    // While it renders: shown without the version even once, the page would lose the message being typed.
    if (last.known !== known) {
        const ids = new Set(waiting.map(({ versionId }) => versionId));
        setLast({ known, waiting, leaving: [...last.leaving, ...last.waiting].filter(({ versionId }) => !ids.has(versionId)) });
    }
    const refreshAll = useCallback(
        async (isChangedHere: boolean) => {
            if (await refresh(isChangedHere)) setLast((now) => (now.leaving.length > 0 ? { ...now, leaving: [] } : now));
        },
        [refresh],
    );
    useWhileShown(() => void refreshAll(last.leaving.length > 0));
    const refreshed = useRef(known);
    useEffect(() => {
        if (refreshed.current === known) return;
        refreshed.current = known;
        void refreshAll(true);
    }, [known, refreshAll]);
    return { leaving: last.leaving, refreshAll };
}
