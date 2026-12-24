// The new versions of the app, from its releases on GitHub. They download by themselves and install
// when the app quits, or when the user asks. On a Mac without Apple's certificate, macOS refuses
// that: the user is only told, and downloads them.
import { UPDATES_CHANNELS, type AppUpdate } from "../shared/updates";
import { isAppUrl } from "./routes";

export const UPDATE_CHECK_MS = 4 * 60 * 60_000;

/** electron-updater's autoUpdater. */
export interface Updater {
    autoDownload: boolean;
    autoInstallOnAppQuit: boolean;
    on(event: "update-available" | "update-downloaded", listener: (found: { version: string }) => void): unknown;
    on(event: "error", listener: (error: Error) => void): unknown;
    /** null when the app isn't an installed one. */
    checkForUpdates(): Promise<{ isUpdateAvailable: boolean; updateInfo?: { version: string }; downloadPromise?: Promise<unknown> | null } | null>;
    quitAndInstall(isSilent: boolean, isForceRunAfter: boolean): void;
}

interface UpdatesEvent {
    senderFrame: { url: string } | null;
}

export interface UpdatesOptions {
    ipc: {
        handle(channel: string, listener: (event: UpdatesEvent) => unknown): unknown;
        on(channel: string, listener: (event: UpdatesEvent) => void): unknown;
    };
    appOrigin: string;
    /** Sends to the app's window. */
    send(channel: string, update: AppUpdate | null): void;
    updater: Updater;
    /** On macOS: the system's own updater. It has to take the version once downloaded, and can refuse it. null elsewhere. */
    system: { on(event: "update-downloaded", listener: () => void): unknown } | null;
    /** false: the user has to download the new versions. */
    installsItself: boolean;
    onChange(): void;
    /** Ends what the app is saving. */
    close(): Promise<void>;
    relaunch(): void;
    openDownload(): void;
}

export interface Updates {
    /** null: none is known. */
    get(): AppUpdate | null;
    install(): void;
}

export function serveUpdates({ ipc, appOrigin, send, updater, system, installsItself, onChange, close, relaunch, openDownload }: UpdatesOptions): Updates {
    let update: AppUpdate | null = null;
    let isRestarting = false;
    let isInstalling = false;

    const found = ({ version }: { version: string }) => {
        update = { version, isReady: installsItself };
        send(UPDATES_CHANNELS.changed, update);
        onChange();
    };
    const check = async (): Promise<string | null> => {
        // Downloading another one deletes the one that is ready: it comes after the restart.
        if (update?.isReady) return null;
        try {
            const result = await updater.checkForUpdates();
            // Its failure is told by "error" too.
            result?.downloadPromise?.catch(() => undefined);
            if (!result) return "Seule l’app installée cherche les mises à jour.";
            if (!result.isUpdateAvailable) return "StemHub est à jour.";
            return update ? null : `StemHub ${result.updateInfo?.version ?? ""} se télécharge. Il s’affichera ici une fois prêt.`;
        } catch {
            return "Impossible de chercher une mise à jour. Vérifie ta connexion, puis réessaie.";
        }
    };
    const install = () => {
        if (!update || isRestarting) return;
        if (!update.isReady) return openDownload();
        isRestarting = true;
        // The installer stops an app that takes long to quit: nothing must be left to save.
        void close().then(() => {
            isInstalling = true;
            updater.quitAndInstall(true, true);
        });
    };

    updater.autoDownload = installsItself;
    updater.autoInstallOnAppQuit = installsItself;
    if (!installsItself) updater.on("update-available", found);
    else if (!system) updater.on("update-downloaded", found);
    else {
        let version = "";
        updater.on("update-downloaded", (downloaded) => {
            version = downloaded.version;
        });
        system.on("update-downloaded", () => found({ version }));
    }
    updater.on("error", (error) => {
        console.error("Couldn't update the app:", error);
        // Its saves are closed: only a new start makes versions again.
        if (isInstalling) relaunch();
    });

    const fromApp = ({ senderFrame }: UpdatesEvent) => senderFrame !== null && isAppUrl(senderFrame.url, appOrigin);
    ipc.handle(UPDATES_CHANNELS.read, (event) => (fromApp(event) ? update : null));
    ipc.handle(UPDATES_CHANNELS.check, async (event) => (fromApp(event) ? check() : null));
    ipc.on(UPDATES_CHANNELS.install, (event) => {
        if (fromApp(event)) install();
    });

    void check();
    setInterval(() => void check(), UPDATE_CHECK_MS).unref?.();
    return { get: () => update, install };
}
