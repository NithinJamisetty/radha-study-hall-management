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
        soft: '0 1px 2px rgba(11,61,46,.05), 0 12px 32px -18px rgba(11,61,46,.35)',
        lift: '0 2px 4px rgba(11,61,46,.06), 0 24px 48px -22px rgba(11,61,46,.45)',
        glow: '0 0 0 4px rgba(245,158,11,.25), 0 16px 32px -14px rgba(217,119,6,.7)',
        orb: '0 14px 28px -10px rgba(11,61,46,.7), inset 0 2px 0 rgba(255,255,255,.45), inset 0 -3px 0 rgba(0,0,0,.18)',
      },
      borderRadius: { '4xl': '2rem' },
    },
  },
  plugins: [],
}
