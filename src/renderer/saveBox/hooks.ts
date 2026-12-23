import { useEffect, useRef, useState } from "react";
import type { SaveBoxBridge, SavedVersion } from "../../shared/saveBox";

declare global {
    interface Window {
        /** Only in the corner box's page (src/preload/saveBox.ts). */
        saveBox: SaveBoxBridge;
    }
}

/** The version the box is about, as the app core tells it. */
export function useSavedVersion(): SavedVersion | null {
    const [version, setVersion] = useState<SavedVersion | null>(null);
    useEffect(() => {
        let isStopped = false;
        const stop = window.saveBox.onShow(setVersion);
        void window.saveBox.read().then((current) => {
            if (!isStopped) setVersion(current);
        });
        return () => {
            isStopped = true;
            stop();
        };
    }, []);
    return version;
}

/** For the element whose height the window takes, once it is there. */
export function useReportedHeight(isShown: boolean) {
    const element = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const shown = element.current;
        if (!isShown || !shown) return;
        const observer = new ResizeObserver(() => window.saveBox.resize(shown.offsetHeight));
        observer.observe(shown);
        return () => observer.disconnect();
    }, [isShown]);
    return element;
}
