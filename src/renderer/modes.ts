// The app's two modes: Local, the projects on this computer, and Web, the website's pages.

export type Mode = "local" | "web";

export const HOMES: Record<Mode, string> = { local: "/local", web: "/dashboard" };

/** Local: the app on this computer. Web: the account. */
export const SETTINGS_PATHS: Record<Mode, string> = { local: `${HOMES.local}/settings`, web: "/dashboard/settings" };

/** A project's own page, on this computer. */
export const projectPath = (projectId: string) => `${HOMES.local}/projects/${projectId}`;

const FOLDERS: Record<Mode, readonly string[]> = { local: ["/local"], web: ["/dashboard", "/projects", "/admin"] };
const SIGN_IN_PATHS = ["/login", "/register"];

export const isSignInPath = (pathname: string) => SIGN_IN_PATHS.includes(pathname);

const isIn = (folders: readonly string[], pathname: string) => folders.some((folder) => pathname === folder || pathname.startsWith(`${folder}/`));

/** null: an address that only leads to another one, as "/". */
export function modeOf(pathname: string): Mode | null {
    if (isIn(FOLDERS.local, pathname)) return "local";
    return isIn(FOLDERS.web, pathname) ? "web" : null;
}
