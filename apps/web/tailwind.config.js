/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['selector', '[data-theme="dark"]'],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: 'var(--ep-color-bg)',
        surface: 'var(--ep-color-surface)',
        'surface-alt': 'var(--ep-color-surface-alt)',
        text: 'var(--ep-color-text)',
        muted: 'var(--ep-color-text-muted)',
        border: 'var(--ep-color-border)',
        primary: 'var(--ep-color-primary)',
        'primary-hover': 'var(--ep-color-primary-hover)',
        'on-primary': 'var(--ep-color-on-primary)',
        brand: 'var(--ep-color-brand)',
        'on-brand': 'var(--ep-color-on-brand)',
        accent: 'var(--ep-color-accent)',
        success: 'var(--ep-color-success)',
        warning: 'var(--ep-color-warning)',
        danger: 'var(--ep-color-danger)',
        info: 'var(--ep-color-info)',
      },
      fontFamily: {
        sans: ['var(--ep-font-sans)'],
        ethiopic: ['var(--ep-font-ethiopic)'],
        mono: ['var(--ep-font-mono)'],
      },
    },
  },
  plugins: [],
};
