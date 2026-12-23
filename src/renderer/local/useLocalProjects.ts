import { useEffect, useState } from "react";
import type { LocalProjects } from "../../shared/projects";

/** What the others did comes by itself while the home stays open. */
const REFRESH_MS = 60_000;

/** The projects on this computer, as the app core tells them. null while it isn't ready. */
export function useLocalProjects(): LocalProjects | null {
    const [projects, setProjects] = useState<LocalProjects | null>(null);

    useEffect(() => {
        let isStopped = false;
        let isReading = false;
        let isAskedAgain = false;
        // One at a time, or an older answer could come last.
        const read = async () => {
            isAskedAgain = true;
            if (isReading) return;
            isReading = true;
            while (isAskedAgain && !isStopped) {
                isAskedAgain = false;
                const next = await window.stemhub.projects.read().catch(() => null);
                if (!isStopped && next !== null) setProjects(next);
            }
            isReading = false;
        };
        const stop = window.stemhub.projects.onChange(() => void read());
        void read();
        return () => {
            isStopped = true;
            stop();
        };
    }, []);

    useEffect(() => {
        const { refresh } = window.stemhub.projects;
        refresh();
        window.addEventListener("focus", refresh);
        const timer = setInterval(() => {
            if (!document.hidden) refresh();
        }, REFRESH_MS);
        return () => {
            window.removeEventListener("focus", refresh);
            clearInterval(timer);
        };
    }, []);
    return projects;
}
