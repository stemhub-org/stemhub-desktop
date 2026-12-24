/**
 * FL Studio. How its files work: stemhub/docs/fl-studio-format.md.
 * - `flpEvents`: a project file's events, and changing some without touching the rest
 * - `samplePaths`: the paths a project holds
 * - `sampleSearch`: the file FL opens for a path
 * - `samples`: the two together, for a save and for a restore
 * - `releases`: which FL Studio is installed
 */
import { join } from "node:path";
import type { DawModule } from "../daw";
import { newerRelease } from "./releases";
import { isSample } from "./samplePaths";
import { correctPaths, readProject } from "./samples";
import { userDataFolder } from "./sampleSearch";

export const FL_STUDIO: DawModule = {
    name: "FL Studio",
    projectExtensions: [".flp"],
    // Autosaves, and the previous file of each save.
    backupFolders: ["backup"],
    defaultFolders: (documents) => [join(userDataFolder(documents), "Projects")],
    newVersionName(name) {
        // Two digits at most: "Beat_140" is a tempo, "Mix_2024" a year.
        const [, base, number] = /^(.+)_([1-9]\d?)$/.exec(name) ?? [];
        return base && number ? { base, number: Number(number) } : null;
    },
    openingHint: "Si FL Studio affiche sa fenêtre d’accueil, ferme-la : le projet s’ouvre ensuite.",
    newerRelease,
    samples: { isSample, readProject, correctPaths },
};
