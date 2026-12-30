/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        pine: {
          50: '#eef6f1', 100: '#d9ece1', 200: '#b3d6c3', 300: '#7fb79c',
          400: '#3f9473', 500: '#12936f', 600: '#0e7a5f', 700: '#0e5540',
          800: '#0b3d2e', 900: '#07281d', 950: '#06231a',
        },
        gold: {
          50: '#fdf6e3', 100: '#fdeecb', 200: '#fbd97e', 300: '#fbbf24',
          400: '#f59e0b', 500: '#d97706', 600: '#b45309', 700: '#92400e',
        },
        cream: '#faf6ee',
        paper: '#fffdf8',
        ink: '#14231d',
        world: { ink: '#100e2e', indigo: '#1e1b4b', violet: '#7c3aed', sapphire: '#2563eb', rose: '#e11d63', coral: '#f0643c', teal: '#0d9488' },
        brand: {
          50: '#eef6f1', 100: '#d9ece1', 500: '#0e7a5f',
          600: '#0e5540', 700: '#0b3d2e', 800: '#07281d', 900: '#06231a',
        },
      },
      fontFamily: {
        display: ['Fraunces', 'Georgia', 'serif'],
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'],
      },
      boxShadow: {
        soft: '0 1px 2px rgba(10,8,40,.16), 0 16px 36px -18px rgba(10,8,40,.55)',
        lift: '0 2px 4px rgba(10,8,40,.18), 0 28px 52px -22px rgba(10,8,40,.65)',
        glow: '0 0 0 4px rgba(245,158,11,.25), 0 16px 32px -14px rgba(217,119,6,.7)',
        orb: '0 14px 28px -10px rgba(11,61,46,.7), inset 0 2px 0 rgba(255,255,255,.45), inset 0 -3px 0 rgba(0,0,0,.18)',
      },
      borderRadius: { '4xl': '2rem' },
    },
  },
  plugins: [],
}
