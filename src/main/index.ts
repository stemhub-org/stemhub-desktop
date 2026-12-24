import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { autoUpdater } from "electron-updater";
import { app, autoUpdater as systemUpdater, BrowserWindow, dialog, ipcMain, net, powerMonitor, protocol, safeStorage, screen, session as electronSession, shell, type OpenDialogOptions, type Tray } from "electron";
import { exchangeCode } from "./api/signIn";
import { BrowserSignIn, serveBrowserSignIn } from "./browserSignIn";
import { trustSystemCertificates } from "./certificates";
import { API_URL, IS_MAC_SIGNED, SITE_URL } from "./config";
import { openCore, type Core } from "./core";
import { leaveDiskImage } from "./diskImage";
import { APP_ID, RELEASES } from "../shared/appId";
import { OPEN_PAGE_CHANNEL, type AutoSaveStatus } from "../shared/bridge";
import type { MenuTarget } from "../shared/menu";
import { createIcon, keepLastSave, MENU_WIDTH, menuBounds, openAtLogin, PAUSE_MS, serveMenu, type LastSaveKeeper, type Menu } from "./menu";
import { applicationFolders } from "./files/applications";
import { documentsFolder, foldersThere } from "./files/systemFolders";
import { linkIn, readLink, registerLinks } from "./links";
import { keepLog } from "./log";
import { openPanelWindow } from "./panelWindow";
import { pluginRecordFile } from "./pluginRecord";
import { followSystemProxy } from "./proxy";
import { serveProjects, type Dialogs, type ServedProjects } from "./projects";
import { APP_ORIGIN, APP_SCHEME, browserUrl, CONTENT_SECURITY_POLICY, isAppUrl, rendererFile } from "./routes";
import { BOX_WIDTH, boxBounds, serveSaveBox, type SaveBox } from "./saveBox";
import { Session } from "./session";
import { Preferences, serveSettings } from "./settings";
import { serveSession } from "./sessionIpc";
import { serveUpdates, type Updates } from "./updates";
import { BUTTONS_HEIGHT, frameOptions, serveWindowFrame, type WindowFrame } from "./windowFrame";

// Set by electron-vite while developing: the renderer comes from its dev server.
// Never read once installed: that page is given the session.
const DEV_RENDERER_URL = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL;
const RENDERER_DIR = join(__dirname, "../renderer");
const PICTURES_DIR = join(__dirname, "../../resources");
const PAGES_ORIGIN = DEV_RENDERER_URL ? new URL(DEV_RENDERER_URL).origin : APP_ORIGIN;

// Whatever name the app is installed under: on macOS, "StemHub" would be the plugin's own folder,
// which has a working-copies.json too.
if (!app.commandLine.hasSwitch("user-data-dir")) app.setPath("userData", join(app.getPath("appData"), "stemhub-desktop"));

// Windows: as the shortcut the installer made, or the taskbar would show two apps.
if (app.isPackaged) app.setAppUserModelId(APP_ID);

// Before the app is ready: app:// behaves like https (storage, fetch, CORS).
protocol.registerSchemesAsPrivileged([
    { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

const LOG_FILE = join(app.getPath("userData"), "logs", "stemhub.log");
const LOGIN = openAtLogin(app, process.platform, process.argv);

/** The app's window, when it is open. The corner box and the menu have their own. */
let mainWindow: BrowserWindow | null = null;
/** Kept here: it would go away once nothing holds it. */
let icon: Tray | null = null;
/** The link that started the app, or came before it was ready. */
let firstLink = linkIn(process.argv);
/** null until the app is ready. */
let openLink: ((link: string) => void) | null = null;

function createWindow(path = "/"): void {
    const window = new BrowserWindow({
        width: 1280,
        height: 820,
        minWidth: 960,
        minHeight: 640,
        title: "StemHub",
        ...frameOptions(process.platform),
        show: false,
        autoHideMenuBar: true,
        webPreferences: {
            preload: join(__dirname, "../preload/index.js"),
            contextIsolation: true,
            sandbox: true,
            nodeIntegration: false,
        },
    });
    mainWindow = window;
    window.on("closed", () => {
        mainWindow = null;
    });
    window.once("ready-to-show", () => window.show());

    const openInBrowser = (url: string) => {
        const target = browserUrl(url, PAGES_ORIGIN, SITE_URL);
        if (target) void shell.openExternal(target);
    };

    // new windows (target="_blank", window.open) open in the browser
    window.webContents.setWindowOpenHandler(({ url }) => {
        openInBrowser(url);
        return { action: "deny" };
    });
    // so does leaving the app; reloads inside it (e.g. to /login) stay
    window.webContents.on("will-navigate", (event, url) => {
        if (isAppUrl(url, PAGES_ORIGIN)) return;
        event.preventDefault();
        openInBrowser(url);
    });

    loadPage(window, path);
}

function loadPage(window: BrowserWindow, path: string): void {
    // Also refused when another page is asked for before this one is there.
    window.loadURL(PAGES_ORIGIN + path).catch((error: unknown) => console.error("Couldn't open a page:", error));
}

/** The session kept by the app core, open to the app's own pages. */
function openSession(): Session {
    const session = new Session({
        file: join(app.getPath("userData"), "session"),
        cipher: {
            isAvailable: () => safeStorage.isEncryptionAvailable(),
            encrypt: (text) => safeStorage.encryptString(text),
            decrypt: (data) => safeStorage.decryptString(data),
        },
    });
    serveSession({
        ipc: ipcMain,
        session,
        appOrigin: PAGES_ORIGIN,
        broadcast: (channel, ...args) => mainWindow?.webContents.send(channel, ...args),
    });
    return session;
}

/** What a stemhub:// link does. Any other only shows the app. */
function serveLinks(session: Session): (link: string) => void {
    const signIn = new BrowserSignIn({
        session,
        siteUrl: SITE_URL,
        open: (url) => shell.openExternal(url),
        exchange: (code, verifier) => exchangeCode({ baseUrl: API_URL, appVersion: app.getVersion() }, code, verifier),
    });
    serveBrowserSignIn({ ipc: ipcMain, appOrigin: PAGES_ORIGIN, signIn });
    return (link) => {
        const target = readLink(link);
        if (target?.kind !== "sign_in") return showWindow(target ? pathOf({ page: "project", projectId: target.projectId }) : undefined);
        // A window opened before the end would ask for its page signed out.
        if (mainWindow) showWindow();
        void signIn.finish(target.code).then(({ isSignedIn, problem }) => {
            showWindow(isSignedIn ? "/" : undefined);
            if (problem && mainWindow) void dialog.showMessageBox(mainWindow, { type: "warning", message: "La connexion n’est pas terminée", detail: problem });
        });
    };
}

/** The window's own title bar. */
function openFrame(autoSave: () => AutoSaveStatus | null, pause: (isPaused: boolean) => void): WindowFrame {
    return serveWindowFrame({
        ipc: ipcMain,
        appOrigin: PAGES_ORIGIN,
        send: (channel, ...args) => mainWindow?.webContents.send(channel, ...args),
        paint: (colors) => {
            mainWindow?.setBackgroundColor(colors.color);
            // macOS draws its buttons itself.
            if (process.platform !== "darwin") mainWindow?.setTitleBarOverlay({ ...colors, height: BUTTONS_HEIGHT });
        },
        autoSave,
        pause,
    });
}

/** What the user chooses in the system's own window. */
async function choose(title: string, more: OpenDialogOptions): Promise<string | null> {
    // macOS has no title there, but shows a message.
    const options = { ...more, title, message: title };
    const { filePaths } = await (mainWindow ? dialog.showOpenDialog(mainWindow, options) : dialog.showOpenDialog(options));
    return filePaths[0] ?? null;
}

const DIALOGS: Dialogs = {
    chooseFolder: (purpose) =>
        purpose === "projects"
            ? choose("Choisis le dossier où sont tes projets", { buttonLabel: "Ajouter", properties: ["openDirectory"] })
            : choose("Choisis où restaurer la version", { buttonLabel: "Choisir", properties: ["openDirectory", "createDirectory"] }),
    chooseFile: ({ extensions, dawName }) => choose("Retrouve le fichier projet", { properties: ["openFile"], filters: [{ name: dawName, extensions: [...extensions] }] }),
};

/** The Local pages. */
const openProjects = (projects: () => Core["projects"] | null): ServedProjects =>
    serveProjects({
        ipc: ipcMain,
        appOrigin: PAGES_ORIGIN,
        send: (channel) => mainWindow?.webContents.send(channel),
        projects,
        dialogs: DIALOGS,
        openPath: (file) => shell.openPath(file),
    });

const preloadOf = (page: string) => join(__dirname, `../preload/${page}.js`);

/** undefined: the page it is on. */
function pathOf(target: MenuTarget): string | undefined {
    if (target.page === "project") return `/local/projects/${target.projectId}`;
    if (target.page === "restore") return `/local/projects/${target.projectId}?version=${target.versionId}&restore=version`;
    return target.page === "settings" ? "/local/settings" : undefined;
}

/** In the corner of the screen the user is on. */
const openBoxWindow = (onClosed: () => void) =>
    openPanelWindow({
        url: `${PAGES_ORIGIN}/save-box.html`,
        preload: preloadOf("saveBox"),
        width: BOX_WIDTH,
        place: boxBounds,
        near: screen.getCursorScreenPoint(),
        hasShadow: false,
        isMenu: false,
        onClosed,
    });

/** Next to its icon. */
function openMenuWindow(icon: Tray, onClosed: () => void) {
    const bounds = icon.getBounds();
    // Windows can hide the icon with others, without telling where.
    const place = bounds.width > 0 ? bounds : { ...screen.getCursorScreenPoint(), width: 0, height: 0 };
    return openPanelWindow({
        url: `${PAGES_ORIGIN}/menu.html`,
        preload: preloadOf("menu"),
        width: MENU_WIDTH,
        place: (workArea, height) => menuBounds(place, workArea, height),
        near: { x: place.x, y: place.y },
        hasShadow: true,
        isMenu: true,
        onClosed,
    });
}

/** Saves left by the last run start going out at once. */
function startCore(session: Session): void {
    let box: SaveBox | null = null;
    let menu: Menu | null = null;
    let lastSave: LastSaveKeeper | null = null;
    let opened: Core | null = null;
    const frame = openFrame(
        () => opened && { pausedUntil: opened.autoSave.pausedUntil },
        (isPaused) => opened?.autoSave.pause(isPaused ? Date.now() + PAUSE_MS : null),
    );
    const preferences = new Preferences(join(app.getPath("userData"), "settings.json"));
    // Chosen in the menu too.
    const login = {
        ...LOGIN,
        set(isOn: boolean) {
            LOGIN.set(isOn);
            settings.refresh();
            menu?.refresh();
        },
    };
    const settings = serveSettings({ ipc: ipcMain, appOrigin: PAGES_ORIGIN, send: (channel, now) => mainWindow?.webContents.send(channel, now), preferences, login, appVersion: app.getVersion(), onSetUp: () => opened?.wake(), showLog: () => shell.showItemInFolder(LOG_FILE) });
    const projects = openProjects(() => opened?.projects ?? null);
    // Even if the rest fails to start: with no window open, it is the only way to the app.
    const shown = createIcon({ folder: PICTURES_DIR, onClick: () => (menu ? menu.toggle() : showWindow()), openApp: () => showWindow(), quit: () => app.quit() });
    icon = shown;
    const opening = openCore({
        session,
        apiUrl: API_URL,
        appVersion: app.getVersion(),
        appData: app.getPath("userData"),
        documents: documentsFolder(app),
        home: app.getPath("home"),
        applications: applicationFolders(process.platform, app.getPath("home"), process.env),
        pluginRecord: pluginRecordFile(process.platform, app.getPath("appData"), process.env),
        isSetUp: () => preferences.isSetUp,
        sharedFolders: () => foldersThere(app, ["desktop", "downloads", "music"]),
        onChange: () => {
            menu?.refresh();
            frame.refresh();
            projects.changed();
        },
        onAutoSaved: (saved) => {
            lastSave?.saved(saved);
            box?.saved(saved);
        },
        onAutoSaving: (saving) => box?.saving(saving),
        onNotAutoSaved: (versionId, problem) => box?.notSaved(versionId, problem),
        onDescribed: (versionId, message) => lastSave?.described(versionId, message),
        onSent: (sent) => {
            lastSave?.sent(sent);
            box?.sent(sent);
        },
    });
    const updates = openUpdates(closeBeforeQuitting(opening), () => menu?.refresh());
    opening
        .then((core) => {
            powerMonitor.on("resume", core.wake);
            opened = core;
            frame.refresh();
            projects.changed();
            const last = keepLastSave(core.nameOf, () => menu?.refresh());
            lastSave = last;
            box = serveSaveBox({ ipc: ipcMain, appOrigin: PAGES_ORIGIN, core, openWindow: openBoxWindow, afterSave: () => preferences.afterSave, isFirst: () => preferences.isFirstBox() });
            menu = serveMenu({
                ipc: ipcMain,
                appOrigin: PAGES_ORIGIN,
                core,
                lastSave: last,
                login,
                updates,
                isSignedIn: () => session.token !== null,
                openWindow: (onClosed) => openMenuWindow(shown, onClosed),
                openApp: (target) => showWindow(pathOf(target)),
                writeMessage: () => {
                    const version = last.get();
                    if (version) box?.ask(version);
                },
                quit: () => app.quit(),
            });
            session.onChange(() => {
                last.clear();
                box?.forget();
                menu?.forget();
            });
        })
        .catch((error: unknown) => console.error("Couldn't open the saves:", error));
}

/** A save being copied is finished first. Gives what does it before that. */
function closeBeforeQuitting(opening: Promise<Core>): () => Promise<void> {
    let isClosed = false;
    let closing: Promise<void> | null = null;
    const close = () =>
        (closing ??= opening
            .then((core) => core.close())
            .catch((error: unknown) => console.error("Couldn't close the saves:", error))
            .finally(() => {
                isClosed = true;
            }));
    app.on("will-quit", (event) => {
        if (isClosed) return;
        event.preventDefault();
        // Not at once: Electron ignores it while it still handles this event.
        void close().then(() => setImmediate(() => app.quit()));
    });
    return close;
}

/** The app's own new versions. */
function openUpdates(close: () => Promise<void>, onChange: () => void): Updates {
    // It would tell each error twice.
    autoUpdater.logger = null;
    return serveUpdates({
        ipc: ipcMain,
        appOrigin: PAGES_ORIGIN,
        send: (channel, update) => mainWindow?.webContents.send(channel, update),
        updater: autoUpdater,
        system: process.platform === "darwin" ? systemUpdater : null,
        installsItself: process.platform !== "darwin" || IS_MAC_SIGNED,
        onChange,
        close,
        relaunch: () => {
            app.relaunch();
            app.quit();
        },
        openDownload: () => void shell.openExternal(`https://github.com/${RELEASES.owner}/${RELEASES.repo}/releases/latest`),
    });
}

/** What goes wrong anywhere in the app is in its log. */
function logEverything(): void {
    keepLog({ file: LOG_FILE, about: `StemHub ${app.getVersion()} on ${process.platform} ${process.getSystemVersion()} (${process.arch})` });
    process.on("uncaughtExceptionMonitor", (error) => console.error("Unexpected error:", error));
    process.on("unhandledRejection", (error) => console.error("Unexpected error:", error));
    app.on("render-process-gone", (_event, page, { reason }) => console.error(`The page ${page.getURL().split("?")[0]} stopped: ${reason}`));
    app.on("child-process-gone", (_event, { type, reason }) => console.error(`${type} stopped: ${reason}`));
    app.on("web-contents-created", (_event, page) => page.on("console-message", ({ level, message }) => level === "error" && console.error("In a page:", message)));
}

/** Opening the app again shows the window it already has. */
function showWindow(path?: string): void {
    if (!mainWindow) return createWindow(path);
    // Without loading the app again: what the user was doing there would be lost.
    if (path && !mainWindow.webContents.isLoadingMainFrame()) mainWindow.webContents.send(OPEN_PAGE_CHANNEL, path);
    else if (path) loadPage(mainWindow, path);
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
}

const askToMove = () =>
    dialog.showMessageBoxSync({
        type: "question",
        message: "Déplacer StemHub dans ton dossier Applications ?",
        detail: "D’ici, il ne peut pas ouvrir les liens, démarrer avec l’ordinateur ni se mettre à jour.",
        buttons: ["Déplacer", "Pas maintenant"],
        defaultId: 0,
        cancelId: 1,
    }) === 0;

function start(): void {
    if (leaveDiskImage({ app, platform: process.platform, executable: process.execPath, ask: askToMove })) return;
    trustSystemCertificates();
    const proxy = followSystemProxy(API_URL, (url) => electronSession.defaultSession.resolveProxy(url));
    powerMonitor.on("resume", () => void proxy.check());
    protocol.handle(APP_SCHEME, async (request) => {
        const file = rendererFile(request.url, RENDERER_DIR);
        const response = await net.fetch(pathToFileURL(file).toString());
        if (!file.endsWith(".html")) return response;
        const headers = new Headers(response.headers);
        headers.set("Content-Security-Policy", CONTENT_SECURITY_POLICY);
        return new Response(response.body, { status: response.status, headers });
    });
    const session = openSession();
    startCore(session);
    // With the computer, only the icon shows, unless the user has to sign in.
    if (!LOGIN.isOpenedByIt() || session.token === null) createWindow();

    // macOS: clicking the Dock icon with no window open opens one
    app.on("activate", () => {
        if (!mainWindow) createWindow();
    });
    // Opened again, or on Windows with a link.
    app.on("second-instance", (_event, argv) => {
        const link = linkIn(argv);
        if (link) openLink?.(link);
        else showWindow();
    });
    openLink = serveLinks(session);
    if (firstLink) openLink(firstLink);
}

registerLinks(app, process.platform, process.execPath, process.argv);
// macOS gives the links here, the first one before the app is ready.
app.on("open-url", (event, link) => {
    event.preventDefault();
    if (openLink) openLink(link);
    else firstLink = link;
});

// One app at a time: two would each have their own idea of the session.
if (app.requestSingleInstanceLock()) {
    logEverything();
    app.whenReady().then(start).catch((error: unknown) => {
        // Nothing may be on the screen yet.
        console.error("Couldn't start:", error);
        dialog.showErrorBox("StemHub n’a pas pu démarrer", error instanceof Error ? error.message : String(error));
        app.quit();
    });
} else app.quit();

// Auto-save goes on without a window: only "Quit" ends the app. Electron quits if nobody listens.
app.on("window-all-closed", () => undefined);
