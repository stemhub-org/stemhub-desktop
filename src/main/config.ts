// Addresses written into the app when it is built (mainDefine, renderer.config.ts).
export const API_URL = process.env.STEMHUB_API_URL!;
export const SITE_URL = process.env.STEMHUB_SITE_URL!;
/** With Apple's certificate. macOS lets no other app update itself. */
export const IS_MAC_SIGNED = process.env.STEMHUB_IS_MAC_SIGNED === "true";
