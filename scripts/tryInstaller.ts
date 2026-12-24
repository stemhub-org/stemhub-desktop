// Installs the app from dist/, opens it, and checks that the system gives it the stemhub:// links.
// Only for GitHub's computers: it installs the app for real, then removes it.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { basename, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

if (!process.env.CI) throw new Error("This installs the app on this computer: only for CI.");

const IS_MAC = process.platform === "darwin";
const PORT = 9333;
const UPDATES_PORT = 9444;
/** How long the app has to answer each question. */
const ANSWER_MS = 3_000;
const PROJECT_LINK = "stemhub://projects/00000000-0000-4000-8000-000000000000";

const run = (command: string, ...args: string[]) => execFileSync(command, args, { encoding: "utf8" });

function installer(extension: string): string {
    const name = readdirSync("dist").find((file) => file.endsWith(extension));
    if (!name) throw new Error(`No ${extension} in dist/`);
    return join("dist", name);
}

async function until<T>(what: string, look: () => T | Promise<T>, seconds = 60): Promise<NonNullable<T>> {
    for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(500)) {
        const found = await Promise.resolve().then(look).catch(() => null);
        if (found) return found;
    }
    throw new Error(`Waited ${seconds} s for ${what}`);
}

/** Gives the installed app's executable. */
async function install(): Promise<string> {
    if (IS_MAC) {
        const place = "/Volumes/StemHub-test";
        run("hdiutil", "attach", installer(".dmg"), "-nobrowse", "-mountpoint", place);
        run("ditto", `${place}/StemHub.app`, "/Applications/StemHub.app");
        run("hdiutil", "detach", place);
        run("codesign", "--verify", "--deep", "--strict", "/Applications/StemHub.app");
        // Signed by Apple's certificate: macOS must open it without a warning.
        if (process.env.IS_SIGNED === "true") run("spctl", "--assess", "--type", "execute", "/Applications/StemHub.app");
        return "/Applications/StemHub.app/Contents/MacOS/StemHub";
    }
    run(installer(".exe"), "/S");
    const programs = join(process.env.LOCALAPPDATA!, "Programs");
    return until("the installed app", () => readdirSync(programs).map((folder) => join(programs, folder, "StemHub.exe")).find(existsSync));
}

function isRunning(): boolean {
    if (IS_MAC) return run("ps", "-axo", "comm").includes("/Applications/StemHub.app/Contents/MacOS/StemHub");
    return run("tasklist", "/FI", "IMAGENAME eq StemHub.exe").includes("StemHub.exe");
}

async function quit(): Promise<void> {
    try {
        if (IS_MAC) run("pkill", "-f", "/Applications/StemHub.app/Contents/MacOS/StemHub");
        else run("taskkill", "/F", "/T", "/IM", "StemHub.exe");
    } catch {
        // It wasn't running.
    }
    await until("the app to quit", () => !isRunning());
}

/** As a click on a link in the browser. */
function openLink(link: string): void {
    if (IS_MAC) run("open", link);
    else run("rundll32", "url.dll,FileProtocolHandler", link);
}

/** Runs in the app's window, through its developer tools. */
async function inPage<T>(expression: string): Promise<T> {
    const pages = (await (await fetch(`http://127.0.0.1:${PORT}/json`, { signal: AbortSignal.timeout(ANSWER_MS) })).json()) as { type: string; url: string; webSocketDebuggerUrl: string }[];
    const page = pages.find(({ type, url }) => type === "page" && url.startsWith("app://"));
    if (!page) throw new Error("No window");
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    try {
        return await new Promise((resolve, reject) => {
            setTimeout(() => reject(new Error("The window takes too long")), ANSWER_MS).unref();
            socket.onerror = () => reject(new Error("The window doesn't answer"));
            socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } }));
            socket.onmessage = ({ data }) => resolve(JSON.parse(String(data)).result.result.value);
        });
    } finally {
        socket.close();
    }
}

const isOn = (path: string) => inPage<boolean>(`location.pathname === ${JSON.stringify(path)}`);

const step = (message: string) => console.log(`- ${message}`);

const open = () =>
    // Windows only shows what the app says when asked to.
    spawn(executable, [`--remote-debugging-port=${PORT}`], { stdio: "inherit", env: { ...process.env, ELECTRON_ENABLE_LOGGING: "1" } });

/** Gives the installed app this same installer as a newer version: it must download it, install it and start again. */
async function tryUpdate(): Promise<void> {
    const release = readFileSync(join("dist", "latest.yml"), "utf8").replace(/^version: .*$/m, "version: 99.0.0");
    const server = createServer(({ url }, answer) => {
        const file = join("dist", basename(new URL(url!, "http://localhost").pathname));
        if (file.endsWith("latest.yml")) answer.end(release);
        else if (existsSync(file) && file.endsWith(".exe")) answer.end(readFileSync(file));
        else answer.writeHead(404).end();
    }).listen(UPDATES_PORT, "127.0.0.1");
    // Where the app looks for its updates. The new version brings it back as it was.
    const source = join(executable, "..", "resources", "app-update.yml");
    if (!readFileSync(source, "utf8").includes("provider: github")) throw new Error("The app doesn't know where its updates are");
    writeFileSync(source, `provider: generic\nurl: http://127.0.0.1:${UPDATES_PORT}\nupdaterCacheDirName: stemhub-desktop-updater\n`);
    try {
        open();
        const ready = () => inPage<string | undefined>("window.stemhub.updates.read().then((update) => update?.isReady && update.version)");
        await until("the update to be downloaded", async () => (await ready()) === "99.0.0", 120);
        step("it downloads its new version");
        await inPage("window.stemhub.updates.install()");
        await until("the update to be installed", () => readFileSync(source, "utf8").includes("provider: github"), 120);
        await until("the new version to start", isRunning);
        step("it installs it and starts again");
    } finally {
        server.close();
        server.closeAllConnections();
        await quit();
    }
}

const executable = await install();
step(`installed: ${executable}`);
await quit();

try {
    open();
    await until("the sign-in page", () => isOn("/login"));
    step("it opens on the sign-in page");

    // Signed out, a project leads to signing in: from another page, that shows the link was followed.
    await until("the page to sign up", async () => (await inPage(`document.querySelector('a[href="/register"]')?.click()`), isOn("/register")));
    openLink(PROJECT_LINK);
    await until("the link to reach the app", () => isOn("/login"), 20);
    step("a link reaches the app that is open");

    await quit();
    openLink("stemhub://open");
    await until("a link to start the app", isRunning);
    step("a link starts the app");

    // macOS only lets a signed app update itself.
    if (!IS_MAC) {
        await quit();
        await tryUpdate();
    }
} catch (error) {
    console.log("The app's windows:", await fetch(`http://127.0.0.1:${PORT}/json`, { signal: AbortSignal.timeout(ANSWER_MS) }).then((answer) => answer.text(), String));
    console.log("The page:", await inPage("location.href + '\\n' + document.body.innerText").catch(String));
    throw error;
} finally {
    // Also after a failure: the step would wait for the app.
    await quit();
}

if (!IS_MAC) {
    run(join(executable, "..", "Uninstall StemHub.exe"), "/S");
    await until("the app to be removed", () => !existsSync(executable));
    const keys = run("reg", "query", "HKCU\\Software\\Classes");
    if (/\\stemhub\r?$/im.test(keys)) throw new Error("The links are still registered");
    step("removing it removes its links");
}
