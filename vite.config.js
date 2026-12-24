import { defineConfig } from "vite";

// X and iMessage only load preview images from absolute URLs.
const SITE_URL = (process.env.SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`) || "https://rent-scam.apps.grok.bot").replace(/\/$/, "");
const server = { host: "127.0.0.1", port: 4173, strictPort: true };

export default defineConfig({
  server,
  preview: server,
  plugins: [{ name: "site-url", transformIndexHtml: { order: "pre", handler: (html) => html.replaceAll("%SITE_URL%", SITE_URL) } }],
});
