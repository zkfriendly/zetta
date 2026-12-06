import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        serif: ['"Playfair Display"', "Georgia", "Cambria", "serif"],
        sans: ['"Plus Jakarta Sans"', "system-ui", "-apple-system", "sans-serif"],
        mono: ['"IBM Plex Mono"', "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        paper: {
          50: "#FFFCF6",
          100: "#F4EFE6",
          200: "#EBE4D6",
          300: "#D9D0BE",
        },
        ink: {
          950: "#141619",
          800: "#2E3238",
          600: "#5A564E",
        },
        crimson: {
          700: "#8F1D1D",
          50: "#F9ECEC",
        },
        brass: {
          700: "#9A6B19",
          500: "#B7852B",
          100: "#F6EDD9",
        },
        cobalt: {
          700: "#1D4E89",
          50: "#E8F0FA",
        },
      },
    },
  },
  plugins: [],
};
export default config;
