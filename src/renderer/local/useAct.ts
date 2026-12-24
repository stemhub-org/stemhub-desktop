import { useCallback } from "react";
import { useToast } from "@/components/ToastProvider";
import type { ProjectAction } from "../../shared/projects";

/** The app core gave no answer. */
export const PROBLEM = "Un problème est survenu. Réessaie.";

export type Act = (action: ProjectAction) => Promise<void>;

/** Asks the app core. Gives why it couldn't be done, or null. */
export const ask = (action: ProjectAction): Promise<string | null> => window.stemhub.projects.act(action).catch(() => PROBLEM);

/** Asks the app core, and shows why it couldn't be done. */
export function useAct(): Act {
    const { error: show } = useToast();
    return useCallback(
        async (action) => {
            const problem = await ask(action);
            if (problem !== null) show(problem);
        },
        [show],
    );
}
