// Stands in for "next/navigation" in the app (see renderer.config.ts): the
// hooks the frontend uses, on top of React Router.
import { useMemo } from "react";
import { useLocation, useNavigate, useSearchParams as useRouterSearchParams } from "react-router";
import { HOMES, isSignInPath } from "../modes";

interface NavigateOptions {
    /** Next.js scrolls to the top after a navigation unless this is false. */
    scroll?: boolean;
}

export interface AppRouterInstance {
    push(href: string, options?: NavigateOptions): void;
    replace(href: string, options?: NavigateOptions): void;
    back(): void;
    forward(): void;
    /** Re-renders server components in Next.js; the app has none. */
    refresh(): void;
    prefetch(href: string): void;
}

export function useRouter(): AppRouterInstance {
    const navigate = useNavigate();
    const isSigningIn = isSignInPath(useLocation().pathname);
    return useMemo(
        () => ({
            push: (href, options) => {
                // the website opens its own home once signed in
                navigate(isSigningIn && href === HOMES.web ? HOMES.local : href);
                if (options?.scroll !== false) window.scrollTo(0, 0);
            },
            replace: (href, options) => {
                navigate(href, { replace: true, preventScrollReset: options?.scroll === false });
            },
            back: () => navigate(-1),
            forward: () => navigate(1),
            refresh: () => {},
            prefetch: () => {},
        }),
        [navigate, isSigningIn],
    );
}

export function usePathname(): string {
    return useLocation().pathname;
}

/** Read-only, as in Next.js: pages change the query with router.push/replace. */
export function useSearchParams(): URLSearchParams {
    return useRouterSearchParams()[0];
}
