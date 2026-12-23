/**
 * The projects on this computer, for the Local home:
 * - `serverView`: what StemHub has of them, as last asked
 * - `presence`: whether their files are still there
 * - `projectCards`: how each one stands
 * - `watchedFolders`: where every project saved gets versions
 * - `localProjects`: puts these together, and does what the user asks
 * - `serveProjects`: opens it to the app's pages
 */
export { LocalProjects, type Dialogs } from "./localProjects";
export { serveProjects, type ServedProjects } from "./serveProjects";
export { WatchedFolders } from "./watchedFolders";
