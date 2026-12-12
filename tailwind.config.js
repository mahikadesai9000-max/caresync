/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        teal: {
          DEFAULT: '#0E7C74',
          dark: '#0A5B55',
          light: '#E1F2EF',
          50: '#F0F9F8',
        },
        ink: {
          DEFAULT: '#123331',
          soft: '#4E6866',
          faint: '#8A9E9C',
        }
      },
      fontFamily: {
        serif: ['Fraunces', 'serif'],
        sans: ['Work Sans', 'sans-serif'],
      }
    },
  },
  plugins: [],
}
