import { useEffect, useRef } from "react";

/** What the others did comes by itself while the page stays open. */
const REFRESH_MS = 60_000;

/** Asks for what is new when the window or the network comes back, and regularly while it is in view. */
export function useWhileShown(refresh: () => void): void {
    const latest = useRef(refresh);
    useEffect(() => {
        latest.current = refresh;
    });
    useEffect(() => {
        const run = () => latest.current();
        window.addEventListener("focus", run);
        window.addEventListener("online", run);
        const timer = setInterval(() => {
            if (!document.hidden) run();
        }, REFRESH_MS);
        return () => {
            window.removeEventListener("focus", run);
            window.removeEventListener("online", run);
            clearInterval(timer);
        };
    }, []);
}
