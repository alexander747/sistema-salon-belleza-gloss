import { describe, it, expect, afterEach } from 'vitest';
import { useEffect } from 'react';
import { render, waitFor } from '@testing-library/react';
import { ThemeProvider, useThemeMode } from '../ThemeContext';

function BrandingProbe() {
  const { setBranding } = useThemeMode();
  useEffect(() => {
    setBranding({
      colorPrimario: '#FFFFFF',
      colorSecundario: '#EEEEEE',
      colorDominante: '#FFFFFF',
    });
  }, [setBranding]);
  return null;
}

describe('ThemeContext — light theme contrast', () => {
  afterEach(() => {
    document.documentElement.style.removeProperty('--accent');
    document.documentElement.style.removeProperty('--brand-dominant-soft');
    localStorage.removeItem('luxe-theme-mode');
  });

  it('darkens a white brand accent so it is visible on the light background', async () => {
    localStorage.setItem('luxe-theme-mode', 'light');
    render(
      <ThemeProvider>
        <BrandingProbe />
      </ThemeProvider>,
    );

    await waitFor(() => {
      const accent = document.documentElement.style.getPropertyValue('--accent');
      expect(accent).not.toBe('rgb(255, 255, 255)');
      expect(accent).not.toBe('#FFFFFF');
      expect(accent.length).toBeGreaterThan(0);
    });
  });
});
