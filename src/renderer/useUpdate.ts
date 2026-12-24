import { useEffect, useState } from "react";
import type { AppUpdate } from "../shared/updates";

/** The newer version of the app, once one is known. */
export function useUpdate(): AppUpdate | null {
    const [update, setUpdate] = useState<AppUpdate | null>(null);
    useEffect(() => {
        const stop = window.stemhub.updates.onChange(setUpdate);
        // What came meanwhile is newer.
        void window.stemhub.updates.read().then((read) => setUpdate((now) => now ?? read));
        return stop;
    }, []);
    return update;
}
