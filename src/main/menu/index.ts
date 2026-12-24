/**
 * The icon in the menu bar (macOS) or the notification area (Windows), and its menu:
 * - `menu`: what it shows, and what it does
 * - `lastSave`: the last version saved from this computer
 * - `openAtLogin`: whether the app opens with the computer
 */
export { keepLastSave, type LastSaveKeeper } from "./lastSave";
export { PAUSE_MS, serveMenu, type Menu } from "./menu";
export { MENU_WIDTH, menuBounds } from "./menuBounds";
export { openAtLogin, type OpenAtLogin } from "./openAtLogin";
export { createIcon } from "./icon";
