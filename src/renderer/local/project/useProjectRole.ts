import { projectRole } from "@/lib/pullRequestPermissions";
import { useCollaborators, useCurrentUser, useProjectSummary } from "@/lib/queries";

/** What the user is in this project. null while it isn't known. */
export function useProjectRole(projectId: string): ReturnType<typeof projectRole> | null {
    const { data: me } = useCurrentUser();
    const { data: collaborators } = useCollaborators(projectId);
    const owner = useProjectSummary(projectId, null).data?.summary.project.owner.id;
    return owner ? projectRole(owner, me?.id, collaborators) : null;
}
