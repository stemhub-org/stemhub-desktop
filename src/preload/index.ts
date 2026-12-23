// The only door between the app's pages and the app core.
import { contextBridge, ipcRenderer } from "electron";
import { FRAME_CHANNELS, OPEN_PAGE_CHANNEL, SESSION_CHANNELS, type AutoSaveStatus, type StemhubBridge } from "../shared/bridge";
import { PROJECTS_CHANNELS, type LocalProjects } from "../shared/projects";
import { SETTINGS_CHANNELS, type AppSettings } from "../shared/settings";

// Read once, before the page runs: the web app's code needs the token at once.
let token = ipcRenderer.sendSync(SESSION_CHANNELS.read) as string | null;
ipcRenderer.on(SESSION_CHANNELS.changed, (_event, next: string | null) => {
    token = next;
});

const bridge: StemhubBridge = {
    onOpenPage: (listener) => void ipcRenderer.on(OPEN_PAGE_CHANNEL, (_event, path: string) => listener(path)),
    frame: {
        autoSave: () => ipcRenderer.invoke(FRAME_CHANNELS.readAutoSave) as Promise<AutoSaveStatus | null>,
        onAutoSave(listener) {
            const forward = (_event: unknown, status: AutoSaveStatus | null) => listener(status);
            ipcRenderer.on(FRAME_CHANNELS.autoSaveChanged, forward);
            return () => ipcRenderer.off(FRAME_CHANNELS.autoSaveChanged, forward);
        },
        pause: (isPaused) => ipcRenderer.send(FRAME_CHANNELS.pause, isPaused),
        showTheme: (isDark) => ipcRenderer.send(FRAME_CHANNELS.theme, isDark),
    },
    projects: {
        read: () => ipcRenderer.invoke(PROJECTS_CHANNELS.read) as Promise<LocalProjects | null>,
        refresh: () => ipcRenderer.send(PROJECTS_CHANNELS.refresh),
        onChange(listener) {
            const forward = () => listener();
            ipcRenderer.on(PROJECTS_CHANNELS.changed, forward);
            return () => ipcRenderer.off(PROJECTS_CHANNELS.changed, forward);
        },
        act: (action) => ipcRenderer.invoke(PROJECTS_CHANNELS.act, action) as Promise<string | null>,
        planRestore: (version) => ipcRenderer.invoke(PROJECTS_CHANNELS.planRestore, version) as ReturnType<StemhubBridge["projects"]["planRestore"]>,
        found: () => ipcRenderer.invoke(PROJECTS_CHANNELS.found) as ReturnType<StemhubBridge["projects"]["found"]>,
    },
    settings: {
        read: () => ipcRenderer.invoke(SETTINGS_CHANNELS.read) as Promise<AppSettings | null>,
        onChange(listener) {
            const forward = (_event: unknown, settings: AppSettings) => listener(settings);
            ipcRenderer.on(SETTINGS_CHANNELS.changed, forward);
            return () => ipcRenderer.off(SETTINGS_CHANNELS.changed, forward);
        },
        change: (change) => ipcRenderer.send(SETTINGS_CHANNELS.change, change),
    },
    session: {
        token: () => token,
        save: (next, remember) => {
            token = next;
            ipcRenderer.send(SESSION_CHANNELS.save, next, remember);
        },
        clear: () => {
            token = null;
            ipcRenderer.send(SESSION_CHANNELS.clear);
        },
        signInWithBrowser: () => ipcRenderer.invoke(SESSION_CHANNELS.signInWithBrowser) as Promise<string | null>,
    },
};

contextBridge.exposeInMainWorld("stemhub", bridge);
