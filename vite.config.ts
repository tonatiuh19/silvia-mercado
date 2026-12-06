import { defineConfig, Plugin } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import http from "node:http";
import fs from "node:fs";
import { createServer } from "./api/index.ts";
import { comingSoonDecision } from "./shared/comingSoon.ts";

const API_PORT = 8081;

export default defineConfig(() => ({
  envPrefix: ["VITE_", "PUBLIC_"],
  server: {
    host: "::",
    port: 8080,
    proxy: process.env.E2E === "1" ? undefined : {
      "/api": { target: `http://localhost:${API_PORT}`, changeOrigin: true, secure: false },
      "/sitemap.xml": { target: `http://localhost:${API_PORT}`, changeOrigin: true, secure: false },
    },
    fs: {
      allow: [".", "./client", "./shared"],
      deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**"],
    },
  },
  build: {
    outDir: "dist",
    rolldownOptions: {
      output: {
        // Long-lived vendor chunks: a content deploy doesn't bust the React / motion caches on phones.
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/ },
            { name: "motion", test: /node_modules[\\/](framer-motion|motion-dom|motion-utils)[\\/]/ },
            { name: "data", test: /node_modules[\\/](@reduxjs|redux|react-redux|immer|reselect|axios|i18next|react-i18next)[\\/]/ },
            { name: "forms", test: /node_modules[\\/](formik|yup|lodash|lodash-es|tiny-case|property-expr|toposort)[\\/]/ },
          ],
        },
      },
    },
  },
  // E2E (scripts/e2e-server.ts) mounts the API itself on the in-memory database: no proxy, no dev API.
  plugins: process.env.E2E === "1" ? [react()] : [react(), expressPlugin()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./client"),
      "@shared": path.resolve(import.meta.dirname, "./shared"),
    },
  },
}));

/**
 * Vite re-bundles this config (and api/index.ts inside it) when the API changes and builds the new
 * dev server before closing the old one, so the previous API listener must be closed first or :8081
 * is still taken. The handle lives on globalThis because the reloaded config is a fresh module.
 */
const devApi = globalThis as typeof globalThis & { __smDevApiServer?: http.Server };

function expressPlugin(): Plugin {
  return {
    name: "express-plugin",
    apply: "serve",
    async configureServer(vite) {
      // Same "Próximamente" lock as the edge middleware (middleware.ts), for HTML page requests in dev.
      // API calls are locked by the Express guard behind the proxy.
      vite.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url || "/", "http://localhost");
        const isPage = req.method === "GET" && !url.pathname.startsWith("/api/") && !/\.[a-z0-9]+$/i.test(url.pathname) && !url.pathname.startsWith("/@") && String(req.headers.accept || "").includes("text/html");
        if (!isPage || (await comingSoonDecision(process.env, url.pathname, req.headers.cookie)) !== "page") return next();
        try {
          const raw = fs.readFileSync(path.resolve(import.meta.dirname, "index.html"), "utf8");
          const html = (await vite.transformIndexHtml(req.url || "/", raw)).replace("</head>", `<meta name="sm-coming-soon" content="1" /><meta name="robots" content="noindex, nofollow" /><title>Próximamente · Silvia Mercado</title></head>`);
          res.statusCode = 503;
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.end(html);
        } catch (e) {
          next(e);
        }
      });
      const prev = devApi.__smDevApiServer;
      if (prev?.listening) {
        await new Promise<void>((resolve) => {
          prev.close(() => resolve());
          prev.closeAllConnections();
        });
      }
      const server = http.createServer(createServer());
      devApi.__smDevApiServer = server;
      server.on("error", (e) => console.error(`❌ Express API failed to start on :${API_PORT}:`, e.message));
      server.listen(API_PORT, () => console.log(`✅ Express API → http://localhost:${API_PORT}`));
    },
  };
}
