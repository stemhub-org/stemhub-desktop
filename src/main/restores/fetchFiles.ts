// Brings a version's files in a folder: from this computer when it has them, or else from the server.
import { mkdir, statfs } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { ApiClient } from "../api/client";
import type { DawModule } from "../daws";
import { filesAround, isInside } from "../files/folderFiles";
import { MAX_FILES, type ManifestFile } from "../files/manifest";
import { inParallel } from "../inParallel";
import { copyIfSame, download, type Wanted } from "./download";
import { RestoreError } from "./errors";

const DOWNLOADS_AT_ONCE = 4;
const RETRY_DELAYS_MS = [1000, 4000];

export interface FetchOptions {
    api: Pick<ApiClient, "downloadFile">;
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
    retryDelays?: readonly number[];
}

/** Where a file of the version goes. Its path was checked; this is what guarantees nothing is written elsewhere. */
export function placeIn(folder: string, path: string): string {
    const file = join(folder, ...path.split("/"));
    if (file === folder || !isInside(file, folder)) throw new RestoreError("no_files", "Cette version a un fichier en dehors de son dossier : elle ne peut pas être restaurée.");
    return file;
}

export async function samplesIn(folders: readonly string[], daw: DawModule | null, signal?: AbortSignal): Promise<string[]> {
    if (!daw) return [];
    const found: string[] = [];
    for (const folder of folders) {
        const { files } = await filesAround(folder, { daw, skipOtherProjects: false, max: MAX_FILES, signal });
        found.push(...files.map(({ source }) => source));
    }
    return found;
}

/** Fails before downloading the samples rather than after filling the disk. */
export async function checkSpace(folder: string, files: readonly ManifestFile[], local: ReadonlyMap<string, string>): Promise<void> {
    // On a Mac's own disk, copies of a file already there take no space.
    const counted = process.platform === "darwin" ? new Map(files.filter(({ sha256 }) => !local.has(sha256)).map((file) => [file.sha256, file])).values() : files;
    const needed = [...counted].reduce((total, { size_bytes }) => total + size_bytes, 0);
    // Not every disk can tell.
    const free = await statfs(folder).then(({ bavail, bsize }) => bavail * bsize, () => Infinity);
    if (needed > free) throw diskFull();
}

export const diskFull = (cause?: unknown) => new RestoreError("disk_full", "Il n’y a pas assez de place sur ce disque pour restaurer la version. Libère de la place, puis réessaie.", { cause });

/** Puts files of the version in a folder, each content downloaded at most once. */
export class FileFetcher {
    private done = 0;

    constructor(
        private readonly folder: string,
        private total: number,
        private readonly projectId: string,
        private readonly options: FetchOptions,
    ) {
        options.onProgress?.(0, total);
    }

    /** There are that many files in all, now that it is known. */
    expect(total: number): void {
        this.total = total;
        this.options.onProgress?.(this.done, total);
    }

    async all(files: readonly ManifestFile[], local: ReadonlyMap<string, string>): Promise<void> {
        const sameContent = [...Map.groupBy(files, ({ sha256 }) => sha256).values()];
        await inParallel(sameContent, DOWNLOADS_AT_ONCE, this.options.signal, async (group, signal) => {
            const [first, ...others] = group.map(({ sha256, size_bytes, path }): Wanted => ({ sha256, size: size_bytes, file: placeIn(this.folder, path) }));
            const source = local.get(first!.sha256);
            await mkdir(dirname(first!.file), { recursive: true });
            if (!source || !(await copyIfSame(source, first!))) await this.download(first!, signal);
            this.progress();
            for (const other of others) {
                await mkdir(dirname(other.file), { recursive: true });
                if (!(await copyIfSame(first!.file, other))) await this.download(other, signal);
                this.progress();
            }
        });
    }

    private download(wanted: Wanted, signal: AbortSignal): Promise<void> {
        const { api, retryDelays = RETRY_DELAYS_MS } = this.options;
        return download(wanted, { api, projectId: this.projectId, signal, retryDelays });
    }

    private progress(): void {
        this.done += 1;
        this.options.onProgress?.(this.done, this.total);
    }
}
