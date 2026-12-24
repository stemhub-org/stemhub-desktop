import { useEffect, useState } from "react";
import type { AutoSaveStatus } from "../../shared/bridge";

/** What auto-save does, as the app core tells it. null while it isn't known. */
export function useAutoSave(): AutoSaveStatus | null {
    const [status, setStatus] = useState<AutoSaveStatus | null>(null);
    useEffect(() => {
        let isAnswered = false;
        const stop = window.stemhub.frame.onAutoSave((next) => {
            isAnswered = true;
            setStatus(next);
        });
        void window.stemhub.frame.autoSave().then((current) => {
            // What came meanwhile is newer.
            if (!isAnswered) setStatus(current);
        });
        return () => {
            isAnswered = true;
            stop();
        };
    }, []);
    return status;
}
