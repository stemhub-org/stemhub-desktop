// Where the app's URLs lead: a file of the built renderer, or the website.
import { extname, join, normalize, sep } from "node:path";

/**
 * The built app is served from app://stemhub, a secure origin of its own:
 * the renderer's routes are real paths (/dashboard, /projects?id=…), so the
 * frontend's own redirects (window.location.href = "/login") work as on the web.
 */
export const APP_SCHEME = "app";
export const APP_ORIGIN = `${APP_SCHEME}://stemhub`;

/**
 * The file of the built renderer (in `rootDir`) to serve for an app:// URL.
 * A path without an extension is a route of the app: index.html, and React
 * Router shows the page. Paths escaping `rootDir` get index.html too.
 */
export function rendererFile(url: string, rootDir: string): string {
    const { pathname } = new URL(url);
    const index = join(rootDir, "index.html");
    if (!extname(pathname)) return index;
    const file = normalize(join(rootDir, decodeURIComponent(pathname)));
    return file.startsWith(normalize(rootDir) + sep) ? file : index;
}

/**
 * Where a link the renderer opens in a new window, or navigates away to,
 * should go: the browser for web URLs, the website for the app's paths, and
 * nowhere (null) for anything else (file:, javascript:, …).
 */
export function browserUrl(url: string, appOrigin: string, siteUrl: string): string | null {
    let target: URL;
    try {
        target = new URL(url);
    } catch {
        return null;
    }
    // compared as text: URLs of non-web schemes (app:, file:, mailto:) all have the origin "null"
    if (url === appOrigin || url.startsWith(`${appOrigin}/`)) {
        return new URL(target.pathname + target.search + target.hash, siteUrl).toString();
    }
    return target.protocol === "https:" || target.protocol === "http:" || target.protocol === "mailto:" ? target.toString() : null;
}
