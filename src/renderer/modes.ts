// The app's two modes: Local, the projects on this computer, and Web, the website's pages.

export type Mode = "local" | "web";

export const HOMES: Record<Mode, string> = { local: "/local", web: "/dashboard" };

/** Local: the app on this computer. Web: the account. */
export const SETTINGS_PATHS: Record<Mode, string> = { local: `${HOMES.local}/settings`, web: "/dashboard/settings" };

/** The first launch, once signed in. */
export const SETUP_PATHS = { projects: `${HOMES.local}/setup`, afterSave: `${HOMES.local}/setup/after-save` };

/** 1: signing in. */
export type SetupStep = 1 | 2 | 3;

/** The step a page of the first launch is. null: another page. */
export const setupStepOf = (pathname: string): SetupStep | null => (pathname === SETUP_PATHS.projects ? 2 : pathname === SETUP_PATHS.afterSave ? 3 : null);

/** A project's own page, on this computer. */
export const projectPath = (projectId: string) => `${HOMES.local}/projects/${projectId}`;

const FOLDERS: Record<Mode, readonly string[]> = { local: ["/local"], web: ["/dashboard", "/projects", "/admin"] };
const SIGN_IN_PATHS = ["/login", "/register", "/forgot-password"];

export const isSignInPath = (pathname: string) => SIGN_IN_PATHS.includes(pathname);

const isIn = (folders: readonly string[], pathname: string) => folders.some((folder) => pathname === folder || pathname.startsWith(`${folder}/`));

/** null: an address that only leads to another one, as "/". */
export function modeOf(pathname: string): Mode | null {
    if (isIn(FOLDERS.local, pathname)) return "local";
    return isIn(FOLDERS.web, pathname) ? "web" : null;
}
