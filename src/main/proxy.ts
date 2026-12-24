// The proxy of a school or a company: the pages use the system's by themselves, Node doesn't.
import { setGlobalProxyFromEnv } from "node:http";

/** It changes with the network the computer is on. */
export const PROXY_CHECK_MS = 60_000;

const SCHEMES: Readonly<Record<string, string>> = { PROXY: "http", HTTP: "http", HTTPS: "https" };

/** The address in the system's answer, such as "PROXY proxy.school:3128; DIRECT". null: none, or one Node can't use. */
export function proxyIn(answer: string): string | null {
    for (const choice of answer.split(";")) {
        const [kind = "", address = ""] = choice.trim().split(/\s+/);
        if (kind.toUpperCase() === "DIRECT") return null;
        const scheme = SCHEMES[kind.toUpperCase()];
        if (scheme && address && URL.canParse(`${scheme}://${address}`)) return `${scheme}://${address}`;
    }
    return null;
}

/** Makes `fetch` go through the proxy the system gives for `url`. `resolve` is Electron's session.resolveProxy. */
export function followSystemProxy(url: string, resolve: (url: string) => Promise<string>): { check(): Promise<void>; stop(): void } {
    let used: string | null = null;
    let restore: () => void = () => undefined;
    const use = (proxy: string | null) => {
        if (proxy === used) return;
        restore();
        // In case the new one is refused.
        restore = () => undefined;
        used = null;
        if (proxy !== null) restore = setGlobalProxyFromEnv({ HTTP_PROXY: proxy, HTTPS_PROXY: proxy });
        used = proxy;
    };
    const check = async () => {
        try {
            use(proxyIn(await resolve(url)));
        } catch (error) {
            console.error("Couldn't read the computer's proxy:", error);
        }
    };
    void check();
    const timer = setInterval(() => void check(), PROXY_CHECK_MS);
    timer.unref?.();
    return {
        check,
        stop() {
            clearInterval(timer);
            use(null);
        },
    };
}
