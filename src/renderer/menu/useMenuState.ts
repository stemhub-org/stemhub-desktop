import { useEffect, useState } from "react";
import type { MenuBridge, MenuState } from "../../shared/menu";

declare global {
    interface Window {
        /** Only in the menu's page (src/preload/menu.ts). */
        menu: MenuBridge;
    }
}

/** What the menu shows, as the app core tells it. */
export function useMenuState(): MenuState | null {
    const [state, setState] = useState<MenuState | null>(null);
    useEffect(() => {
        let isStopped = false;
        const stop = window.menu.onChange(setState);
        void window.menu.read().then((current) => {
            if (!isStopped) setState(current);
        });
        return () => {
            isStopped = true;
            stop();
        };
    }, []);
    return state;
}
