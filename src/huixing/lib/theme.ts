import {
  DARK_PALETTES,
  LIGHT_PALETTES,
  THEME_PALETTES,
  isDarkPalette,
  isLightPalette,
  type DarkPalette,
  type LightPalette,
  type PaletteName,
  type ThemeMode,
} from './themePalettes';
import glassDefaultBackgroundImage from '../assets/themes/glass-xianxia-generated.png';

export const THEME_STORAGE_KEY = 'lovioa:theme';
export const GLASS_BACKGROUND_STORAGE_KEY = 'lovioa:glass-background-image';
export const GLASS_TEXT_COLORS_STORAGE_KEY = 'lovioa:glass-text-colors';
const LEGACY_THEME_STORAGE_KEY = 'fangxinjuhui:theme';
const LEGACY_GLASS_BACKGROUND_STORAGE_KEY = 'fangxinjuhui:glass-background-image';
const LEGACY_GLASS_TEXT_COLORS_STORAGE_KEY = 'fangxinjuhui:glass-text-colors';
export const GLASS_DEFAULT_BACKGROUND_IMAGE = glassDefaultBackgroundImage;
export const GLASS_BACKGROUND_CHANGE_EVENT = 'theme:glass-background-change';
export const GLASS_TEXT_COLORS_CHANGE_EVENT = 'theme:glass-text-colors-change';
export type { DarkPalette, LightPalette, PaletteName, ThemeMode };
export type ThemePreference = ThemeMode | PaletteName | 'system';

export type GlassTextColorKey = 'primary' | 'secondary' | 'tertiary' | 'accent';
export type GlassTextColors = Record<GlassTextColorKey, string>;

const DEFAULT_GLASS_TEXT_COLORS: GlassTextColors = {
  primary: THEME_PALETTES['dark-glass'].text,
  secondary: THEME_PALETTES['dark-glass'].textSecondary,
  tertiary: THEME_PALETTES['dark-glass'].textTertiary,
  accent: THEME_PALETTES['dark-glass'].accent,
};

function readMigratedStorageValue(primaryKey: string, legacyKey: string): string | null {
  const primary = localStorage.getItem(primaryKey);
  if (primary !== null) return primary;
  const legacy = localStorage.getItem(legacyKey);
  if (legacy !== null) {
    localStorage.setItem(primaryKey, legacy);
  }
  return legacy;
}

const THEME_VARIABLE_KEYS = [
  '--color-bg-primary',
  '--color-bg-secondary',
  '--color-bg-tertiary',
  '--color-bg-elevated',
  '--color-bg-hover',
  '--color-bg-primary-solid',
  '--color-bg-secondary-solid',
  '--color-bg-tertiary-solid',
  '--color-popup-surface',
  '--color-popup-surface-workspace',
  '--color-workspace-canvas',
  '--color-workspace-selected',
  '--color-surface-selection',
  '--theme-background-overlay',
  '--theme-surface-blur',
  '--theme-glass-border',
  '--theme-glass-highlight',
  '--theme-glass-shadow',
  '--theme-glass-text-shadow',
  '--theme-glass-text-shadow-strong',
  '--color-manuscript-page',
  '--color-manuscript-toolbar',
  '--color-manuscript-reading',
  '--color-manuscript-reading-card',
  '--color-manuscript-reading-input',
  '--color-manuscript-rail',
  '--color-manuscript-rail-card',
  '--color-manuscript-rail-hover',
  '--color-manuscript-rail-text',
  '--color-manuscript-rail-secondary',
  '--color-manuscript-rail-muted',
  '--color-manuscript-rail-border',
  '--color-manuscript-rail-border-strong',
  '--color-manuscript-reading-text',
  '--color-manuscript-reading-secondary',
  '--color-manuscript-reading-muted',
  '--color-manuscript-reading-border',
  '--color-manuscript-accent',
  '--color-manuscript-accent-hover',
  '--color-border-hairline',
  '--color-border-subtle',
  '--color-border-default',
  '--color-border-strong',
  '--color-text-primary',
  '--color-text-secondary',
  '--color-text-tertiary',
  '--color-text-muted',
  '--color-text-inverse',
  '--color-accent',
  '--color-accent-hover',
  '--color-accent-contrast',
  '--color-accent-muted',
  '--color-accent-border',
  '--color-on-solid',
  '--color-success',
  '--color-success-hover',
  '--color-success-muted',
  '--color-warning',
  '--color-warning-hover',
  '--color-warning-muted',
  '--color-danger',
  '--color-danger-hover',
  '--color-danger-muted',
  '--color-info',
  '--color-info-hover',
  '--color-info-muted',
  '--color-overlay',
  '--color-overlay-soft',
  '--color-overlay-medium',
  '--color-overlay-strong',
  '--color-overlay-heavy',
  '--color-overlay-control-bg',
  '--color-overlay-foreground',
  '--color-overlay-foreground-strong',
  '--color-overlay-foreground-muted',
  '--color-overlay-foreground-subtle',
  '--color-overlay-foreground-faint',
  '--color-media-overlay',
  '--color-media-overlay-strong',
  '--color-media-panel',
  '--color-media-panel-strong',
  '--color-media-border',
  '--color-media-border-strong',
  '--color-media-highlight',
  '--color-media-control-bg',
  '--color-media-control-bg-strong',
  '--color-media-control-bg-hover',
  '--color-media-control-border',
  '--color-media-control-border-strong',
  '--color-media-text-primary',
  '--color-media-text-strong',
  '--color-media-text-secondary',
  '--color-media-text-tertiary',
  '--color-media-caption-gradient',
  '--color-focus-ring',
  '--color-focus-ring-strong',
  '--shadow-focus',
  '--color-glass-preview-overlay',
  '--color-glass-preview-shadow',
  '--project-cover-saturation',
  '--project-cover-lightness',
  '--shadow-color',
  '--color-inset-top',
  '--shadow-xs',
  '--shadow-sm',
  '--shadow-md',
  '--shadow-lg',
  '--shadow-xl',
  '--shadow-2xl',
  '--shadow-popover',
  '--shadow-overlay',
  '--color-scrollbar-thumb',
  '--color-scrollbar-thumb-hover',
] as const;

type ThemeVariableKey = typeof THEME_VARIABLE_KEYS[number];
type ThemeVariables = Record<ThemeVariableKey, string>;

const mix = (color: string, amount: number, withColor = 'transparent'): string =>
  `color-mix(in srgb, ${color} ${amount}%, ${withColor})`;

const MAX_GLASS_BACKGROUND_LENGTH = 5_000_000;

function normalizeGlassBackgroundImage(value: string | null | undefined): string {
  const trimmed = value?.trim() || '';
  if (!trimmed || trimmed.length > MAX_GLASS_BACKGROUND_LENGTH) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^data:image\/(?:png|jpe?g|webp|gif);base64,/i.test(trimmed)) return trimmed;
  if (/^data:image\/svg\+xml(?:;[^,]*)?,/i.test(trimmed)) return trimmed;
  if (/^\/(?:src\/assets|assets)\/[^?\s]+(?:\?.*)?$/i.test(trimmed)) return trimmed;
  if (/^\/(?:api\/)?(?:output|uploads)\/[^?\s]+(?:\?.*)?$/i.test(trimmed)) return trimmed;
  return '';
}

function normalizeGlassTextColor(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return /^#[\da-f]{6}$/i.test(trimmed) ? trimmed.toLowerCase() : null;
}

function getReadableTextColor(background: string): string {
  const normalized = normalizeGlassTextColor(background);
  if (!normalized) return '#07101c';

  const channels = [1, 3, 5].map((offset) => {
    const channel = Number.parseInt(normalized.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  const lightContrast = 1.05 / (luminance + 0.05);
  const darkContrast = (luminance + 0.05) / 0.05;

  return lightContrast >= darkContrast ? '#f7faff' : '#07101c';
}

function isGlassTextColorKey(value: string): value is GlassTextColorKey {
  return value === 'primary'
    || value === 'secondary'
    || value === 'tertiary'
    || value === 'accent';
}

export function getGlassTextColors(): GlassTextColors {
  try {
    const raw = readMigratedStorageValue(
      GLASS_TEXT_COLORS_STORAGE_KEY,
      LEGACY_GLASS_TEXT_COLORS_STORAGE_KEY,
    );
    if (!raw) return { ...DEFAULT_GLASS_TEXT_COLORS };
    const stored = JSON.parse(raw) as Record<string, unknown>;
    const next = { ...DEFAULT_GLASS_TEXT_COLORS };

    for (const [key, value] of Object.entries(stored)) {
      if (!isGlassTextColorKey(key)) continue;
      const normalized = normalizeGlassTextColor(value);
      if (normalized) next[key] = normalized;
    }

    return next;
  } catch {
    return { ...DEFAULT_GLASS_TEXT_COLORS };
  }
}

function applyCurrentGlassTheme(): void {
  const root = document.documentElement;
  if (
    root.getAttribute('data-theme') !== 'dark'
    || root.getAttribute('data-dark-palette') !== 'dark-glass'
  ) {
    return;
  }

  const lightPalette = root.getAttribute('data-light-palette');
  applyTheme(
    'dark',
    isLightPalette(lightPalette) ? lightPalette : LIGHT_PALETTES[0],
    'dark-glass',
  );
}

export function setGlassTextColors(
  colors: Partial<GlassTextColors> | null,
): boolean {
  if (colors) {
    for (const [key, value] of Object.entries(colors)) {
      if (!isGlassTextColorKey(key) || !normalizeGlassTextColor(value)) return false;
    }
  }

  try {
    if (colors === null) {
      localStorage.removeItem(GLASS_TEXT_COLORS_STORAGE_KEY);
      localStorage.removeItem(LEGACY_GLASS_TEXT_COLORS_STORAGE_KEY);
    } else {
      const next = getGlassTextColors();
      for (const key of Object.keys(colors) as GlassTextColorKey[]) {
        const normalized = normalizeGlassTextColor(colors[key]);
        if (normalized) next[key] = normalized;
      }
      localStorage.setItem(GLASS_TEXT_COLORS_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    return false;
  }

  applyCurrentGlassTheme();
  window.dispatchEvent(new CustomEvent(GLASS_TEXT_COLORS_CHANGE_EVENT));
  return true;
}

export function getGlassBackgroundImage(): string {
  try {
    return normalizeGlassBackgroundImage(readMigratedStorageValue(
      GLASS_BACKGROUND_STORAGE_KEY,
      LEGACY_GLASS_BACKGROUND_STORAGE_KEY,
    ));
  } catch {
    return '';
  }
}

export function applyGlassBackgroundImage(value = getGlassBackgroundImage()): void {
  const root = document.documentElement;
  const normalized = normalizeGlassBackgroundImage(value);
  root.style.setProperty(
    '--theme-background-image',
    normalized
      ? `url(${JSON.stringify(normalized)})`
      : `url(${JSON.stringify(GLASS_DEFAULT_BACKGROUND_IMAGE)})`,
  );
}

export function setGlassBackgroundImage(value: string | null): boolean {
  const normalized = normalizeGlassBackgroundImage(value);
  if (value && !normalized) return false;

  try {
    if (normalized) {
      localStorage.setItem(GLASS_BACKGROUND_STORAGE_KEY, normalized);
    } else {
      localStorage.removeItem(GLASS_BACKGROUND_STORAGE_KEY);
      localStorage.removeItem(LEGACY_GLASS_BACKGROUND_STORAGE_KEY);
    }
  } catch {
    return false;
  }

  applyGlassBackgroundImage(normalized);
  window.dispatchEvent(new CustomEvent(GLASS_BACKGROUND_CHANGE_EVENT));
  return true;
}

function getThemeVariables(mode: ThemeMode, paletteName: PaletteName): ThemeVariables {
  const palette = THEME_PALETTES[paletteName];
  if (!palette || palette.mode !== mode) {
    throw new Error(`Palette "${paletteName}" does not belong to the "${mode}" theme.`);
  }

  const { semantic } = palette;
  const { effects } = palette;
  const inverse = effects.inverse;
  const overlay = (amount: number) => mix(effects.overlay.color, amount);
  const muted = (color: string, amount: number) => mix(color, amount);
  const shadowEdge = `inset 0 1px 0 ${mix(effects.shadow.edgeColor, effects.shadow.edge)}`;
  const glassText = paletteName === 'dark-glass' ? getGlassTextColors() : null;
  const primaryText = glassText?.primary || palette.text;
  const secondaryText = glassText?.secondary || palette.textSecondary;
  const tertiaryText = glassText?.tertiary || palette.textTertiary;
  const accent = glassText?.accent || palette.accent;
  const accentHover = glassText
    ? glassText.accent === palette.accent
      ? palette.accentHover
      : mix(accent, 84, '#ffffff')
    : palette.accentHover;
  const accentContrast = glassText
    ? getReadableTextColor(accent)
    : inverse;
  const manuscript = glassText
    ? {
      ...palette.manuscript,
      railText: primaryText,
      railSecondary: secondaryText,
      railMuted: tertiaryText,
      readingText: primaryText,
      readingSecondary: secondaryText,
      readingMuted: tertiaryText,
      accent,
      accentHover,
    }
    : palette.manuscript;
  const glass = palette.glass;

  return {
    '--color-bg-primary': glass?.page || palette.page,
    '--color-bg-secondary': glass?.content || palette.content,
    '--color-bg-tertiary': glass?.panel || palette.panel,
    '--color-bg-elevated': glass?.card || palette.card,
    '--color-bg-hover': glass?.hover || palette.hover,
    // Full-screen workbenches need an opaque base so glass surfaces cannot
    // reveal the page underneath them.
    '--color-bg-primary-solid': palette.page,
    '--color-bg-secondary-solid': palette.content,
    '--color-bg-tertiary-solid': palette.panel,
    // Popover surfaces stay opaque even when the surrounding palette uses glass colors.
    '--color-popup-surface': semantic.surface.popup,
    '--color-popup-surface-workspace': semantic.surface.popupWorkspace,
    '--color-workspace-canvas': semantic.surface.workspaceCanvas,
    '--color-workspace-selected': semantic.surface.workspaceSelected,
    '--color-surface-selection': semantic.focus.selection,
    '--theme-background-overlay': semantic.glass.backgroundOverlay,
    '--theme-surface-blur': glass?.surfaceBlur || '0px',
    '--theme-glass-border': glass?.surfaceBorder || 'transparent',
    '--theme-glass-highlight': glass?.surfaceHighlight || 'transparent',
    '--theme-glass-shadow': glass?.surfaceShadow || 'transparent',
    '--theme-glass-text-shadow': semantic.glass.textShadow,
    '--theme-glass-text-shadow-strong': semantic.glass.textShadowStrong,
    '--color-manuscript-page': manuscript.page,
    '--color-manuscript-toolbar': manuscript.toolbar,
    '--color-manuscript-reading': manuscript.reading,
    '--color-manuscript-reading-card': manuscript.readingCard,
    '--color-manuscript-reading-input': manuscript.readingInput,
    '--color-manuscript-rail': manuscript.rail,
    '--color-manuscript-rail-card': manuscript.railCard,
    '--color-manuscript-rail-hover': manuscript.railHover,
    '--color-manuscript-rail-text': manuscript.railText,
    '--color-manuscript-rail-secondary': manuscript.railSecondary,
    '--color-manuscript-rail-muted': manuscript.railMuted,
    '--color-manuscript-rail-border': manuscript.railBorder,
    '--color-manuscript-rail-border-strong': manuscript.railBorderStrong,
    '--color-manuscript-reading-text': manuscript.readingText,
    '--color-manuscript-reading-secondary': manuscript.readingSecondary,
    '--color-manuscript-reading-muted': manuscript.readingMuted,
    '--color-manuscript-reading-border': manuscript.readingBorder,
    '--color-manuscript-accent': manuscript.accent,
    '--color-manuscript-accent-hover': manuscript.accentHover,
    '--color-border-hairline': mix(effects.border.color, effects.border.hairline),
    '--color-border-subtle': mix(effects.border.color, effects.border.subtle),
    '--color-border-default': mix(effects.border.color, effects.border.normal),
    '--color-border-strong': mix(effects.border.color, effects.border.strong),
    '--color-text-primary': primaryText,
    '--color-text-secondary': secondaryText,
    '--color-text-tertiary': tertiaryText,
    '--color-text-muted': palette.textMuted,
    '--color-text-inverse': inverse,
    '--color-accent': accent,
    '--color-accent-hover': accentHover,
    '--color-accent-contrast': accentContrast,
    '--color-accent-muted': muted(accent, 12),
    '--color-accent-border': muted(accent, 28),
    '--color-on-solid': inverse,
    '--color-success': semantic.status.success,
    '--color-success-hover': semantic.status.successHover,
    '--color-success-muted': muted(semantic.status.success, 12),
    '--color-warning': semantic.status.warning,
    '--color-warning-hover': semantic.status.warningHover,
    '--color-warning-muted': muted(semantic.status.warning, 12),
    '--color-danger': semantic.status.danger,
    '--color-danger-hover': semantic.status.dangerHover,
    '--color-danger-muted': muted(semantic.status.danger, 12),
    '--color-info': semantic.status.info,
    '--color-info-hover': semantic.status.infoHover,
    '--color-info-muted': muted(semantic.status.info, 12),
    '--color-overlay': overlay(effects.overlay.base),
    '--color-overlay-soft': overlay(effects.overlay.soft),
    '--color-overlay-medium': overlay(effects.overlay.medium),
    '--color-overlay-strong': overlay(effects.overlay.strong),
    '--color-overlay-heavy': overlay(effects.overlay.heavy),
    '--color-overlay-control-bg': semantic.overlay.controlBackground,
    '--color-overlay-foreground': semantic.overlay.foreground,
    '--color-overlay-foreground-strong': semantic.overlay.foregroundStrong,
    '--color-overlay-foreground-muted': semantic.overlay.foregroundMuted,
    '--color-overlay-foreground-subtle': semantic.overlay.foregroundSubtle,
    '--color-overlay-foreground-faint': semantic.overlay.foregroundFaint,
    '--color-media-overlay': semantic.overlay.media,
    '--color-media-overlay-strong': semantic.overlay.mediaStrong,
    '--color-media-panel': semantic.surface.mediaPanel,
    '--color-media-panel-strong': semantic.surface.mediaPanelStrong,
    '--color-media-border': semantic.media.border,
    '--color-media-border-strong': semantic.media.borderStrong,
    '--color-media-highlight': semantic.media.highlight,
    '--color-media-control-bg': semantic.media.controlBackground,
    '--color-media-control-bg-strong': semantic.media.controlBackgroundStrong,
    '--color-media-control-bg-hover': semantic.media.controlBackgroundHover,
    '--color-media-control-border': semantic.media.controlBorder,
    '--color-media-control-border-strong': semantic.media.controlBorderStrong,
    '--color-media-text-primary': semantic.media.textPrimary,
    '--color-media-text-strong': semantic.media.textStrong,
    '--color-media-text-secondary': semantic.media.textSecondary,
    '--color-media-text-tertiary': semantic.media.textTertiary,
    '--color-media-caption-gradient': semantic.media.captionGradient,
    '--color-focus-ring': semantic.focus.ring,
    '--color-focus-ring-strong': semantic.focus.ringStrong,
    '--shadow-focus': semantic.focus.shadow,
    '--color-glass-preview-overlay': semantic.glass.previewOverlay,
    '--color-glass-preview-shadow': semantic.glass.previewShadow,
    '--project-cover-saturation': semantic.cover.saturation,
    '--project-cover-lightness': semantic.cover.lightness,
    '--shadow-color': effects.shadow.color,
    '--color-inset-top': mix(effects.inset.color, effects.inset.strength),
    '--shadow-xs': `0 1px 2px ${mix(effects.shadow.color, effects.shadow.xs)}`,
    '--shadow-sm': `0 1px 2px ${mix(effects.shadow.color, effects.shadow.smNear)}, 0 4px 12px ${mix(effects.shadow.color, effects.shadow.smFar)}`,
    '--shadow-md': `0 1px 2px ${mix(effects.shadow.color, effects.shadow.mdNear)}, 0 8px 22px ${mix(effects.shadow.color, effects.shadow.mdFar)}`,
    '--shadow-lg': `0 2px 4px ${mix(effects.shadow.color, effects.shadow.lgNear)}, 0 16px 38px ${mix(effects.shadow.color, effects.shadow.lgFar)}`,
    '--shadow-xl': `0 2px 6px ${mix(effects.shadow.color, effects.shadow.xlNear)}, 0 22px 52px ${mix(effects.shadow.color, effects.shadow.xlFar)}`,
    '--shadow-2xl': `0 4px 10px ${mix(effects.shadow.color, effects.shadow.twoXlNear)}, 0 30px 72px ${mix(effects.shadow.color, effects.shadow.twoXlFar)}`,
    '--shadow-popover': `0 2px 6px ${mix(effects.shadow.color, effects.shadow.popoverNear)}, 0 18px 44px ${mix(effects.shadow.color, effects.shadow.popoverFar)}, ${shadowEdge}`,
    '--shadow-overlay': `0 4px 12px ${mix(effects.shadow.color, effects.shadow.overlayNear)}, 0 32px 96px ${mix(effects.shadow.color, effects.shadow.overlayFar)}, ${shadowEdge}`,
    '--color-scrollbar-thumb': mix(effects.scrollbar.color, effects.scrollbar.thumb),
    '--color-scrollbar-thumb-hover': mix(effects.scrollbar.color, effects.scrollbar.thumbHover),
  };
}

export { getThemeVariables };

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system'
    || value === 'light'
    || value === 'dark'
    || isLightPalette(value)
    || isDarkPalette(value);
}

export function getThemePreference(): ThemePreference {
  try {
    const saved = readMigratedStorageValue(THEME_STORAGE_KEY, LEGACY_THEME_STORAGE_KEY);
    return isThemePreference(saved) ? saved : 'system';
  } catch {
    return 'system';
  }
}

export function getPreferredTheme(): ThemeMode {
  const preference = getThemePreference();
  if (preference === 'dark' || isDarkPalette(preference)) return 'dark';
  if (preference === 'light' || isLightPalette(preference)) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function getPreferredLightPalette(): LightPalette {
  const preference = getThemePreference();
  return isLightPalette(preference) ? preference : LIGHT_PALETTES[0];
}

export function getPreferredDarkPalette(): DarkPalette {
  const preference = getThemePreference();
  return isDarkPalette(preference) ? preference : DARK_PALETTES[0];
}

export function applyTheme(
  theme: ThemeMode,
  lightPalette: LightPalette = LIGHT_PALETTES[0],
  darkPalette: DarkPalette = DARK_PALETTES[0],
): void {
  const activePalette = theme === 'light' ? lightPalette : darkPalette;
  const variables = getThemeVariables(theme, activePalette);
  const root = document.documentElement;

  for (const key of THEME_VARIABLE_KEYS) {
    root.style.removeProperty(key);
  }
  for (const [key, value] of Object.entries(variables)) {
    root.style.setProperty(key, value);
  }

  root.style.colorScheme = theme;
  root.setAttribute('data-theme', theme);
  root.setAttribute('data-light-palette', lightPalette);
  root.setAttribute('data-dark-palette', darkPalette);
  root.classList.toggle('dark', theme === 'dark');
}

export function initTheme(): ThemeMode {
  const theme = getPreferredTheme();
  applyTheme(theme, getPreferredLightPalette(), getPreferredDarkPalette());
  applyGlassBackgroundImage();
  return theme;
}

export function setThemePreference(preference: ThemePreference): ThemeMode {
  const root = document.documentElement;
  const currentLightPalette = root.getAttribute('data-light-palette');
  const currentDarkPalette = root.getAttribute('data-dark-palette');

  try {
    if (preference === 'system') {
      localStorage.removeItem(THEME_STORAGE_KEY);
      localStorage.removeItem(LEGACY_THEME_STORAGE_KEY);
    } else {
      localStorage.setItem(THEME_STORAGE_KEY, preference);
    }
  } catch {
    // Theme state remains usable when browser storage is unavailable.
  }

  const resolved: ThemeMode = preference === 'system'
    ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : preference === 'dark' || isDarkPalette(preference) ? 'dark' : 'light';

  applyTheme(
    resolved,
    isLightPalette(preference)
      ? preference
      : isLightPalette(currentLightPalette) ? currentLightPalette : getPreferredLightPalette(),
    isDarkPalette(preference)
      ? preference
      : isDarkPalette(currentDarkPalette) ? currentDarkPalette : getPreferredDarkPalette(),
  );
  return resolved;
}

export function toggleTheme(): ThemeMode {
  const current = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  const next: ThemeMode = current === 'light' ? 'dark' : 'light';
  const lightPalette = document.documentElement.getAttribute('data-light-palette');
  const darkPalette = document.documentElement.getAttribute('data-dark-palette');
  const nextLightPalette = isLightPalette(lightPalette) ? lightPalette : LIGHT_PALETTES[0];
  const nextDarkPalette = isDarkPalette(darkPalette) ? darkPalette : DARK_PALETTES[0];

  applyTheme(next, nextLightPalette, nextDarkPalette);

  try {
    localStorage.setItem(
      THEME_STORAGE_KEY,
      next === 'light' ? nextLightPalette : nextDarkPalette,
    );
  } catch {
    // Theme state remains usable when browser storage is unavailable.
  }
  return next;
}
