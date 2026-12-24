import { useEffect, useRef } from "react";

/** For the element whose height its window takes, once it is there. */
export function useReportedHeight(isShown: boolean, report: (height: number) => void) {
    const element = useRef<HTMLDivElement>(null);
    const latest = useRef(report);
    useEffect(() => {
        latest.current = report;
    });
    useEffect(() => {
        const shown = element.current;
        if (!isShown || !shown) return;
        const observer = new ResizeObserver(() => latest.current(shown.offsetHeight));
        observer.observe(shown);
        return () => observer.disconnect();
    }, [isShown]);
    return element;
}
