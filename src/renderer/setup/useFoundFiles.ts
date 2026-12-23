import { useEffect, useState } from "react";
import type { FoundFile, LocalProjects } from "../../shared/projects";

/** The project files in the folders to follow, looked for again when something about them changed. null: not known yet. */
export function useFoundFiles(projects: LocalProjects | null): readonly FoundFile[] | null {
    const [found, setFound] = useState<readonly FoundFile[] | null>(null);
    const about = projects && JSON.stringify([projects.isChecked, projects.problem, projects.folders.map(({ path, isOn }) => [path, isOn]), projects.cards.map(({ id }) => id)]);
    useEffect(() => {
        if (about === null) return;
        let isOld = false;
        void window.stemhub.projects.found().catch(() => []).then((files) => {
            if (!isOld && files !== null) setFound(files);
        });
        return () => {
            isOld = true;
        };
    }, [about]);
    return found;
}
