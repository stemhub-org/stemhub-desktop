import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "next-themes";
import { SaveBox } from "./SaveBox";
import "../styles.css";
import "./saveBox.css";

createRoot(document.getElementById("root")!).render(
    <StrictMode>
        {/* The theme picked in the main window, which has the same storage. */}
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange scriptProps={{ type: "application/json" }}>
            <SaveBox />
        </ThemeProvider>
    </StrictMode>,
);
