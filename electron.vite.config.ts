import { setDefaultResultOrder } from "node:dns";
import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";
import { FRONTEND_DIR, rendererAliases, mainDefine, rendererDedupe, rendererDefine } from "./renderer.config";

// "localhost" as 127.0.0.1 for the dev server, where the app window looks for it
// (Node would otherwise listen on ::1 only, on Windows).
setDefaultResultOrder("ipv4first");

/**
 * The pages ask for "/assets/…", not "./assets/…": opened at "/dashboard/settings", they find them too.
 * electron-vite sets "./", for pages opened as files, whatever `base` says here.
 */
const filesFromTheRoot = { name: "files-from-the-root", config: () => ({ base: "/" }) };

export default defineConfig(({ mode }) => ({
    main: {
        define: mainDefine(process.env, mode),
        // the website's words, such as its answers in French
        resolve: { alias: rendererAliases },
        // Everything in one file: the installed app has no node_modules (electron-builder.config.ts).
        build: { outDir: "out/main", externalizeDeps: false },
    },
    preload: {
        build: {
            outDir: "out/preload",
            // One per window, each on its own: a sandboxed preload can't load another file.
            rollupOptions: { input: { index: resolve(__dirname, "src/preload/index.ts"), saveBox: resolve(__dirname, "src/preload/saveBox.ts"), menu: resolve(__dirname, "src/preload/menu.ts") } },
        },
    },
    renderer: {
        root: resolve(__dirname, "src/renderer"),
        // the pages ask for its artwork by its address on the website ("/prints/3.webp")
        publicDir: resolve(FRONTEND_DIR, "public"),
        plugins: [react(), tailwindcss(), filesFromTheRoot],
        resolve: { alias: rendererAliases, dedupe: rendererDedupe },
        define: rendererDefine(process.env, mode),
        // the backend allows this origin (CORS, stemhub/backend/src/stemhub/main.py); the pages live in stemhub/frontend
        server: { port: 5173, strictPort: true, fs: { allow: [__dirname] } },
        build: {
            outDir: resolve(__dirname, "out/renderer"),
            rollupOptions: { input: ["index", "save-box", "menu"].map((page) => resolve(__dirname, `src/renderer/${page}.html`)) },
        },
    },
}));
