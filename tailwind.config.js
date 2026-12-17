/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Soft light-grey page (the reference backdrop): the
        // beige hang-tag form and the white cards sit on grey,
        // with no photo texture — just calm empty space.
        paper: "#e7e7e9",
        paperSoft: "#f0f0f1",
        panel: "#ffffff",
        ink: "#1f2a36",
        muted: "#5d646e",
        accent: {
          DEFAULT: "#8a6d4b",
          dark: "#6f5639",
          soft: "#efe6d8",
        },
        // Folder tabs — MUTED DUSTY PASTELS (FLAGG stationery
        // reference): desaturated, calm, light — adapted to the
        // page's own colours (light grey #e7e7e9, mist blue
        // #f4f8fa). `tab` = inactive, `tabActive` = active
        // (clearly deeper of the same hue + stronger shadow).
        // The overlay pages keep the very pale `soft` tints in
        // the same hues, and `bg` stays the deep colour for the
        // Reminders tag dots. No saturated colour anywhere —
        // the old kraft browns (#e3d0ac / #d4d8b9 / #edcfb6)
        // were too loud for this page. (The tab colours themselves
        // live in index.css as plain classes, NOT here — config
        // changes need a dev-server restart. The old `tab` /
        // `tabActive` tokens and the unused `annual` entry were
        // deleted in the logic cleanup.)
        folder: {
          month: { bg: "#2f4a6b", text: "#ffffff", soft: "#dfe8ee" },
          year: { bg: "#4a7a7a", text: "#ffffff", soft: "#e4e9dd" },
          pending: { bg: "#b85c3a", text: "#ffffff", soft: "#f3e4d5" },
        },
        status: {
          rumor: { bg: "#f6e8d8", text: "#8a6a3b", dot: "#c9a06a" },
          confirmed: { bg: "#e3eee3", text: "#3d6b4a", dot: "#7aa88a" },
          annual: { bg: "#e6e8f5", text: "#4a4d7a", dot: "#8a90c9" },
          tour: { bg: "#f3dfe2", text: "#8a5560", dot: "#c99aa3" },
        },
      },
      fontFamily: {
        display: ["Georgia", '"Songti SC"', '"STSong"', "serif"],
        sans: [
          "-apple-system",
          "BlinkMacSystemFont",
          '"Segoe UI"',
          '"PingFang SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei"',
          "sans-serif",
        ],
        mono: [
          "ui-monospace",
          '"SF Mono"',
          '"Cascadia Mono"',
          '"Courier New"',
          "monospace",
        ],
      },
      borderRadius: {
        "2xl": "1rem",
        "3xl": "1.5rem",
      },
      boxShadow: {
        card: "0 1px 2px rgba(38, 38, 42, 0.05), 0 8px 24px -12px rgba(38, 38, 42, 0.18)",
        soft: "0 2px 12px -4px rgba(38, 38, 42, 0.12)",
      },
    },
  },
  plugins: [],
}
