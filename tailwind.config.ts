import type { Config } from 'tailwindcss';

/** A palette whose shades are CSS variables (src/theme.css), so `.dark` can swap them. */
const themed = (name: string, shades: number[]) =>
  Object.fromEntries(shades.map((s) => [s, `rgb(var(--${name}-${s}) / <alpha-value>)`]));

const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  // `dark` on <html> (src/theme.ts). Most components need no `dark:` classes: the
  // palettes below flip in dark mode.
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Panels, cards, inputs: white in light mode. (`white` itself stays white,
        // for text on coloured buttons.)
        surface: 'rgb(var(--surface) / <alpha-value>)',
        slate: themed('slate', [...SHADES, 950]),
        red: themed('red', SHADES),
        amber: themed('amber', SHADES),
        sky: themed('sky', SHADES),
        pink: themed('pink', SHADES),
        green: themed('green', SHADES),
        brand: themed('brand', [50, 100, 500, 600, 700]),
        // Semantic tokens (src/theme.css): prefer these in components.
        fg: {
          DEFAULT: 'rgb(var(--fg) / <alpha-value>)',
          muted: 'rgb(var(--fg-muted) / <alpha-value>)',
          subtle: 'rgb(var(--fg-subtle) / <alpha-value>)',
        },
        line: {
          DEFAULT: 'rgb(var(--line) / <alpha-value>)',
          strong: 'rgb(var(--line-strong) / <alpha-value>)',
        },
        sunken: 'rgb(var(--sunken) / <alpha-value>)',
        accent: {
          DEFAULT: 'rgb(var(--accent) / <alpha-value>)',
          hover: 'rgb(var(--accent-hover) / <alpha-value>)',
          fg: 'rgb(var(--on-accent) / <alpha-value>)',
        },
        danger: {
          DEFAULT: 'rgb(var(--danger) / <alpha-value>)',
          hover: 'rgb(var(--danger-hover) / <alpha-value>)',
          fg: 'rgb(var(--on-danger) / <alpha-value>)',
        },
        focus: 'rgb(var(--focus) / <alpha-value>)',
        // Admin console identity (logo navy and globe blue).
        admin: {
          nav: 'rgb(var(--admin-nav) / <alpha-value>)',
          'nav-fg': 'rgb(var(--admin-nav-fg) / <alpha-value>)',
          'nav-muted': 'rgb(var(--admin-nav-muted) / <alpha-value>)',
          marker: 'rgb(var(--admin-marker) / <alpha-value>)',
          accent: 'rgb(var(--admin-accent) / <alpha-value>)',
        },
      },
      // Defaults go into Tailwind's base styles, where `<alpha-value>` isn't filled in.
      ringOffsetColor: {
        DEFAULT: 'rgb(var(--surface))',
      },
      borderColor: {
        DEFAULT: 'rgb(var(--line))',
      },
    },
  },
  plugins: [],
} satisfies Config;
