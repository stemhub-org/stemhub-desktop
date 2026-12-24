// Makes this version's macOS installer and adds it to its release, still a draft (npm run release:mac).
// GitHub, which makes the Windows one, rarely has a Mac free.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

interface Situation {
    platform: string;
    tag: string;
    /** What git says isn't committed, the submodule included. */
    changes: string;
    commit: string;
    /** Null without the tag on GitHub. */
    taggedCommit: string | null;
    /** Null without a release. */
    isDraft: boolean | null;
}

/** Why the installer can't be made here and now: both systems must get the same app. */
export function whyNot({ platform, tag, changes, commit, taggedCommit, isDraft }: Situation): string | null {
    if (platform !== "darwin") return "The macOS installer can only be made on a Mac.";
    if (taggedCommit === null) return `GitHub has no tag ${tag}: push it first (README.md, "Installers").`;
    if (commit !== taggedCommit) return `This isn't the commit of ${tag}: git fetch --tags && git checkout ${tag} && git submodule update --init`;
    if (changes) return `These files aren't those of ${tag}:\n${changes}`;
    if (isDraft === null) return `GitHub has no release ${tag} yet: the installers workflow prepares it.`;
    if (!isDraft) return `${tag} is already published: its installers don't change any more. Make a new version.`;
    return null;
}

/** Of what is in dist/, what the release needs. */
export function macFiles(names: string[]): string[] {
    const files = names.filter((name) => /\.(dmg|zip|blockmap)$/.test(name) || name === "latest-mac.yml");
    if (!files.some((name) => name.endsWith(".dmg"))) throw new Error("No .dmg in dist/");
    if (!files.includes("latest-mac.yml")) throw new Error("No latest-mac.yml in dist/");
    return files;
}

const read = (command: string, ...args: string[]) => execFileSync(command, args, { encoding: "utf8" }).trimEnd();
const show = (command: string, args: string[], env = process.env) => void execFileSync(command, args, { stdio: "inherit", env });

/** Null when GitHub says it doesn't exist. Any other failure stops here. */
function find(...args: string[]): string | null {
    try {
        return execFileSync("gh", args, { encoding: "utf8", stdio: "pipe" }).trimEnd();
    } catch (error) {
        const { stderr } = error as { stderr?: string };
        if (/not found|HTTP 404|HTTP 422/i.test(stderr ?? "")) return null;
        throw error;
    }
}

function findIsDraft(tag: string): boolean | null {
    const isDraft = find("release", "view", tag, "--json", "isDraft", "--jq", ".isDraft");
    return isDraft === null ? null : isDraft === "true";
}

function addMacInstaller(): void {
    const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
    const tag = `v${version}`;
    const problem = whyNot({
        platform: process.platform,
        tag,
        changes: read("git", "status", "--porcelain"),
        commit: read("git", "rev-parse", "HEAD"),
        taggedCommit: find("api", `repos/{owner}/{repo}/commits/${tag}`, "--jq", ".sha"),
        isDraft: findIsDraft(tag),
    });
    if (problem) {
        console.error(problem);
        process.exitCode = 1;
        return;
    }

    // The addresses the Windows installer was made with.
    const variables = JSON.parse(read("gh", "variable", "list", "--json", "name,value")) as { name: string; value: string }[];
    const addresses = Object.fromEntries(variables.filter(({ name }) => /^STEMHUB_(API|SITE)_URL$/.test(name)).map(({ name, value }) => [name, value]));
    if (!addresses.STEMHUB_API_URL) throw new Error("The repository has no variable STEMHUB_API_URL");

    show("npm", ["ci"]);
    // GitHub only ran them on Windows.
    show("npm", ["run", "typecheck"]);
    show("npm", ["run", "test:coverage"]);
    rmSync("dist", { recursive: true, force: true });
    show("npm", ["run", "package"], { ...process.env, STEMHUB_SITE_URL: "", ...addresses });
    show("codesign", ["--verify", "--deep", "--strict", join("dist", "mac-universal", "StemHub.app")]);

    if (!findIsDraft(tag)) throw new Error(`${tag} was published meanwhile: nothing was added to it.`);
    // Replaces those of an earlier try.
    show("gh", ["release", "upload", tag, "--clobber", ...macFiles(readdirSync("dist")).map((name) => join("dist", name))]);
    console.log(`\nAdded to the draft of ${tag}. Open dist/StemHub-${version}.dmg and sign in, then publish the draft.`);
}

if (import.meta.main) addMacInstaller();
