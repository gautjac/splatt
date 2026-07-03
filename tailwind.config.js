/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Orbitron"', "system-ui", "sans-serif"],
        mono: ['"Space Mono"', "ui-monospace", "monospace"],
        body: ['"Inter"', "system-ui", "sans-serif"],
      },
      colors: {
        // observatory / deep-space planetarium
        void: {
          900: "#03040c",
          800: "#05060f",
          700: "#0a0d1e",
          600: "#111634",
          line: "#1e2653",
        },
        aurora: {
          cyan: "#5cf2ff",
          blue: "#4b7bff",
          violet: "#a78bff",
          magenta: "#ff6ad5",
        },
        ink: {
          bright: "#eaf2ff",
          soft: "#aeb9e0",
          dim: "#6b76a8",
        },
      },
      boxShadow: {
        glow: "0 0 24px rgba(92,242,255,0.35)",
        "glow-lg": "0 0 60px rgba(92,242,255,0.28)",
      },
    },
  },
  plugins: [],
};
