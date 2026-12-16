import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

// Writes sw.js with the list of files to keep offline: the app shell (HTML, JS, CSS,
// manifest, icons). Never /api or audio.
function serviceWorker(): Plugin {
  return {
    name: "ytml-sw",
    apply: "build",
    generateBundle(_, bundle) {
      const files = ["/", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/maskable-512.png"];
      for (const name of Object.keys(bundle)) {
        if (name.endsWith(".js") || name.endsWith(".css")) files.push("/" + name);
      }
      files.sort();
      const version = createHash("sha256").update(files.join("\n")).digest("hex").slice(0, 12);
      const template = readFileSync(new URL("./src/sw.template.js", import.meta.url), "utf8");
      const source = template.replace("__VERSION__", version).replace("__FILES__", JSON.stringify(files));
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  build: { target: "es2022" },
  server: {
    // `npm run dev`: the API is ytm-server's, running on this computer.
    proxy: { "/api": "http://127.0.0.1:8787" },
  },
});
