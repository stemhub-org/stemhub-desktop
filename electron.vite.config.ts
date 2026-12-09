import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";
import { rendererAliases, rendererDedupe, rendererDefine } from "./renderer.config";

export default defineConfig({
    main: {
        build: { outDir: "out/main" },
    },
    renderer: {
        root: resolve(__dirname, "src/renderer"),
        plugins: [react(), tailwindcss()],
        resolve: { alias: rendererAliases, dedupe: rendererDedupe },
        define: rendererDefine(process.env),
        // the backend allows this origin (CORS, backend/src/stemhub/main.py); the pages live in ../frontend
        server: { port: 5173, strictPort: true, fs: { allow: [resolve(__dirname, "..")] } },
        build: {
            outDir: resolve(__dirname, "out/renderer"),
            rollupOptions: { input: resolve(__dirname, "src/renderer/index.html") },
        },
    },
});
