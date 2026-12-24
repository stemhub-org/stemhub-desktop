import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { vi } from "vitest";
import { ApiError } from "../api/errors";
import type { Activity, Branch, NewVersion, Project, PullRequest, Version } from "../api/schemas";

export const ME = randomUUID();
export const PROJECT = randomUUID();
export const MAIN = randomUUID();

/** A server with the backend's rules on history, and one project of ME. */
export function fakeServer() {
    const files = new Set<string>();
    const contents = new Map<string, Buffer>();
    const branches = new Map<string, { name: string; start: string | null; by?: string; project?: string }>([[MAIN, { name: "main", start: null }]]);
    const projects = new Map<string, Project>([[PROJECT, { id: PROJECT, name: "Night Drive", owner_id: ME }]]);
    const versions = new Map<string, NewVersion & { branch: string; by?: string; at: string; from?: string | null }>();
    const proposals = new Map<string, PullRequest>();
    const headOf = (branch: string) => [...versions.values()].findLast((version) => version.branch === branch)?.version_id ?? branches.get(branch)?.start ?? null;
    const now = () => new Date().toISOString();
    const toVersion = ({ version_id: id, branch, manifest, by, at, message, parent_version_id = null, from = null }: NewVersion & { branch: string; by?: string; at: string; from?: string | null }) =>
        ({ id, branch_id: branch, manifest_json: manifest, created_by: by ?? null, created_at: at, message, parent_version_id, merged_version_id: from }) as Version;
    const toBranch = (id: string) => ({ id, name: branches.get(id)!.name, start_version_id: branches.get(id)!.start, created_by: branches.get(id)!.by ?? null }) as Branch;
    return {
        files,
        proposals,
        branches,
        projects,
        versions,
        headOf,
        messagesOf: (branch: string) => [...versions.values()].filter((version) => version.branch === branch).map(({ message }) => message),
        /** Someone else saves on a branch. */
        push(branch: string, more: { by?: string; manifest?: unknown; at?: string } = {}): string {
            const version_id = randomUUID();
            versions.set(version_id, { version_id, branch, parent_version_id: headOf(branch), message: "theirs", at: now(), ...more } as NewVersion & { branch: string; at: string });
            return version_id;
        },
        checkMissing: vi.fn(async (_project: string, sha256s: readonly string[]) => sha256s.filter((sha256) => !files.has(sha256))),
        uploadFile: vi.fn(async (_project: string, sha256: string, path: string, _signal?: AbortSignal) => {
            contents.set(sha256, readFileSync(path));
            files.add(sha256);
        }),
        downloadFile: vi.fn(async (_project: string, sha256: string, _signal?: AbortSignal): Promise<AsyncIterable<Uint8Array>> => {
            const content = contents.get(sha256);
            if (!content) throw new ApiError("refused", "File not found", { status: 404 });
            return (async function* () {
                yield content;
            })();
        }),
        createVersion: vi.fn(async (branch: string, version: NewVersion) => {
            if (!branches.has(branch)) throw new ApiError("refused", "Branch not found", { status: 404 });
            if (!versions.has(version.version_id)) {
                const parent = version.parent_version_id;
                if (parent !== null && !versions.has(parent)) throw new ApiError("refused", "no such parent", { status: 400 });
                if (headOf(branch) !== version.expected_head_version_id) throw new ApiError("outdated_save", "Someone saved", { status: 409 });
                versions.set(version.version_id, { ...version, branch, by: ME, at: now() });
            }
            // As it was made: sent again, a version doesn't change.
            return toVersion(versions.get(version.version_id)!);
        }),
        listBranches: vi.fn(async (project: string) => [...branches].filter(([, branch]) => (branch.project ?? PROJECT) === project).map(([id]) => toBranch(id))),
        getVersion: vi.fn(async (id: string) => {
            const version = versions.get(id);
            if (!version) throw new ApiError("refused", "Version not found", { status: 404 });
            return toVersion(version);
        }),
        updateMessage: vi.fn(async (id: string, message: string | null) => {
            const version = versions.get(id);
            if (!version) throw new ApiError("refused", "Version not found", { status: 404 });
            versions.set(id, { ...version, message });
            return { id, branch_id: version.branch, message } as Version;
        }),
        listVersions: vi.fn(async (branch: string, { limit, before }: { limit: number; before?: string }) => {
            const newest = [...versions.values()].filter((version) => version.branch === branch).toReversed();
            const from = before ? newest.findIndex(({ version_id }) => version_id === before) + 1 : 0;
            return newest.slice(from, from + limit).map(toVersion);
        }),
        /** Everyone is called Maya. */
        listActivity: vi.fn(async (_project: string, _limit: number) =>
            [...versions.values()].map(({ version_id: id, by }) => ({ type: "version_saved", actor: by ? { id: by, username: "Maya" } : null, version: { id } }) as Activity),
        ),
        listProjects: vi.fn(async () => [...projects.values()]),
        createProject: vi.fn(async (name: string) => {
            const project = { id: randomUUID(), name, owner_id: ME };
            projects.set(project.id, project);
            branches.set(randomUUID(), { name: "main", start: null, by: ME, project: project.id });
            return project;
        }),
        listPullRequests: vi.fn(async (_project: string) => [...proposals.values()]),
        createPullRequest: vi.fn(async (_project: string, { source, target }: { source: string; target: string; title: string }) => {
            const proposal = { id: randomUUID(), source_branch_id: source, target_branch_id: target, status: "OPEN", target_head_version_id: headOf(target), created_by: ME };
            proposals.set(proposal.id, proposal);
            return proposal;
        }),
        acceptPullRequest: vi.fn(async (id: string, sourceVersion: string) => {
            const { source_branch_id: source, target_branch_id: target, ...proposal } = proposals.get(id)!;
            if (headOf(source) !== sourceVersion) throw new ApiError("refused", "The source branch has new versions", { status: 409 });
            if (headOf(target) !== proposal.target_head_version_id) throw new ApiError("refused", "The target branch has new versions", { status: 409 });
            const version_id = randomUUID();
            versions.set(version_id, { ...versions.get(sourceVersion)!, version_id, branch: target, parent_version_id: headOf(target), by: ME, at: now(), from: sourceVersion });
            const accepted = { ...proposal, source_branch_id: source, target_branch_id: target, status: "MERGED" };
            proposals.set(id, accepted);
            return accepted;
        }),
        closePullRequest: vi.fn(async (id: string) => {
            const closed = { ...proposals.get(id)!, status: "CLOSED" };
            proposals.set(id, closed);
            return closed;
        }),
        deleteBranch: vi.fn(async (id: string) => {
            if (!branches.delete(id)) throw new ApiError("refused", "Branch not found", { status: 404 });
        }),
        createBranch: vi.fn(async (project: string, name: string, start: string | null) => {
            if (start !== null && !versions.has(start)) throw new ApiError("refused", "no such start", { status: 400 });
            const id = randomUUID();
            branches.set(id, { name, start, by: ME, project });
            return toBranch(id);
        }),
    };
}
