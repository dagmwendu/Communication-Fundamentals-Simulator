/**
 * Consistent colorblind-safe (Okabe-Ito derived) signal color palette
 * shared across all plots, legends, and chain stage indicators.
 */

export type SignalRole =
  | 'message'
  | 'carrier'
  | 'modulated'
  | 'noise'
  | 'recovered'
  | 'theory';

export interface SignalPalette {
  message: string;
  carrier: string;
  modulated: string;
  noise: string;
  recovered: string;
  theory: string;
  background: string;
  grid: string;
  axis: string;
  text: string;
  mutedText: string;
  highlight: string;
}

export const LIGHT_PLOT_PALETTE: SignalPalette = {
  message: '#0072B2',    // Deep Blue
  carrier: '#E69F00',    // Warm Amber
  modulated: '#009E73',  // Bluish Green
  noise: '#CC79A7',      // Muted Rose/Magenta
  recovered: '#D55E00',  // Vermilion
  theory: '#475569',     // Slate Dashed Overlay
  background: '#FFFFFF',
  grid: '#E2E8F0',
  axis: '#64748B',
  text: '#0F172A',
  mutedText: '#475569',
  highlight: '#0284C7',
};

export const DARK_PLOT_PALETTE: SignalPalette = {
  message: '#56B4E9',    // Sky Blue
  carrier: '#F0E442',    // High-contrast Yellow
  modulated: '#22C58B',  // Mint Green
  noise: '#E28CBF',      // Soft Rose
  recovered: '#FB923C',  // Bright Orange
  theory: '#CBD5E1',     // Light Slate Dashed Overlay
  background: '#0F172A',
  grid: '#1E293B',
  axis: '#94A3B8',
  text: '#F1F5F9',
  mutedText: '#94A3B8',
  highlight: '#38BDF8',
};

export const SIGNAL_ROLE_LABELS: Record<SignalRole, string> = {
  message: 'Message m(t)',
  carrier: 'Carrier c(t)',
  modulated: 'Modulated s(t)',
  noise: 'Noise n(t)',
  recovered: 'Recovered m̂(t)',
  theory: 'Theoretical curve',
};

export function getPlotPalette(theme: 'light' | 'dark'): SignalPalette {
  return theme === 'dark' ? DARK_PLOT_PALETTE : LIGHT_PLOT_PALETTE;
}
