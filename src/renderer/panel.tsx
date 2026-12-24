// The page of a small window (src/main/panelWindow.ts): one component, without the website's pages.
import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "next-themes";
import "./styles.css";
import "./studio";
import "./panel.css";

export function showPanel(panel: ReactNode): void {
    createRoot(document.getElementById("root")!).render(
        <StrictMode>
            {/* The theme picked in the main window, which has the same storage. */}
            <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange scriptProps={{ type: "application/json" }}>
                <div className="studio">{panel}</div>
            </ThemeProvider>
        </StrictMode>,
    );
}
