import { createHash } from "node:crypto";
import { vi } from "vitest";
import type { Version } from "../api/schemas";

export const VERSION_ID = "1a2b3c4d-1111-4111-8111-111111111111";
export const sha = (content: string | Uint8Array) => createHash("sha256").update(content).digest("hex");

type Content = string | Uint8Array;
interface Reference {
    id: string;
    name: string;
    path: string | null;
}

/** A server with one version, saved by the app, or by the plugin if it has no references. */
export function serverWith(project: Content, assets: Record<string, Content>, references?: Reference[]) {
    const files = new Map([project, ...Object.values(assets)].map((content) => [sha(content), Buffer.from(content)]));
    const ref = (path: string, content: Content) => ({ sha256: sha(content), size_bytes: Buffer.from(content).length, path });
    const listed = Object.entries(assets).map(([path, content]) => ref(path, content));
    const manifest = references
        ? { manifest_version: 3, daw: { name: "FL Studio", version: "24.1" }, main_path: "Song.flp", project_files: [ref("Song.flp", project)], assets: listed, references }
        : { manifest_version: 2, source_daw: "FL Studio", project_file: ref("Song.flp", project), assets: listed };
    return {
        files,
        getVersion: vi.fn(async () => ({ id: VERSION_ID, manifest_json: manifest as unknown }) as Version),
        downloadFile: vi.fn(async (_project: string, sha256: string, _signal?: AbortSignal): Promise<AsyncIterable<Uint8Array>> => {
            const content = files.get(sha256)!;
            return (async function* () {
                yield content.subarray(0, 2);
                yield content.subarray(2);
            })();
        }),
    };
}
