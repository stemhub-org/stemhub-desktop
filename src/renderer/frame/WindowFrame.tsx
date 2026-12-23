// What the app's window has around every page: its title bar, which also moves the window.
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { useTheme } from "next-themes";
import { useLocation } from "react-router";
import { isSignInPath, modeOf } from "../modes";
import { AccountButton } from "./AccountButton";
import { AutoSave } from "./AutoSavePanel";
import { ModeSwitch } from "./ModeSwitch";
import "./frame.css";

export function WindowFrame({ children }: { children: ReactNode }) {
    const { pathname } = useLocation();
    const scroller = useRef<HTMLDivElement>(null);
    useWindowTheme();
    useLayoutEffect(() => {
        scroller.current!.scrollTop = 0;
    }, [pathname]);

    return (
        <div className="flex h-screen flex-col bg-background text-foreground">
            <header className="title-bar relative z-10 shrink-0 border-b border-line select-none">
                {/* signed out, there is nothing to switch to */}
                {!isSignInPath(pathname) && (
                    <>
                        <span />
                        <ModeSwitch />
                        <div className="flex items-center justify-end gap-3">
                            <AutoSave />
                            {/* the website's own bar has the account */}
                            {modeOf(pathname) === "local" && <AccountButton />}
                        </div>
                    </>
                )}
            </header>
            <div className="window-page min-h-0 flex-1 overflow-hidden">
                <div ref={scroller} className="h-full overflow-y-auto">
                    {children}
                </div>
            </div>
        </div>
    );
}

/** The system draws the window's buttons in the theme of the page. */
function useWindowTheme(): void {
    const { forcedTheme, resolvedTheme } = useTheme();
    const theme = forcedTheme ?? resolvedTheme;
    useEffect(() => {
        if (theme) window.stemhub.frame.showTheme(theme === "dark");
    }, [theme]);
}
