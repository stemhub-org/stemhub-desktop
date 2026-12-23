// The installers: a .dmg for macOS, an .exe for Windows (npm run package).
import type { Configuration } from "electron-builder";
import { emptySettings, macSigning } from "./scripts/signing";
import { APP_ID, LINK_SCHEME } from "./src/shared/appId";

// Before electron-builder reads them.
for (const name of emptySettings(process.env)) delete process.env[name];

const config: Configuration = {
    appId: APP_ID,
    productName: "StemHub",
    copyright: "StemHub",
    directories: { output: "dist", buildResources: "build" },
    // The build has everything it needs in out/ (electron.vite.config.ts).
    files: ["out/**", "resources/**", "package.json", "!node_modules/**"],
    npmRebuild: false,
    // What an installed app doesn't need, and another program could use to run its own code as StemHub.
    electronFuses: {
        runAsNode: false,
        enableNodeOptionsEnvironmentVariable: false,
        enableNodeCliInspectArguments: false,
        enableEmbeddedAsarIntegrityValidation: true,
        onlyLoadAppFromAsar: true,
        // The pages come from app:// (src/main/routes.ts), never from files.
        grantFileProtocolExtraPrivileges: false,
    },
    // Only macOS reads it here. On Windows, the app does it itself (src/main/links.ts).
    protocols: { name: "StemHub", schemes: [LINK_SCHEME] },
    mac: {
        category: "public.app-category.music",
        icon: "build/icon-mac.png",
        // One download for Intel and Apple silicon.
        target: { target: "dmg", arch: "universal" },
        ...macSigning(process.env),
        entitlements: "build/entitlements.mac.plist",
        entitlementsInherit: "build/entitlements.mac.plist",
        // What macOS says when it asks the user to let the app read these folders.
        extendInfo: Object.fromEntries(
            ["DocumentsFolder", "DesktopFolder", "DownloadsFolder", "RemovableVolumes", "NetworkVolumes"].map((place) => [
                `NS${place}UsageDescription`,
                "StemHub saves the music projects you keep here, with their samples.",
            ]),
        ),
    },
    dmg: { artifactName: "StemHub-${version}.${ext}" },
    win: { icon: "build/icon-win.png", target: { target: "nsis", arch: "x64" } },
    // For the user only, so that no administrator is needed.
    nsis: { artifactName: "StemHub-Setup-${version}.${ext}", oneClick: true, perMachine: false, include: "build/installer.nsh" },
    publish: null,
};

export default config;
