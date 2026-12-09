import React, { createContext, useContext, useState, useMemo, useEffect, useCallback, ReactNode } from 'react';
import { createTheme, ThemeProvider as MuiThemeProvider, alpha, darken, lighten } from '@mui/material/styles';
import { PaletteMode } from '@mui/material';
import CssBaseline from '@mui/material/CssBaseline';
import baseTheme from '../theme';

/** White-label branding loaded from the logged-in salon. */
export interface SalonBranding {
  /** 10% accent: buttons, active nav, highlights. */
  colorPrimario?: string | null;
  /** 30% secondary: chips, borders, secondary surfaces. */
  colorSecundario?: string | null;
  /** 60% dominant: page backdrop tint (kept subtle for readability). */
  colorDominante?: string | null;
}

interface ThemeContextType {
  mode: PaletteMode;
  toggleColorMode: () => void;
  setColorMode: (mode: PaletteMode) => void;
  branding: SalonBranding;
  setBranding: (branding: SalonBranding) => void;
}

const DEFAULT_PRIMARY = '#D4A853';
const DEFAULT_SECONDARY = '#E8C879';

const ThemeContext = createContext<ThemeContextType>({
  mode: 'dark',
  toggleColorMode: () => {},
  setColorMode: () => {},
  branding: {},
  setBranding: () => {},
});

export const useThemeMode = () => useContext(ThemeContext);

function channel(color: string): [number, number, number] {
  // MUI's darken()/lighten() return `rgb(r, g, b)`, while salon colors arrive
  // as hex. Support both so the contrast loop never produces NaN.
  const rgb = /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/i.exec(color);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return [
    parseInt(color.slice(1, 3), 16),
    parseInt(color.slice(3, 5), 16),
    parseInt(color.slice(5, 7), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = channel(hex).map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: string, b: string): number {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Picks the text color with the most contrast against a background. */
function readableText(color: string): string {
  const normalized = /^#[0-9a-fA-F]{6}$/.test(color) ? color : DEFAULT_PRIMARY;
  // `color` may be an rgb() produced by darken/lighten; parse it too.
  const candidate = /^rgba?\(/i.test(color) ? color : normalized;
  return contrastRatio(candidate, '#000000') >= contrastRatio(candidate, '#FFFFFF')
    ? '#000000'
    : '#FFFFFF';
}

function isValidHex(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

/**
 * A brand color can be white (or almost white). As a text/icon color on a
 * light theme it would be invisible, so walk its luminance until it reaches
 * WCAG AA (4.5:1) against the page background. This only affects the theme
 * accent, never the saved brand color.
 */
function accessibleAccent(primary: string, mode: PaletteMode): string {
  const background = mode === 'light' ? '#F5F0EB' : '#070709';
  let candidate = primary;
  for (let i = 0; i < 14 && contrastRatio(candidate, background) < 4.5; i += 1) {
    candidate = mode === 'light' ? darken(candidate, 0.12) : lighten(candidate, 0.12);
  }
  return candidate;
}

export const ThemeProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [mode, setMode] = useState<PaletteMode>(() => {
    const stored = localStorage.getItem('luxe-theme-mode');
    return (stored === 'light' || stored === 'dark') ? stored : 'dark';
  });
  const [branding, setBrandingState] = useState<SalonBranding>({});

  const primary = isValidHex(branding.colorPrimario) ? branding.colorPrimario : DEFAULT_PRIMARY;
  const secondary = isValidHex(branding.colorSecundario) ? branding.colorSecundario : DEFAULT_SECONDARY;
  const dominant = isValidHex(branding.colorDominante) ? branding.colorDominante : null;
  const accent = accessibleAccent(primary, mode);
  const muiSecondary = mode === 'light' ? darken(secondary, 0.22) : secondary;

  useEffect(() => {
    localStorage.setItem('luxe-theme-mode', mode);
    document.documentElement.dataset.theme = mode;
  }, [mode]);

  // Keep the CSS Modules (globals.css) in sync with the salon brand. The
  // dominant color is intentionally a soft backdrop tint, not a full repaint:
  // a 60% strong color behind every card would hurt readability.
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--accent-dark', mode === 'light' ? darken(accent, 0.15) : darken(accent, 0.15));
    root.style.setProperty('--accent-hover', mode === 'light' ? darken(accent, 0.12) : lighten(accent, 0.15));
    root.style.setProperty('--accent-glow', alpha(accent, 0.25));
    root.style.setProperty('--accent-subtle', alpha(accent, 0.08));
    root.style.setProperty('--border-glow', alpha(accent, 0.15));
    root.style.setProperty(
      '--brand-dominant-soft',
      dominant ? alpha(dominant, mode === 'light' ? 0.32 : 0.2) : 'transparent',
    );
    root.style.setProperty('--brand-secondary-soft', alpha(muiSecondary, 0.14));
  }, [accent, dominant, muiSecondary, mode]);

  const setBranding = useCallback((next: SalonBranding) => {
    setBrandingState(next ?? {});
  }, []);

  const toggleColorMode = useCallback(() => {
    setMode((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setColorMode = useCallback((next: PaletteMode) => {
    setMode(next);
  }, []);

  const theme = useMemo(() => createTheme({
    ...baseTheme,
    palette: {
      mode,
      primary: { main: accent, contrastText: readableText(accent) },
      secondary: { main: muiSecondary, contrastText: readableText(muiSecondary) },
      // Align MUI with the CSS variables declared in globals.css so cards,
      // drawers and page backgrounds stop using two different palettes.
      ...(mode === 'dark'
        ? {
            background: { default: '#070709', paper: '#16161e' },
            text: { primary: '#ece8e0', secondary: '#8c8894' },
            divider: '#2a2a36',
            error: { main: '#E0556A' },
            success: { main: '#5CBA7B' },
            warning: { main: '#D4A853' },
          }
        : {
            background: { default: '#F5F0EB', paper: '#FFFFFF' },
            text: { primary: '#1A1A2E', secondary: '#555566' },
            divider: '#E0D8CC',
            error: { main: '#B42318' },
            success: { main: '#2E7D32' },
            warning: { main: '#8A6415' },
          }),
    },
  }), [mode, accent, muiSecondary]);

  const value = useMemo(
    () => ({ mode, toggleColorMode, setColorMode, branding, setBranding }),
    [mode, toggleColorMode, setColorMode, branding, setBranding],
  );

  return (
    <ThemeContext.Provider value={value}>
      <MuiThemeProvider theme={theme}>
        <CssBaseline />
        {children}
      </MuiThemeProvider>
    </ThemeContext.Provider>
  );
};
