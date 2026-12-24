// Puts a version in a project file that is already there, so that a project keeps one file on this computer. What the
// file held has to be on StemHub first: `replace` sees to it. Everything is ready before the file changes, at once.
import { chmod, readFile, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname } from "node:path";
import { dawFor } from "../daws";
import { isDiskFull, sha256OfFile } from "../files/disk";
import { realPathOf } from "../files/folderFiles";
import { RestoreError } from "./errors";
import { checkSpace, diskFull, FileFetcher, placeIn, samplesIn } from "./fetchFiles";
import { findLocally } from "./localFiles";
import { folderName, NewFolder, renameOnceFree } from "./newFolder";
import { NewSamples, planSamples } from "./placeSamples";
import type { Restored, RestoreOptions } from "./restore";
import { correctProject, keptSamples, missingSamples, readProject } from "./samples";
import { readVersionFiles, type VersionFiles } from "./versionFiles";

export interface ReplaceRequest {
    projectId: string;
    versionId: string;
    /** The project file that becomes the version. */
    file: string;
    /** Other folders that may hold the same samples: those aren't downloaded. */
    reuseFrom?: readonly string[];
}

export type Put = (check: () => Promise<void>) => Promise<void>;

export interface ReplaceOptions extends Omit<RestoreOptions, "beforeEnd"> {
    /** Everything is ready: `put` replaces the file. It may have to try several times, and calls `check` right before each:
     * if that fails, nothing changed. */
    replace: (put: Put, restored: Restored) => Promise<void>;
}

/** Whether a version can be put in this file: some projects are folders, and a version may come from another DAW. */
export const canReplace = ({ mainPath, projectFiles }: VersionFiles, file: string): boolean =>
    projectFiles.length === 1 && projectFiles[0]!.path === mainPath && extname(mainPath).toLowerCase() === extname(file).toLowerCase();

export async function replaceFile(request: ReplaceRequest, options: ReplaceOptions): Promise<Restored> {
    const { file, versionId } = request;
    const version = await options.api.getVersion(versionId);
    options.signal?.throwIfAborted();
    const files = readVersionFiles(version.manifest_json);
    if (!canReplace(files, file)) throw new RestoreError("no_files", `Cette version n’est pas un fichier ${extname(file)} : elle ne peut pas remplacer ${basename(file)}.`);
    // The file itself, if this is a link to it. Made beside it, the new one takes its place at once.
    const real = await realPathOf(file);
    const { mode } = await stat(real);
    const samples = new NewSamples(dirname(file));
    try {
        const work = await NewFolder.create(dirname(real), folderName(basename(file, extname(file))), version.id);
        try {
            const { main, restored } = await prepare(work.partial, files, samples, request, options);
            await chmod(main, mode & 0o777);
            options.signal?.throwIfAborted();
            const put: Put = (check) =>
                renameOnceFree(main, real, {
                    refused: (cause) => inUse(file, cause),
                    async beforeEach() {
                        await check();
                        options.signal?.throwIfAborted();
                    },
                });
            await options.replace(put, restored);
            return restored;
        } catch (error) {
            await samples.takeBack();
            throw error;
        } finally {
            await work.discard();
        }
    } catch (error) {
        throw isDiskFull(error) ? diskFull(error) : error;
    }
}

const inUse = (file: string, cause: unknown) => new RestoreError("file_in_use", `${basename(file)} n’a pas pu être remplacé, et n’a pas changé. Ferme-le dans ton logiciel, puis réessaie.`, { cause });

/** Makes the new project file in `partial`, and puts the samples it needs beside the one there. */
async function prepare(partial: string, files: VersionFiles, placed: NewSamples, request: ReplaceRequest, options: ReplaceOptions): Promise<{ main: string; restored: Restored }> {
    const { documents, signal } = options;
    const { file } = request;
    const folder = dirname(file);
    const daw = dawFor(file);
    const main = placeIn(partial, files.mainPath);
    const fetch = new FileFetcher(partial, files.projectFiles.length, request.projectId, options);

    await fetch.all(files.projectFiles, new Map());
    const project = await readFile(main);
    // As the DAW will see it: from where the file is.
    const { contents, unread } = await readProject(daw, project, folder, documents);
    const samples = await keptSamples(files, contents);
    const plan = await planSamples({ folder, daw, files, contents, kept: samples.kept });
    const wanted = plan.samples.flatMap(({ asset, isNew }) => (isNew ? [asset] : []));
    if (wanted.length > 0) {
        fetch.expect(files.projectFiles.length + wanted.length);
        const used = (contents?.samples ?? []).flatMap((sample) => (sample.state === "found" ? [sample.file] : []));
        const local = await findLocally([...(await samplesIn([...new Set([folder, ...(request.reuseFrom ?? [])])], daw, signal)), ...used], wanted, signal);
        await checkSpace(partial, wanted, local);
        await fetch.all(wanted, local);
        signal?.throwIfAborted();
        await placed.put(plan.samples, partial);
    }
    const corrected = await correctProject({ daw, project, contents, kept: plan.kept, folder, finalFolder: folder, mainPath: basename(file), documents });
    if (corrected.project !== project) await writeFile(main, corrected.project, { flush: true });
    return {
        main,
        restored: {
            folder: null,
            projectFile: file,
            projectSha256: await sha256OfFile(main),
            daw: files.daw,
            missing: [...new Set(missingSamples(files, contents, samples))],
            uncorrected: [...new Set([...samples.unsure, ...plan.unsure, ...corrected.uncorrected])],
            unread,
        },
    };
}
