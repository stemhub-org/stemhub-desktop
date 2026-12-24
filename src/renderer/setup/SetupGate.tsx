import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { HOMES, setupStepOf, SETUP_PATHS } from "../modes";
import { useSettings } from "../useSettings";

/** Leads through the first launch before the app's own pages, and only then. */
export function SetupGate({ children }: { children: ReactNode }) {
    const settings = useSettings();
    const isSettingUp = setupStepOf(useLocation().pathname) !== null;
    if (settings === null) return null;
    if (settings.isSetUp && isSettingUp) return <Navigate to={HOMES.local} replace />;
    if (!settings.isSetUp && !isSettingUp) return <Navigate to={SETUP_PATHS.projects} replace />;
    return children;
}
