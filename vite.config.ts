import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base "./" so the built site works from a GitHub Pages project subpath
// (https://<user>.github.io/event-calendar/) as well as locally.
export default defineConfig({
  plugins: [react()],
  base: "./",
});
