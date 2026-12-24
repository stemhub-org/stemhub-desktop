// What the corner box's page can ask the app core. It has no access to the session.
import { contextBridge, ipcRenderer } from "electron";
import { SAVE_BOX_CHANNELS, type SaveBoxBridge, type SavedVersion } from "../shared/saveBox";

const bridge: SaveBoxBridge = {
    read: () => ipcRenderer.invoke(SAVE_BOX_CHANNELS.read) as Promise<SavedVersion | null>,
    onShow(listener) {
        const forward = (_event: unknown, version: SavedVersion) => listener(version);
        ipcRenderer.on(SAVE_BOX_CHANNELS.show, forward);
        return () => ipcRenderer.off(SAVE_BOX_CHANNELS.show, forward);
    },
    addMessage: (versionId, message) => ipcRenderer.invoke(SAVE_BOX_CHANNELS.addMessage, versionId, message) as Promise<string | null>,
    resize: (height) => ipcRenderer.send(SAVE_BOX_CHANNELS.resize, height),
    close: (versionId) => ipcRenderer.send(SAVE_BOX_CHANNELS.close, versionId),
};

contextBridge.exposeInMainWorld("saveBox", bridge);
