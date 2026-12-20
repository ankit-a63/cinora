/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}', '../shared/**/*.{js,ts}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['"Plus Jakarta Sans"', '"Inter"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        cinema: {
          black: '#07070b',
          deep: '#0b0b12',
          surface: '#11121a',
          elevated: '#171824',
          border: 'rgba(255, 255, 255, 0.08)',
          violet: '#7c3aed',
          'violet-soft': '#a78bfa',
          blue: '#3b82f6',
          cyan: '#38bdf8',
        },
      },
      boxShadow: {
        glow: '0 0 60px -15px rgba(124, 58, 237, 0.45)',
        'glow-blue': '0 0 60px -15px rgba(56, 189, 248, 0.35)',
        glass: '0 24px 64px -20px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.08)',
      },
    },
  },
  plugins: [],
};
