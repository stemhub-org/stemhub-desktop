// How the renderer reaches the web app's code, shared by the app build
// (electron.vite.config.ts) and the tests (vitest.config.mts).
import { resolve } from "node:path";
import { isMacSigned } from "./scripts/signing";

export const FRONTEND_DIR = resolve(__dirname, "stemhub/frontend");

/**
 * `@/…` is the frontend's own alias, so its files import each other unchanged.
 * Next.js is not in the app: its link and navigation modules are replaced by
 * adapters on React Router. So is the module that keeps the access token: the
 * app core has it. And the Google button: the app signs in through the browser.
 */
export const rendererAliases = [
    { find: /^@\/lib\/authToken$/, replacement: resolve(__dirname, "src/renderer/authToken.ts") },
    { find: /^@\/components\/GoogleSignIn$/, replacement: resolve(__dirname, "src/renderer/BrowserSignIn.tsx") },
    { find: /^@\//, replacement: `${FRONTEND_DIR}/` },
    { find: /^next\/link$/, replacement: resolve(__dirname, "src/renderer/next/link.tsx") },
    { find: /^next\/navigation$/, replacement: resolve(__dirname, "src/renderer/next/navigation.ts") },
];

/**
 * The frontend's files sit outside this package and would otherwise look for
 * their dependencies in frontend/node_modules: these always come from here,
 * so there is a single React.
 */
export const rendererDedupe = [
    "react",
    "react-dom",
    "@fontsource-variable/geist",
    "@fontsource/instrument-serif",
    "@tanstack/react-query",
    "@zxcvbn-ts/core",
    "@zxcvbn-ts/language-common",
    "@zxcvbn-ts/language-en",
    "framer-motion",
    "lenis",
    "lucide-react",
    "next-themes",
    "recharts",
];

type Env = Record<string, string | undefined>;
/** Of the build that goes in the installers (npm run package). */
const RELEASE = "release";

export function addresses(env: Env, mode: string): { api: string; site: string } {
    if (mode === RELEASE && !env.STEMHUB_API_URL) throw new Error("Set STEMHUB_API_URL: the installed app needs the address of the API.");
    const found = { api: env.STEMHUB_API_URL || "http://localhost:8000", site: env.STEMHUB_SITE_URL || "https://stemhub.fr" };
    if (mode === RELEASE) {
        checkEncrypted("STEMHUB_API_URL", found.api);
        checkEncrypted("STEMHUB_SITE_URL", found.site);
    }
    return found;
}

/** The session goes through both. Only a server on this computer can do without, to try an installer. */
function checkEncrypted(name: string, address: string): void {
    const url = URL.canParse(address) ? new URL(address) : null;
    if (url?.protocol !== "https:" && !(url?.protocol === "http:" && url.hostname === "localhost")) throw new Error(`${name} must start with https://`);
}

/** The same addresses for the app core, filled in at build time too, and whether it can update itself on macOS. */
export function mainDefine(env: Env, mode: string): Record<string, string> {
    const { api, site } = addresses(env, mode);
    return {
        "process.env.STEMHUB_API_URL": JSON.stringify(api),
        "process.env.STEMHUB_SITE_URL": JSON.stringify(site),
        "process.env.STEMHUB_IS_MAC_SIGNED": JSON.stringify(String(isMacSigned(env))),
    };
}

/** The NEXT_PUBLIC_ settings the frontend reads, filled in at build time. */
export function rendererDefine(env: Env, mode: string): Record<string, string> {
    const { api, site } = addresses(env, mode);
    return {
        "process.env.NEXT_PUBLIC_API_URL": JSON.stringify(api),
        "process.env.NEXT_PUBLIC_SITE_URL": JSON.stringify(site),
        "process.env.NEXT_PUBLIC_PLATFORM": JSON.stringify("desktop"),
    };
}
