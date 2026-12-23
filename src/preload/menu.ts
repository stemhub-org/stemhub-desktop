// What the menu's page can ask the app core. It has no access to the session.
import { contextBridge, ipcRenderer } from "electron";
import { MENU_CHANNELS, type MenuBridge, type MenuState } from "../shared/menu";

const bridge: MenuBridge = {
    read: () => ipcRenderer.invoke(MENU_CHANNELS.read) as Promise<MenuState | null>,
    onChange(listener) {
        const forward = (_event: unknown, state: MenuState) => listener(state);
        ipcRenderer.on(MENU_CHANNELS.changed, forward);
        return () => ipcRenderer.off(MENU_CHANNELS.changed, forward);
    },
    pause: (isPaused) => ipcRenderer.send(MENU_CHANNELS.pause, isPaused),
    openAtLogin: (isOn) => ipcRenderer.send(MENU_CHANNELS.openAtLogin, isOn),
    writeMessage: () => ipcRenderer.send(MENU_CHANNELS.writeMessage),
    open: (target) => ipcRenderer.send(MENU_CHANNELS.open, target),
    installUpdate: () => ipcRenderer.send(MENU_CHANNELS.installUpdate),
    quit: () => ipcRenderer.send(MENU_CHANNELS.quit),
    resize: (height) => ipcRenderer.send(MENU_CHANNELS.resize, height),
    close: () => ipcRenderer.send(MENU_CHANNELS.close),
};

contextBridge.exposeInMainWorld("menu", bridge);
