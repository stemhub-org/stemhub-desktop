/**
 * Restoring a version: in the project's file that is on this computer, or in a new folder when there is none.
 * No other file of the user's is ever replaced.
 * - `replace`: in the file that is there. `placeSamples`: beside it, those it needs
 * - `restore`: in a new folder
 * - `fetchFiles`: the version's files, brought in a folder
 * - `versionFiles`: what the version holds, saved by the app or by the plugin
 * - `download`, `localFiles`: each file, from the server or from this computer, checked
 * - `samples`: makes the project open the samples restored with it, through its DAW's module
 * - `newFolder`: the folder, hidden until it is complete
 */
export { RestoreError, type RestoreErrorKind } from "./errors";
export { canReplace, replaceFile, type ReplaceOptions, type ReplaceRequest, type Put } from "./replace";
export { plannedFolder, restoreVersion, type Restored, type RestoreOptions, type RestoreRequest } from "./restore";
export { readVersionFiles, type VersionFiles } from "./versionFiles";
