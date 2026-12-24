import { posix } from "node:path";

/** The folders where programs are usually installed. */
export function applicationFolders(platform: NodeJS.Platform, home: string, env: NodeJS.ProcessEnv): readonly string[] {
    if (platform === "darwin") return ["/Applications", posix.join(home, "Applications")];
    return [...new Set([env.ProgramW6432, env.ProgramFiles, env["ProgramFiles(x86)"]])].filter((folder) => folder !== undefined);
}
