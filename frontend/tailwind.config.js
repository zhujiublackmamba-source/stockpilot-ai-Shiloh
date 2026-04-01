/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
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
        mono: ['JetBrains Mono', 'Fira Code', 'monospace'],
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
