/** @type {import('tailwindcss').Config} */
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      // Semantic colours, light and dark (src/index.css). Name what a colour is for, never its hue.
      colors: {
        canvas: token('canvas'),       // the page behind everything
        surface: token('surface'),     // cards, panels, the sidebar
        'surface-2': token('surface-2'), // a step in from surface: hover, inset, selected rows
        line: token('line'),           // borders and dividers
        fg: token('fg'),               // main text
        muted: token('muted'),         // secondary text
        accent: token('accent'),       // the one action colour
        'on-accent': token('on-accent'), // text on accent, ok and danger fills
        ok: token('ok'),
        warn: token('warn'),
        danger: token('danger'),
        info: token('info'),
      },
      // No font is downloaded: Inter when installed, else the system font. Mono is for code only.
      fontFamily: {
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'system-ui', 'sans-serif'],
      },
      // The type scale. `micro` is for badges and labels only; content text is `xs` (12 px) or larger.
      fontSize: {
        micro: ['0.6875rem', { lineHeight: '1rem', letterSpacing: '0.01em' }],
        display: ['1.75rem', { lineHeight: '2.125rem', letterSpacing: '-0.02em', fontWeight: '650' }],
        title: ['1.25rem', { lineHeight: '1.75rem', letterSpacing: '-0.015em', fontWeight: '600' }],
        heading: ['1rem', { lineHeight: '1.5rem', letterSpacing: '-0.01em', fontWeight: '600' }],
      },
      borderRadius: {
        control: '0.625rem', // buttons, inputs
        card: '1rem',        // cards, dialogs
      },
      boxShadow: {
        card: '0 1px 2px rgb(15 23 42 / 0.04), 0 1px 3px rgb(15 23 42 / 0.05)',
        // Dialogs, menus, the command palette: lifted off the page.
        pop: '0 10px 30px -8px rgb(15 23 42 / 0.25), 0 4px 10px -4px rgb(15 23 42 / 0.12)',
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4,0,0.6,1) infinite',
      },
    },
  },
  plugins: [],
};
