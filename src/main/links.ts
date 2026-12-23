// The stemhub:// links, by which the website leads to the app. Anyone can write one, so
// each only does what is listed here.
import { resolve } from "node:path";
import { z } from "zod";

const SCHEME = "stemhub";

export type AppLink =
    /** The browser signed the user in (browserSignIn.ts). */
    | { kind: "sign_in"; code: string }
    | { kind: "project"; projectId: string };

/** null: not a link the app knows. */
export function readLink(link: string): AppLink | null {
    if (!link.startsWith(`${SCHEME}://`) || !URL.canParse(link)) return null;
    const { host, pathname, searchParams } = new URL(link);
    if (host === "sign-in" && (pathname === "" || pathname === "/")) {
        const code = searchParams.get("code") ?? "";
        return /^[\w.-]{1,2048}$/.test(code) ? { kind: "sign_in", code } : null;
    }
    const projectId = z.guid().safeParse(pathname.slice(1));
    return host === "projects" && projectId.success ? { kind: "project", projectId: projectId.data } : null;
}

/** The link the system started the app with, on Windows: one of its arguments. */
export const linkIn = (argv: readonly string[]): string | null => argv.find((argument) => argument.startsWith(`${SCHEME}://`)) ?? null;

interface Registrar {
    isPackaged: boolean;
    setAsDefaultProtocolClient(scheme: string, path?: string, args?: string[]): unknown;
}

/** Makes this app the one the system opens stemhub:// links with. */
export function registerLinks(app: Registrar, platform: NodeJS.Platform, executable: string, argv: readonly string[]): void {
    if (platform === "win32") {
        // After "--", nothing in a link can pass for one of the app's options.
        app.setAsDefaultProtocolClient(SCHEME, executable, [...(app.isPackaged ? [] : [resolve(argv[1] ?? ".")]), "--"]);
        return;
    }
    // On macOS, the installed app's Info.plist has the scheme too; while developing, there is none.
    if (app.isPackaged) app.setAsDefaultProtocolClient(SCHEME);
}
