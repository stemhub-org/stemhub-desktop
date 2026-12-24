// Brings a version back, in a new folder that only appears once it is complete.
import { readFile, writeFile } from "node:fs/promises";
import { posix } from "node:path";
import type { ApiClient } from "../api/client";
import { dawFor } from "../daws";
import { isDiskFull, sha256OfFile } from "../files/disk";
import { checkSpace, diskFull, FileFetcher, placeIn, samplesIn, type FetchOptions } from "./fetchFiles";
import { findLocally } from "./localFiles";
import { folderName, freeFolder, NewFolder } from "./newFolder";
import { correctProject, keptSamples, missingSamples, projectFolder, readProject } from "./samples";
import { readVersionFiles, type VersionFiles } from "./versionFiles";

export interface RestoreRequest {
    projectId: string;
    versionId: string;
    /** Where the new folder goes. Created if needed. */
    parentFolder: string;
    /** Folders that may hold the same samples, such as the project's current one: those aren't downloaded. */
    reuseFrom?: readonly string[];
    /** Tells the version apart in the new folder's name, such as "V11". */
    label?: string | null;
}

export interface RestoreOptions extends FetchOptions {
    api: Pick<ApiClient, "getVersion" | "downloadFile">;
    /** The user's documents folder. */
    documents: string;
    /** Once all the files are there, and before the user sees them: if it fails, nothing was restored. */
    beforeEnd?: () => Promise<void>;
}

export interface Restored {
    /** The new one it is in. null: it took the place of a file that was there. */
    folder: string | null;
    /** What the DAW opens. */
    projectFile: string;
    /** Of the project file as restored: it differs from the version's when its sample paths were corrected.
     * null when the project is a folder. */
    projectSha256: string | null;
    /** What saved the version. */
    daw: VersionFiles["daw"];
    /** The samples neither restored nor on this computer: to say before the project is opened,
     * since saving it without them can lose their paths. */
    missing: readonly string[];
    /** The samples the DAW may not open, or may take for others. */
    uncorrected: readonly string[];
    /** Why the project's samples couldn't be checked, or null. */
    unread: string | null;
}

export async function restoreVersion(request: RestoreRequest, options: RestoreOptions): Promise<Restored & { folder: string }> {
    const version = await options.api.getVersion(request.versionId);
    options.signal?.throwIfAborted();
    const files = readVersionFiles(version.manifest_json);
    const { name } = posix.parse(files.mainPath);
    try {
        const folder = await NewFolder.create(request.parentFolder, folderName(name, request.label), version.id);
        try {
            const restored = await fill(folder, files, request, options);
            options.signal?.throwIfAborted();
            await options.beforeEnd?.();
            await folder.complete();
            return restored;
        } catch (error) {
            await folder.discard();
            throw error;
        }
    } catch (error) {
        throw isDiskFull(error) ? diskFull(error) : error;
    }
}

/** Where a version would go, if it was restored now. */
export const plannedFolder = (parentFolder: string, files: VersionFiles, label: string | null): Promise<string> =>
    freeFolder(parentFolder, folderName(posix.parse(files.mainPath).name, label));

async function fill(folder: NewFolder, files: VersionFiles, request: RestoreRequest, options: RestoreOptions): Promise<Restored & { folder: string }> {
    const { documents, signal } = options;
    const { mainPath, projectFiles, assets } = files;
    const daw = dawFor(mainPath);
    const isFile = projectFiles.some(({ path }) => path === mainPath);
    const main = placeIn(folder.partial, mainPath);
    const fetch = new FileFetcher(folder.partial, projectFiles.length + assets.length, request.projectId, options);

    // First, since it tells where the samples were.
    await fetch.all(projectFiles, new Map());
    const project = isFile ? await readFile(main) : null;
    const { contents, unread } = project ? await readProject(daw, project, projectFolder(folder.partial, mainPath), documents) : { contents: null, unread: null };

    const used = (contents?.samples ?? []).flatMap((sample) => (sample.state === "found" ? [sample.file] : []));
    const candidates = [...(await samplesIn(request.reuseFrom ?? [], daw, signal)), ...used];
    const local = await findLocally(candidates, assets, signal);
    await checkSpace(folder.partial, assets, local);
    await fetch.all(assets, local);

    const samples = await keptSamples(files, contents);
    const place = { folder: folder.partial, finalFolder: folder.final, mainPath, documents };
    const corrected = project && (await correctProject({ daw, project, contents, kept: samples.kept, ...place }));
    if (corrected && corrected.project !== project) await writeFile(main, corrected.project, { flush: true });
    return {
        folder: folder.final,
        projectFile: placeIn(folder.final, mainPath),
        projectSha256: isFile ? await sha256OfFile(main) : null,
        daw: files.daw,
        missing: [...new Set(missingSamples(files, contents, samples))],
        uncorrected: [...new Set([...samples.unsure, ...(corrected?.uncorrected ?? [])])],
        unread,
    };
}
