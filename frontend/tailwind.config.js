/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      // Fine-grained alpha steps. Without these, classes such as `bg-white/3`
      // (used for every card surface) silently generated no CSS at all.
      opacity: { 2: '0.02', 3: '0.03', 4: '0.04', 6: '0.06', 8: '0.08', 12: '0.12', 15: '0.15' },
      colors: {
        dark: {
          50: '#1a1b1e',
          100: '#141517',
          200: '#0f1011',
          300: '#0a0b0c',
        },
        accent: {
          green: '#00d68f',
          red: '#ff3d71',
          yellow: '#ffaa00',
          blue: '#0095ff',
          purple: '#a855f7',
        },
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', '"PingFang SC"', '"Microsoft YaHei"', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'ui-monospace', 'monospace'],
      },
      animation: {
        'pulse-green': 'pulse-green 1s ease-in-out',
        'pulse-red': 'pulse-red 1s ease-in-out',
        'slide-in': 'slide-in 0.3s ease-out',
        'number-roll': 'number-roll 0.5s ease-out',
      },
      keyframes: {
        'pulse-green': {
          '0%, 100%': { backgroundColor: 'transparent' },
          '50%': { backgroundColor: 'rgba(0, 214, 143, 0.15)' },
        },
        'pulse-red': {
          '0%, 100%': { backgroundColor: 'transparent' },
          '50%': { backgroundColor: 'rgba(255, 61, 113, 0.15)' },
        },
        'slide-in': {
          '0%': { opacity: '0', transform: 'translateY(-8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
    },
  },
  plugins: [],
}
