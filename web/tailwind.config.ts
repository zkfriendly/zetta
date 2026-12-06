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
        sans: ['"Plus Jakarta Sans"', "system-ui", "-apple-system", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        void: {
          950: "#080B12",
          900: "#0E1320",
          800: "#151C2E",
          700: "#1E2740",
        },
        starlight: {
          200: "#FAE0A8",
          300: "#F2C166",
          400: "#DFA33B",
        },
        companion: {
          200: "#C5DFFF",
          300: "#7BB6FF",
          400: "#4A90F5",
        },
      },
    },
  },
  plugins: [],
};
export default config;
