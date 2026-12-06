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
        serif: ["var(--font-serif)", "Georgia", "serif"],
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        void: {
          950: "#06060B",
          900: "#0B0B14",
          800: "#121221",
          700: "#1B1B30",
        },
        starlight: {
          100: "#FFF6E3",
          200: "#F6DFB0",
          300: "#E8B968",
          400: "#C9933E",
          500: "#8F6526",
        },
        companion: {
          100: "#E5F0FF",
          200: "#B8D5FF",
          300: "#7EB2FF",
          400: "#4A85E8",
        },
        ember: {
          300: "#EB8A72",
          400: "#D9664C",
        },
      },
      keyframes: {
        "orbit-slow": {
          "0%": { transform: "rotate(0deg)" },
          "100%": { transform: "rotate(360deg)" },
        },
        "orbit-reverse": {
          "0%": { transform: "rotate(360deg)" },
          "100%": { transform: "rotate(0deg)" },
        },
        twinkle: {
          "0%, 100%": { opacity: "0.35" },
          "50%": { opacity: "0.95" },
        },
      },
      animation: {
        "orbit-slow": "orbit-slow 28s linear infinite",
        "orbit-reverse": "orbit-reverse 42s linear infinite",
        twinkle: "twinkle 4.5s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};
export default config;
