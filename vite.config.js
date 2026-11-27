import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// https://vite.dev/config/
export default defineConfig(({ command }) => {
  const statusGifs = Object.fromEntries(["search", "answer"].map((name) => {
    const source = readFileSync(new URL(`./public/chat-status/${name}.gif`, import.meta.url));
    const hash = createHash("sha256").update(source).digest("hex").slice(0, 16);
    const fileName = `assets/chat-status/${name}-${hash}.gif`;
    return [name, {
      source,
      fileName,
      url: command === "build" ? `/${fileName}` : `/chat-status/${name}.gif`,
    }];
  }));

  return {
    plugins: [react(), tailwindcss(), {
      name: "chat-status-gifs",
      apply: "build",
      generateBundle() {
        for (const { source, fileName } of Object.values(statusGifs)) {
          this.emitFile({ type: "asset", source, fileName });
        }
      },
    }],
    define: {
      "import.meta.env.CHAT_STATUS_IMAGES": JSON.stringify(Object.fromEntries(
        Object.entries(statusGifs).map(([name, asset]) => [name, asset.url]),
      )),
    },
    server: {
      proxy: {
        "/api": {
          target: "https://api.didymus.ai",
          changeOrigin: true,
          configure(proxy) {
            // The local Vite server is the HTTP client; keep production CORS unchanged.
            proxy.on("proxyReq", (request) => request.setHeader("Origin", "https://didymus.ai"));
          },
        },
      },
    },
  };
});
