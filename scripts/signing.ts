// How the macOS app is signed (electron-builder.config.ts), with the names electron-builder reads.
type Env = Record<string, string | undefined>;

const CERTIFICATE = ["CSC_LINK", "CSC_NAME"];
/** For Apple to check the app (notarization). */
const APPLE_ACCOUNT = ["APPLE_ID", "APPLE_APP_SPECIFIC_PASSWORD", "APPLE_TEAM_ID"];

/** GitHub gives "" for a secret that doesn't exist, which electron-builder takes for a certificate's path. */
export const emptySettings = (env: Env): string[] => ["CSC_KEY_PASSWORD", ...CERTIFICATE, ...APPLE_ACCOUNT].filter((name) => env[name] === "");

export const isMacSigned = (env: Env): boolean => CERTIFICATE.some((name) => env[name]);

export function macSigning(env: Env) {
    // Apple silicon doesn't run an app that isn't at least sealed. macOS warns whoever downloads it.
    if (!isMacSigned(env)) return { identity: "-", hardenedRuntime: false, notarize: false };
    // electron-builder would go on without, and macOS block the app all the same.
    const missing = APPLE_ACCOUNT.filter((name) => !env[name]);
    if (missing.length > 0) throw new Error(`The macOS app has a certificate, but Apple can't check it without ${missing.join(", ")}`);
    return { forceCodeSigning: true, hardenedRuntime: true, notarize: true };
}
