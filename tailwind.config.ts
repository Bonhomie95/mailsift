import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Semantic foreground. Every `text-fg/60`, `bg-fg/5`, `border-fg/10`
        // flips automatically between themes (near-white in dark, near-black in
        // light), so the whole alpha-based design translates for free.
        fg: "rgb(var(--fg) / <alpha-value>)",
        // Surfaces, darkest → lightest in dark mode (inverted in light mode).
        ink: {
          950: "rgb(var(--page) / <alpha-value>)",
          900: "rgb(var(--panel-2) / <alpha-value>)",
          800: "rgb(var(--panel) / <alpha-value>)",
          700: "rgb(var(--panel-3) / <alpha-value>)",
          600: "rgb(var(--panel-3) / <alpha-value>)",
        },
        brand: {
          400: "#8b7cff",
          500: "#6d5efc",
          600: "#5a49e8",
        },
      },
      fontFamily: {
        sans: ["ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "Helvetica", "Arial", "sans-serif"],
      },
      keyframes: {
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "fade-in": { "0%": { opacity: "0" }, "100%": { opacity: "1" } },
        // Paging: new rows come from the side you are heading towards.
        "from-right": {
          "0%": { opacity: "0", transform: "translateX(14px)" },
          "100%": { opacity: "1", transform: "translateX(0)" },
        },
        "from-left": {
          "0%": { opacity: "0", transform: "translateX(-14px)" },
          "100%": { opacity: "1", transform: "translateX(0)" },
        },
        "sheet-up": {
          "0%": { opacity: "0", transform: "translateY(24px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
      },
      animation: {
        "fade-up": "fade-up 0.4s ease-out both",
        "fade-in": "fade-in 0.2s ease-out both",
        "from-right": "from-right 0.22s ease-out both",
        "from-left": "from-left 0.22s ease-out both",
        "sheet-up": "sheet-up 0.25s cubic-bezier(0.2, 0.8, 0.2, 1) both",
      },
    },
  },
  plugins: [
    // `light:` variant — surfaces flip automatically via the fg/ink tokens, but
    // saturated accent colours need a darker shade to stay readable on white.
    plugin(({ addVariant }) => {
      addVariant("light", ':root[data-theme="light"] &');
    }),
  ],
};

export default config;
