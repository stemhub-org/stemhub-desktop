import { useEffect, useState } from "react";
import type { AppSettings } from "../shared/settings";

/** The app's settings on this computer. null while they aren't known. */
export function useSettings(): AppSettings | null {
    const [settings, setSettings] = useState<AppSettings | null>(null);
    useEffect(() => {
        const stop = window.stemhub.settings.onChange(setSettings);
        // What came meanwhile is newer.
        void window.stemhub.settings.read().then((read) => setSettings((now) => now ?? read));
        return stop;
    }, []);
    return settings;
}
