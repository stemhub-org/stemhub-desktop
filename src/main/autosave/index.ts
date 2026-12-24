/**
 * Each save of the DAW becomes a version:
 * - `match`: which project a file belongs to
 * - `autoSave`: saves it, or asks when it isn't sure
 * - `wantedFiles`: the older files the user asked for
 * - `seenMark`: until when the saves were dealt with, for the ones made with the app closed
 */
export { AutoSave, isCheckedAtStart, type AutoSaved, type AutoSaveOptions, type PendingFile, type SavingVersion } from "./autoSave";
export { mainOf, namesFor, projectNameFor, type Candidate } from "./match";
export { SeenMark } from "./seenMark";
export { WantedFiles } from "./wantedFiles";
