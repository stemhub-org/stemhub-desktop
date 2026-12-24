// The version's samples that go beside a project already on this computer: none of the user's files is ever replaced.
import { constants } from "node:fs";
import { copyFile, mkdir, rename, rm, rmdir } from "node:fs/promises";
import { basename, dirname, extname, posix, relative, sep } from "node:path";
import type { DawModule, ProjectContents } from "../daws";
import { codeOf } from "../files/disk";
import { isHidden, isInside, isSaved } from "../files/folderFiles";
import { pathKey, type ManifestFile } from "../files/manifest";
import { exists } from "./newFolder";
import { placeIn } from "./fetchFiles";
import { isOneOf } from "./localFiles";
import type { VersionFiles } from "./versionFiles";

interface PlacedSample {
    asset: ManifestFile;
    /** From the project's folder, with "/": the asset's path, unless another file is there. */
    path: string;
    /** It has to be brought. */
    isNew: boolean;
}

export interface SamplePlan {
    samples: readonly PlacedSample[];
    /** Where each sample the project uses is in its folder, by the sample's id. Those it opens from elsewhere aren't in it. */
    kept: ReadonlyMap<string, string>;
    /** The names of those left as they are here, which may not be those of the version. */
    unsure: readonly string[];
}

/**
 * Which samples to bring, and where. Only those the project uses, and doesn't find as they were: its other files are
 * still on StemHub. When what it uses isn't known, those that aren't there.
 */
export async function planSamples({ folder, daw, files, contents, kept }: { folder: string; daw: DawModule | null; files: VersionFiles; contents: ProjectContents | null; kept: ReadonlyMap<string, string> }): Promise<SamplePlan> {
    const places = new Places(folder);
    // The version may come from someone else: it only brings samples, and never a file that a program would run or read by itself.
    const canBring = (path: string) => (isSaved(path) || daw?.samples?.isSample(path) === true) && !path.split("/").some(isHidden);
    if (contents === null) {
        const unsure: string[] = [];
        for (const asset of files.assets) {
            if (!canBring(asset.path)) continue;
            const file = placeIn(folder, asset.path);
            if (!(await exists(file))) await places.of(asset);
            // The project can't be made to open another one.
            else if (!(await isOneOf(file, [asset]))) unsure.push(basename(file));
        }
        return { samples: places.list(), kept: new Map(), unsure };
    }
    const assets = new Map(files.assets.map((asset) => [asset.path, asset]));
    const samples = new Map(contents.samples.map((sample) => [sample.id, sample]));
    const keptHere = new Map<string, string>();
    const unsure: string[] = [];
    for (const [id, path] of kept) {
        const sample = samples.get(id)!;
        const asset = assets.get(path);
        if (sample.state === "found" && asset && (await isOneOf(sample.file, [asset]))) {
            if (isInside(sample.file, folder)) keptHere.set(id, posixPath(folder, sample.file));
            continue;
        }
        if (!asset || !canBring(path) || extname(path).toLowerCase() !== extname(sample.name).toLowerCase()) unsure.push(sample.name);
        else keptHere.set(id, (await places.of(asset)).path);
    }
    return { samples: places.list(), kept: keptHere, unsure };
}

const posixPath = (folder: string, file: string) => relative(folder, file).split(sep).join("/");

/** Finds each file a place where there is nothing, or the same file. */
class Places {
    private readonly placed = new Map<string, PlacedSample>();
    private readonly taken = new Set<string>();

    constructor(private readonly folder: string) {}

    list(): readonly PlacedSample[] {
        return [...this.placed.values()];
    }

    async of(asset: ManifestFile): Promise<PlacedSample> {
        const known = this.placed.get(asset.path);
        if (known) return known;
        const { dir, name, ext } = posix.parse(asset.path);
        for (let copy = 1; ; copy += 1) {
            const path = copy === 1 ? asset.path : posix.join(dir, `${name} ${copy}${ext}`);
            const file = placeIn(this.folder, path);
            if (this.taken.has(pathKey(path))) continue;
            const isThere = await exists(file);
            if (isThere && !(await isOneOf(file, [asset]))) continue;
            const place = { asset, path, isNew: !isThere };
            this.taken.add(pathKey(path));
            this.placed.set(asset.path, place);
            return place;
        }
    }
}

/** The samples put beside the project, which can be taken back. */
export class NewSamples {
    private files: readonly string[] = [];
    private folders: readonly string[] = [];

    constructor(private readonly folder: string) {}

    /** Moves the files brought in `from` to their places. */
    async put(samples: readonly PlacedSample[], from: string): Promise<void> {
        for (const { asset, path, isNew } of samples) {
            if (!isNew) continue;
            const file = placeIn(this.folder, path);
            await this.make(dirname(file));
            await moveNew(placeIn(from, asset.path), file);
            this.files = [...this.files, file];
        }
    }

    /** Remembers the folders it makes, those above first. */
    private async make(folder: string): Promise<void> {
        if (folder === this.folder || (await exists(folder))) return;
        await this.make(dirname(folder));
        try {
            await mkdir(folder);
            this.folders = [...this.folders, folder];
        } catch (error) {
            // Made meanwhile: it isn't ours.
            if (codeOf(error) !== "EEXIST") throw error;
        }
    }

    /** The version isn't restored after all. */
    async takeBack(): Promise<void> {
        for (const file of this.files) await rm(file, { force: true }).catch((error: unknown) => console.error("Couldn't take a sample back:", error));
        // The deepest first. One the user put something in stays.
        for (const folder of this.folders.toReversed()) await rmdir(folder).catch(() => undefined);
    }
}

/** Never replaces a file that appeared meanwhile. */
async function moveNew(from: string, to: string): Promise<void> {
    if (await exists(to)) throw Object.assign(new Error(`${to} is there already.`), { code: "EEXIST" });
    try {
        await rename(from, to);
    } catch (error) {
        // The folder is a link to another disk.
        if (codeOf(error) !== "EXDEV") throw error;
        await copyFile(from, to, constants.COPYFILE_EXCL).catch(async (failed: unknown) => {
            // Cut on the way, as when the disk is full: what is there is ours.
            if (codeOf(failed) !== "EEXIST") await rm(to, { force: true });
            throw failed;
        });
    }
}
