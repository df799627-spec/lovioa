export type ThemeMode = 'light' | 'dark';

export type LightPalette =
  | 'light-mist'
  | 'light-stone'
  | 'light-sandstone'
  | 'light-mica'
  | 'light-xuan'
  | 'light-jade-paper'
  | 'light-manuscript'
  | 'light-lilac';

export type DarkPalette =
  | 'dark-graphite'
  | 'dark-midnight'
  | 'dark-ink'
  | 'dark-violet'
  | 'dark-pine'
  | 'dark-lantern'
  | 'dark-glass'
  | 'dark-neon'
  | 'dark-aqua';

export type PaletteName = LightPalette | DarkPalette;

export type PaletteEffects = {
  inverse: string;
  border: {
    color: string;
    hairline: number;
    subtle: number;
    normal: number;
    strong: number;
  };
  overlay: {
    color: string;
    base: number;
    soft: number;
    medium: number;
    strong: number;
    heavy: number;
    media: number;
    mediaStrong: number;
  };
  shadow: {
    color: string;
    edgeColor: string;
    edge: number;
    xs: number;
    smNear: number;
    smFar: number;
    mdNear: number;
    mdFar: number;
    lgNear: number;
    lgFar: number;
    xlNear: number;
    xlFar: number;
    twoXlNear: number;
    twoXlFar: number;
    popoverNear: number;
    popoverFar: number;
    overlayNear: number;
    overlayFar: number;
  };
  inset: {
    color: string;
    strength: number;
  };
  scrollbar: {
    color: string;
    thumb: number;
    thumbHover: number;
  };
};

export type GlassPalette = {
  page: string;
  content: string;
  panel: string;
  card: string;
  hover: string;
  backgroundOverlay: string;
  surfaceBlur: string;
  surfaceBorder: string;
  surfaceHighlight: string;
  surfaceShadow: string;
};

export type ManuscriptPalette = {
  page: string;
  toolbar: string;
  reading: string;
  readingCard: string;
  readingInput: string;
  rail: string;
  railCard: string;
  railHover: string;
  railText: string;
  railSecondary: string;
  railMuted: string;
  railBorder: string;
  railBorderStrong: string;
  readingText: string;
  readingSecondary: string;
  readingMuted: string;
  readingBorder: string;
  accent: string;
  accentHover: string;
};

export type PaletteStatusTokens = {
  success: string;
  successHover: string;
  warning: string;
  warningHover: string;
  danger: string;
  dangerHover: string;
  info: string;
  infoHover: string;
};

export type PaletteSemanticTokens = {
  status: PaletteStatusTokens;
  surface: {
    popup: string;
    popupWorkspace: string;
    workspaceCanvas: string;
    workspaceSelected: string;
    mediaPanel: string;
    mediaPanelStrong: string;
  };
  overlay: {
    foreground: string;
    foregroundStrong: string;
    foregroundMuted: string;
    foregroundSubtle: string;
    foregroundFaint: string;
    controlBackground: string;
    media: string;
    mediaStrong: string;
  };
  focus: {
    ring: string;
    ringStrong: string;
    selection: string;
    shadow: string;
  };
  media: {
    border: string;
    borderStrong: string;
    highlight: string;
    controlBackground: string;
    controlBackgroundStrong: string;
    controlBackgroundHover: string;
    controlBorder: string;
    controlBorderStrong: string;
    textPrimary: string;
    textStrong: string;
    textSecondary: string;
    textTertiary: string;
    captionGradient: string;
  };
  cover: {
    saturation: string;
    lightness: string;
  };
  glass: {
    backgroundOverlay: string;
    textShadow: string;
    textShadowStrong: string;
    previewOverlay: string;
    previewShadow: string;
  };
};

export type PaletteSource = {
  mode: ThemeMode;
  page: string;
  content: string;
  panel: string;
  card: string;
  hover: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  textMuted: string;
  accent: string;
  accentHover: string;
  effects: PaletteEffects;
  glass?: GlassPalette;
  manuscript: ManuscriptPalette;
  semantic: PaletteSemanticTokens;
};

type PaletteBase = Omit<PaletteSource, 'manuscript' | 'semantic'> & {
  manuscript?: ManuscriptPalette;
};

const PALETTE_BASES: Record<PaletteName, PaletteBase> = {
  'light-mist': {
    mode: 'light',
    page: '#d5cab5',
    content: '#e2d9c7',
    panel: '#efe9dc',
    card: '#fdfbf7',
    hover: '#f7ede7',
    text: '#1f1a14',
    textSecondary: '#474034',
    textTertiary: '#574e41',
    textMuted: '#5c5245',
    accent: '#b0512f',
    accentHover: '#94401f',
    effects: {
      inverse: '#ffffff',
      border: { color: '#1f1a14', hairline: 9, subtle: 14, normal: 20, strong: 30 },
      overlay: {
        color: '#1f1a14',
        base: 42,
        soft: 24,
        medium: 34,
        strong: 48,
        heavy: 66,
        media: 62,
        mediaStrong: 84,
      },
      shadow: {
        color: '#5c5245',
        edgeColor: '#1f1a14',
        edge: 8,
        xs: 5,
        smNear: 4,
        smFar: 4,
        mdNear: 5,
        mdFar: 6,
        lgNear: 7,
        lgFar: 9,
        xlNear: 9,
        xlFar: 12,
        twoXlNear: 11,
        twoXlFar: 15,
        popoverNear: 9,
        popoverFar: 13,
        overlayNear: 11,
        overlayFar: 17,
      },
      inset: { color: '#1f1a14', strength: 10 },
      scrollbar: { color: '#1f1a14', thumb: 35, thumbHover: 52 },
    },
  },
  'light-stone': {
    mode: 'light',
    page: '#c2d8e5',
    content: '#ddeaf1',
    panel: '#e8f0f5',
    card: '#f6fafb',
    hover: '#e4eef2',
    text: '#243138',
    textSecondary: '#475258',
    textTertiary: '#6a7378',
    textMuted: '#899094',
    accent: '#17608c',
    accentHover: '#10557f',
    effects: {
      inverse: '#ffffff',
      border: { color: '#243138', hairline: 8, subtle: 12, normal: 18, strong: 27 },
      overlay: {
        color: '#243138',
        base: 40,
        soft: 22,
        medium: 32,
        strong: 46,
        heavy: 64,
        media: 60,
        mediaStrong: 82,
      },
      shadow: {
        color: '#475258',
        edgeColor: '#243138',
        edge: 8,
        xs: 4,
        smNear: 3,
        smFar: 4,
        mdNear: 5,
        mdFar: 6,
        lgNear: 7,
        lgFar: 9,
        xlNear: 9,
        xlFar: 12,
        twoXlNear: 11,
        twoXlFar: 15,
        popoverNear: 9,
        popoverFar: 13,
        overlayNear: 11,
        overlayFar: 17,
      },
      inset: { color: '#243138', strength: 9 },
      scrollbar: { color: '#243138', thumb: 33, thumbHover: 50 },
    },
  },
  'light-sandstone': {
    mode: 'light',
    page: '#d8c7ad',
    content: '#e5d7c2',
    panel: '#efe6d6',
    card: '#fbf7ef',
    hover: '#eee5d2',
    text: '#2d2a20',
    textSecondary: '#5c5947',
    textTertiary: '#746e58',
    textMuted: '#8a836f',
    accent: '#68744a',
    accentHover: '#53613b',
    effects: {
      inverse: '#ffffff',
      border: { color: '#2d2a20', hairline: 8, subtle: 12, normal: 18, strong: 27 },
      overlay: {
        color: '#2d2a20',
        base: 40,
        soft: 22,
        medium: 32,
        strong: 46,
        heavy: 64,
        media: 60,
        mediaStrong: 82,
      },
      shadow: {
        color: '#6f6a54',
        edgeColor: '#2d2a20',
        edge: 7,
        xs: 4,
        smNear: 3,
        smFar: 4,
        mdNear: 5,
        mdFar: 6,
        lgNear: 7,
        lgFar: 9,
        xlNear: 9,
        xlFar: 12,
        twoXlNear: 11,
        twoXlFar: 15,
        popoverNear: 9,
        popoverFar: 13,
        overlayNear: 11,
        overlayFar: 17,
      },
      inset: { color: '#2d2a20', strength: 8 },
      scrollbar: { color: '#2d2a20', thumb: 31, thumbHover: 48 },
    },
  },
  'light-mica': {
    mode: 'light',
    page: '#cbd3d8',
    content: '#dce4e8',
    panel: '#ebf0f2',
    card: '#f8fafb',
    hover: '#e8eef1',
    text: '#20262b',
    textSecondary: '#46515a',
    textTertiary: '#65727b',
    textMuted: '#839099',
    accent: '#4b78a5',
    accentHover: '#39658f',
    effects: {
      inverse: '#ffffff',
      border: { color: '#20262b', hairline: 8, subtle: 12, normal: 18, strong: 27 },
      overlay: {
        color: '#20262b',
        base: 40,
        soft: 22,
        medium: 32,
        strong: 46,
        heavy: 64,
        media: 60,
        mediaStrong: 82,
      },
      shadow: {
        color: '#596a78',
        edgeColor: '#20262b',
        edge: 7,
        xs: 4,
        smNear: 3,
        smFar: 4,
        mdNear: 5,
        mdFar: 6,
        lgNear: 7,
        lgFar: 9,
        xlNear: 9,
        xlFar: 12,
        twoXlNear: 11,
        twoXlFar: 15,
        popoverNear: 9,
        popoverFar: 13,
        overlayNear: 11,
        overlayFar: 17,
      },
      inset: { color: '#20262b', strength: 8 },
      scrollbar: { color: '#20262b', thumb: 31, thumbHover: 48 },
    },
  },
  'light-xuan': {
    mode: 'light',
    page: '#eee9df',
    content: '#f5f1e8',
    panel: '#faf8f1',
    card: '#fffdf8',
    hover: '#eee7da',
    text: '#2b2924',
    textSecondary: '#5e584e',
    textTertiary: '#776f64',
    textMuted: '#92897c',
    accent: '#a94432',
    accentHover: '#8d3426',
    effects: {
      inverse: '#ffffff',
      border: { color: '#2b2924', hairline: 8, subtle: 12, normal: 18, strong: 27 },
      overlay: {
        color: '#2b2924',
        base: 36,
        soft: 20,
        medium: 30,
        strong: 44,
        heavy: 62,
        media: 58,
        mediaStrong: 80,
      },
      shadow: {
        color: '#8d8375',
        edgeColor: '#2b2924',
        edge: 7,
        xs: 4,
        smNear: 3,
        smFar: 4,
        mdNear: 5,
        mdFar: 6,
        lgNear: 7,
        lgFar: 9,
        xlNear: 9,
        xlFar: 12,
        twoXlNear: 11,
        twoXlFar: 15,
        popoverNear: 9,
        popoverFar: 13,
        overlayNear: 11,
        overlayFar: 17,
      },
      inset: { color: '#2b2924', strength: 8 },
      scrollbar: { color: '#2b2924', thumb: 30, thumbHover: 47 },
    },
  },
  'light-jade-paper': {
    mode: 'light',
    page: '#dfe7df',
    content: '#e9efe7',
    panel: '#f2f6f0',
    card: '#fbfdf8',
    hover: '#e4ede3',
    text: '#23332d',
    textSecondary: '#50635b',
    textTertiary: '#6e7e75',
    textMuted: '#89968e',
    accent: '#4e7b68',
    accentHover: '#3c6253',
    effects: {
      inverse: '#ffffff',
      border: { color: '#23332d', hairline: 8, subtle: 12, normal: 18, strong: 27 },
      overlay: {
        color: '#23332d',
        base: 36,
        soft: 20,
        medium: 30,
        strong: 44,
        heavy: 62,
        media: 58,
        mediaStrong: 80,
      },
      shadow: {
        color: '#64776c',
        edgeColor: '#23332d',
        edge: 7,
        xs: 4,
        smNear: 3,
        smFar: 4,
        mdNear: 5,
        mdFar: 6,
        lgNear: 7,
        lgFar: 9,
        xlNear: 9,
        xlFar: 12,
        twoXlNear: 11,
        twoXlFar: 15,
        popoverNear: 9,
        popoverFar: 13,
        overlayNear: 11,
        overlayFar: 17,
      },
      inset: { color: '#23332d', strength: 8 },
      scrollbar: { color: '#23332d', thumb: 30, thumbHover: 47 },
    },
  },
  'light-manuscript': {
    mode: 'light',
    page: '#f1eee8',
    content: '#f6f3ed',
    panel: '#fbf8f1',
    card: '#fffdf8',
    hover: '#ece6dc',
    text: '#2d2924',
    textSecondary: '#625a50',
    textTertiary: '#81786d',
    textMuted: '#9b9185',
    accent: '#b4543d',
    accentHover: '#963f2e',
    manuscript: {
      page: '#f5f1e9',
      toolbar: '#f8f4ec',
      reading: '#f5f1e9',
      readingCard: '#fffdf8',
      readingInput: '#fffdf8',
      rail: '#111513',
      railCard: '#29231f',
      railHover: '#332a25',
      railText: '#eee6d8',
      railSecondary: '#c0b5a5',
      railMuted: '#8f8375',
      railBorder: '#332f2a',
      railBorderStrong: '#51453b',
      readingText: '#2d2924',
      readingSecondary: '#6e665c',
      readingMuted: '#948a7f',
      readingBorder: '#ddd5c9',
      accent: '#b4543d',
      accentHover: '#963f2e',
    },
    effects: {
      inverse: '#ffffff',
      border: { color: '#2d2924', hairline: 7, subtle: 11, normal: 17, strong: 26 },
      overlay: {
        color: '#2d2924',
        base: 34,
        soft: 20,
        medium: 30,
        strong: 42,
        heavy: 60,
        media: 56,
        mediaStrong: 78,
      },
      shadow: {
        color: '#8d8377',
        edgeColor: '#2d2924',
        edge: 6,
        xs: 3,
        smNear: 3,
        smFar: 3,
        mdNear: 4,
        mdFar: 5,
        lgNear: 6,
        lgFar: 8,
        xlNear: 8,
        xlFar: 11,
        twoXlNear: 10,
        twoXlFar: 14,
        popoverNear: 8,
        popoverFar: 12,
        overlayNear: 10,
        overlayFar: 16,
      },
      inset: { color: '#2d2924', strength: 7 },
      scrollbar: { color: '#2d2924', thumb: 28, thumbHover: 44 },
    },
  },
  'light-lilac': {
    mode: 'light',
    page: '#f8f8fc',
    content: '#fbfbfe',
    panel: '#f3f1f9',
    card: '#ffffff',
    hover: '#f0edff',
    text: '#20242c',
    textSecondary: '#596070',
    textTertiary: '#7d8492',
    textMuted: '#9aa0ad',
    accent: '#713dea',
    accentHover: '#5f2fd0',
    effects: {
      inverse: '#ffffff',
      border: { color: '#20242c', hairline: 7, subtle: 11, normal: 17, strong: 26 },
      overlay: {
        color: '#20242c',
        base: 38,
        soft: 20,
        medium: 30,
        strong: 44,
        heavy: 62,
        media: 58,
        mediaStrong: 80,
      },
      shadow: {
        color: '#6d7280',
        edgeColor: '#20242c',
        edge: 6,
        xs: 3,
        smNear: 3,
        smFar: 4,
        mdNear: 4,
        mdFar: 6,
        lgNear: 6,
        lgFar: 8,
        xlNear: 8,
        xlFar: 11,
        twoXlNear: 10,
        twoXlFar: 14,
        popoverNear: 8,
        popoverFar: 12,
        overlayNear: 10,
        overlayFar: 16,
      },
      inset: { color: '#20242c', strength: 7 },
      scrollbar: { color: '#20242c', thumb: 28, thumbHover: 44 },
    },
  },
  'dark-graphite': {
    mode: 'dark',
    page: '#08080a',
    content: '#14130f',
    panel: '#232019',
    card: '#342e25',
    hover: '#433a2d',
    text: '#f7f3ea',
    textSecondary: '#c8bfae',
    textTertiary: '#a89f8e',
    textMuted: '#918978',
    accent: '#e0915c',
    accentHover: '#eda671',
    effects: {
      inverse: '#08080a',
      border: { color: '#f7f3ea', hairline: 4.5, subtle: 7, normal: 11, strong: 17 },
      overlay: {
        color: '#08080a',
        base: 56,
        soft: 34,
        medium: 46,
        strong: 66,
        heavy: 82,
        media: 72,
        mediaStrong: 92,
      },
      shadow: {
        color: '#08080a',
        edgeColor: '#f7f3ea',
        edge: 4,
        xs: 12,
        smNear: 10,
        smFar: 9,
        mdNear: 12,
        mdFar: 13,
        lgNear: 15,
        lgFar: 18,
        xlNear: 18,
        xlFar: 23,
        twoXlNear: 22,
        twoXlFar: 29,
        popoverNear: 18,
        popoverFar: 24,
        overlayNear: 22,
        overlayFar: 32,
      },
      inset: { color: '#f7f3ea', strength: 4 },
      scrollbar: { color: '#f7f3ea', thumb: 22, thumbHover: 36 },
    },
  },
  'dark-midnight': {
    mode: 'dark',
    page: '#0b0c14',
    content: '#111422',
    panel: '#171b2b',
    card: '#1e2338',
    hover: '#272d49',
    text: '#f6f7f8',
    textSecondary: '#abb1c9',
    textTertiary: '#949ab8',
    textMuted: '#586a83',
    accent: '#9ca9e8',
    accentHover: '#aab6ee',
    effects: {
      inverse: '#0b0c14',
      border: { color: '#f6f7f8', hairline: 4, subtle: 7, normal: 10, strong: 16 },
      overlay: {
        color: '#0b0c14',
        base: 52,
        soft: 32,
        medium: 44,
        strong: 62,
        heavy: 78,
        media: 70,
        mediaStrong: 90,
      },
      shadow: {
        color: '#050711',
        edgeColor: '#f6f7f8',
        edge: 4,
        xs: 10,
        smNear: 9,
        smFar: 8,
        mdNear: 11,
        mdFar: 12,
        lgNear: 14,
        lgFar: 16,
        xlNear: 17,
        xlFar: 20,
        twoXlNear: 20,
        twoXlFar: 26,
        popoverNear: 17,
        popoverFar: 22,
        overlayNear: 21,
        overlayFar: 30,
      },
      inset: { color: '#f6f7f8', strength: 4 },
      scrollbar: { color: '#f6f7f8', thumb: 22, thumbHover: 35 },
    },
  },
  'dark-ink': {
    mode: 'dark',
    page: '#171411',
    content: '#211d19',
    panel: '#2c2620',
    card: '#393029',
    hover: '#4a3d33',
    text: '#f0e7d7',
    textSecondary: '#c2b3a0',
    textTertiary: '#a89885',
    textMuted: '#8e7e6c',
    accent: '#c74b36',
    accentHover: '#e26149',
    effects: {
      inverse: '#171411',
      border: { color: '#f0e7d7', hairline: 4, subtle: 7, normal: 10, strong: 16 },
      overlay: {
        color: '#171411',
        base: 54,
        soft: 32,
        medium: 44,
        strong: 64,
        heavy: 80,
        media: 70,
        mediaStrong: 90,
      },
      shadow: {
        color: '#0c0907',
        edgeColor: '#f0e7d7',
        edge: 4,
        xs: 10,
        smNear: 9,
        smFar: 8,
        mdNear: 11,
        mdFar: 12,
        lgNear: 14,
        lgFar: 17,
        xlNear: 17,
        xlFar: 21,
        twoXlNear: 21,
        twoXlFar: 27,
        popoverNear: 17,
        popoverFar: 23,
        overlayNear: 21,
        overlayFar: 31,
      },
      inset: { color: '#f0e7d7', strength: 4 },
      scrollbar: { color: '#f0e7d7', thumb: 22, thumbHover: 36 },
    },
  },
  'dark-violet': {
    mode: 'dark',
    page: '#10141d',
    content: '#171b27',
    panel: '#242334',
    card: '#302d46',
    hover: '#3e3954',
    text: '#f5f1f7',
    textSecondary: '#cbc4d5',
    textTertiary: '#a9a0b9',
    textMuted: '#8e879e',
    accent: '#d995bd',
    accentHover: '#edafd0',
    effects: {
      inverse: '#10141d',
      border: { color: '#f5f1f7', hairline: 4, subtle: 7, normal: 10, strong: 16 },
      overlay: {
        color: '#10141d',
        base: 54,
        soft: 32,
        medium: 44,
        strong: 64,
        heavy: 80,
        media: 70,
        mediaStrong: 90,
      },
      shadow: {
        color: '#080b12',
        edgeColor: '#f5f1f7',
        edge: 4,
        xs: 10,
        smNear: 9,
        smFar: 8,
        mdNear: 11,
        mdFar: 12,
        lgNear: 14,
        lgFar: 17,
        xlNear: 17,
        xlFar: 21,
        twoXlNear: 21,
        twoXlFar: 27,
        popoverNear: 17,
        popoverFar: 23,
        overlayNear: 21,
        overlayFar: 31,
      },
      inset: { color: '#f5f1f7', strength: 4 },
      scrollbar: { color: '#f5f1f7', thumb: 22, thumbHover: 36 },
    },
  },
  'dark-pine': {
    mode: 'dark',
    page: '#0d1513',
    content: '#14221e',
    panel: '#1d3028',
    card: '#263d32',
    hover: '#345044',
    text: '#edf0e4',
    textSecondary: '#b8c3ad',
    textTertiary: '#96a58f',
    textMuted: '#7e8e7a',
    accent: '#c5a365',
    accentHover: '#dbb978',
    effects: {
      inverse: '#0d1513',
      border: { color: '#edf0e4', hairline: 4, subtle: 7, normal: 10, strong: 16 },
      overlay: {
        color: '#0d1513',
        base: 54,
        soft: 32,
        medium: 44,
        strong: 64,
        heavy: 80,
        media: 70,
        mediaStrong: 90,
      },
      shadow: {
        color: '#07100d',
        edgeColor: '#edf0e4',
        edge: 4,
        xs: 10,
        smNear: 9,
        smFar: 8,
        mdNear: 11,
        mdFar: 12,
        lgNear: 14,
        lgFar: 17,
        xlNear: 17,
        xlFar: 21,
        twoXlNear: 21,
        twoXlFar: 27,
        popoverNear: 17,
        popoverFar: 23,
        overlayNear: 21,
        overlayFar: 31,
      },
      inset: { color: '#edf0e4', strength: 4 },
      scrollbar: { color: '#edf0e4', thumb: 22, thumbHover: 36 },
    },
  },
  'dark-lantern': {
    mode: 'dark',
    page: '#13100d',
    content: '#1d1712',
    panel: '#2a2018',
    card: '#39291e',
    hover: '#4a3528',
    text: '#f3eadc',
    textSecondary: '#cbbca7',
    textTertiary: '#aa9882',
    textMuted: '#91806c',
    accent: '#d3a45f',
    accentHover: '#e4bb75',
    effects: {
      inverse: '#13100d',
      border: { color: '#f3eadc', hairline: 4, subtle: 7, normal: 10, strong: 16 },
      overlay: {
        color: '#13100d',
        base: 54,
        soft: 32,
        medium: 44,
        strong: 64,
        heavy: 80,
        media: 70,
        mediaStrong: 90,
      },
      shadow: {
        color: '#090706',
        edgeColor: '#f3eadc',
        edge: 4,
        xs: 10,
        smNear: 9,
        smFar: 8,
        mdNear: 11,
        mdFar: 12,
        lgNear: 14,
        lgFar: 17,
        xlNear: 17,
        xlFar: 21,
        twoXlNear: 21,
        twoXlFar: 27,
        popoverNear: 17,
        popoverFar: 23,
        overlayNear: 21,
        overlayFar: 31,
      },
      inset: { color: '#f3eadc', strength: 4 },
      scrollbar: { color: '#f3eadc', thumb: 22, thumbHover: 36 },
    },
  },
  'dark-glass': {
    mode: 'dark',
    page: '#0b1220',
    content: '#111a2b',
    panel: '#17243a',
    card: '#243754',
    hover: '#345274',
    text: '#f7faff',
    textSecondary: '#d8e1ec',
    textTertiary: '#afbdd0',
    textMuted: '#8fa2ba',
    accent: '#8bd5ff',
    accentHover: '#b5e7ff',
    glass: {
      page: 'rgba(6, 12, 22, 0.08)',
      content: 'rgba(10, 18, 32, 0.14)',
      panel: 'rgba(15, 25, 44, 0.20)',
      card: 'rgba(29, 45, 68, 0.28)',
      hover: 'rgba(77, 111, 148, 0.22)',
      backgroundOverlay: 'rgba(3, 7, 14, 0.10)',
      surfaceBlur: '14px',
      surfaceBorder: 'rgba(220, 242, 255, 0.26)',
      surfaceHighlight: 'rgba(224, 246, 255, 0.14)',
      surfaceShadow: 'rgba(1, 6, 16, 0.34)',
    },
    manuscript: {
      page: 'rgba(6, 12, 22, 0.06)',
      toolbar: 'rgba(11, 18, 31, 0.16)',
      reading: 'rgba(8, 14, 25, 0.05)',
      readingCard: 'rgba(34, 49, 72, 0.22)',
      readingInput: 'rgba(8, 14, 25, 0.10)',
      rail: 'rgba(4, 9, 17, 0.24)',
      railCard: 'rgba(31, 46, 69, 0.28)',
      railHover: 'rgba(64, 88, 121, 0.24)',
      railText: '#f4f7fb',
      railSecondary: '#d8e1ec',
      railMuted: '#afbdd0',
      railBorder: 'rgba(196, 206, 221, 0.18)',
      railBorderStrong: 'rgba(196, 206, 221, 0.30)',
      readingText: '#f4f7fb',
      readingSecondary: '#d8e1ec',
      readingMuted: '#afbdd0',
      readingBorder: 'rgba(196, 206, 221, 0.20)',
      accent: '#8bd5ff',
      accentHover: '#b5e7ff',
    },
    effects: {
      inverse: '#07101c',
      border: { color: '#e8f1ff', hairline: 6, subtle: 10, normal: 16, strong: 24 },
      overlay: {
        color: '#03070e',
        base: 62,
        soft: 34,
        medium: 46,
        strong: 62,
        heavy: 78,
        media: 72,
        mediaStrong: 90,
      },
      shadow: {
        color: '#02050b',
        edgeColor: '#e8f1ff',
        edge: 5,
        xs: 7,
        smNear: 7,
        smFar: 8,
        mdNear: 8,
        mdFar: 11,
        lgNear: 10,
        lgFar: 15,
        xlNear: 13,
        xlFar: 19,
        twoXlNear: 16,
        twoXlFar: 24,
        popoverNear: 15,
        popoverFar: 22,
        overlayNear: 18,
        overlayFar: 28,
      },
      inset: { color: '#e8f1ff', strength: 7 },
      scrollbar: { color: '#e8f1ff', thumb: 28, thumbHover: 46 },
    },
  },
  'dark-neon': {
    mode: 'dark',
    page: '#050505',
    content: '#0a0a0a',
    panel: '#14181f',
    card: '#20242c',
    hover: '#343a46',
    text: '#ffffff',
    textSecondary: '#d8d8d8',
    textTertiary: '#aeb4bb',
    textMuted: '#7e858d',
    accent: '#ccff00',
    accentHover: '#dbff29',
    effects: {
      inverse: '#050505',
      border: { color: '#ffffff', hairline: 4, subtle: 7, normal: 11, strong: 18 },
      overlay: {
        color: '#050505',
        base: 58,
        soft: 34,
        medium: 46,
        strong: 66,
        heavy: 84,
        media: 74,
        mediaStrong: 92,
      },
      shadow: {
        color: '#000000',
        edgeColor: '#ffffff',
        edge: 4,
        xs: 10,
        smNear: 9,
        smFar: 9,
        mdNear: 11,
        mdFar: 13,
        lgNear: 14,
        lgFar: 18,
        xlNear: 17,
        xlFar: 22,
        twoXlNear: 21,
        twoXlFar: 29,
        popoverNear: 17,
        popoverFar: 24,
        overlayNear: 22,
        overlayFar: 32,
      },
      inset: { color: '#ffffff', strength: 4 },
      scrollbar: { color: '#ffffff', thumb: 22, thumbHover: 36 },
    },
  },
  'dark-aqua': {
    mode: 'dark',
    page: '#070d10',
    content: '#0d1518',
    panel: '#141e22',
    card: '#1c2a2e',
    hover: '#263c40',
    text: '#f4fbfa',
    textSecondary: '#c2d4d1',
    textTertiary: '#91aaa5',
    textMuted: '#6f8884',
    accent: '#00c5b2',
    accentHover: '#2ed9c5',
    effects: {
      inverse: '#071011',
      border: { color: '#f4fbfa', hairline: 4, subtle: 7, normal: 11, strong: 17 },
      overlay: {
        color: '#050a0c',
        base: 56,
        soft: 32,
        medium: 44,
        strong: 64,
        heavy: 80,
        media: 72,
        mediaStrong: 91,
      },
      shadow: {
        color: '#020607',
        edgeColor: '#f4fbfa',
        edge: 4,
        xs: 9,
        smNear: 8,
        smFar: 9,
        mdNear: 10,
        mdFar: 12,
        lgNear: 13,
        lgFar: 17,
        xlNear: 16,
        xlFar: 21,
        twoXlNear: 20,
        twoXlFar: 28,
        popoverNear: 16,
        popoverFar: 23,
        overlayNear: 21,
        overlayFar: 31,
      },
      inset: { color: '#f4fbfa', strength: 4 },
      scrollbar: { color: '#f4fbfa', thumb: 23, thumbHover: 38 },
    },
  },
};

type PaletteSemanticSeed = {
  status: PaletteStatusTokens;
  overlayForeground: string;
  cover: {
    saturation: string;
    lightness: string;
  };
};

const PALETTE_SEMANTIC_SEEDS: Record<PaletteName, PaletteSemanticSeed> = {
  'light-mist': {
    status: {
      success: '#2f7d59',
      successHover: '#256546',
      warning: '#9c6c1c',
      warningHover: '#825613',
      danger: '#b04c3c',
      dangerHover: '#923a2e',
      info: '#3e709a',
      infoHover: '#2d5c80',
    },
    overlayForeground: '#fffaf1',
    cover: { saturation: '42%', lightness: '68%' },
  },
  'light-stone': {
    status: {
      success: '#2d7a58',
      successHover: '#236345',
      warning: '#9a691b',
      warningHover: '#805313',
      danger: '#ae4f42',
      dangerHover: '#923b31',
      info: '#3c719b',
      infoHover: '#2d5c81',
    },
    overlayForeground: '#f8fcff',
    cover: { saturation: '38%', lightness: '70%' },
  },
  'light-sandstone': {
    status: {
      success: '#587848',
      successHover: '#466236',
      warning: '#a17021',
      warningHover: '#855b16',
      danger: '#aa5142',
      dangerHover: '#8f3d31',
      info: '#517595',
      infoHover: '#3c607c',
    },
    overlayForeground: '#fff8eb',
    cover: { saturation: '45%', lightness: '66%' },
  },
  'light-mica': {
    status: {
      success: '#2f795f',
      successHover: '#256149',
      warning: '#956d20',
      warningHover: '#7d5716',
      danger: '#a84b41',
      dangerHover: '#8d3931',
      info: '#4a7698',
      infoHover: '#39617f',
    },
    overlayForeground: '#f7fbff',
    cover: { saturation: '34%', lightness: '72%' },
  },
  'light-xuan': {
    status: {
      success: '#4c7657',
      successHover: '#3c6047',
      warning: '#97701f',
      warningHover: '#7b5916',
      danger: '#a5483b',
      dangerHover: '#89372d',
      info: '#5c7890',
      infoHover: '#466278',
    },
    overlayForeground: '#fffdf8',
    cover: { saturation: '28%', lightness: '78%' },
  },
  'light-jade-paper': {
    status: {
      success: '#39785a',
      successHover: '#2d6048',
      warning: '#9a751f',
      warningHover: '#7e5e16',
      danger: '#a34d48',
      dangerHover: '#873c38',
      info: '#3f7893',
      infoHover: '#306179',
    },
    overlayForeground: '#f5fff8',
    cover: { saturation: '36%', lightness: '70%' },
  },
  'light-manuscript': {
    status: {
      success: '#3a7a57',
      successHover: '#2e6145',
      warning: '#a06f1e',
      warningHover: '#835a15',
      danger: '#ad4a3c',
      dangerHover: '#91382e',
      info: '#527796',
      infoHover: '#3e607a',
    },
    overlayForeground: '#fffdf7',
    cover: { saturation: '40%', lightness: '74%' },
  },
  'light-lilac': {
    status: {
      success: '#4b7b5c',
      successHover: '#3b624a',
      warning: '#956a20',
      warningHover: '#7b5517',
      danger: '#ad4c55',
      dangerHover: '#913a43',
      info: '#5575a3',
      infoHover: '#405b85',
    },
    overlayForeground: '#ffffff',
    cover: { saturation: '48%', lightness: '76%' },
  },
  'dark-graphite': {
    status: {
      success: '#82d5a6',
      successHover: '#9ae5b9',
      warning: '#e8ba71',
      warningHover: '#f0ca86',
      danger: '#ef9b8d',
      dangerHover: '#f6b0a4',
      info: '#9bc9ea',
      infoHover: '#b2daf2',
    },
    overlayForeground: '#f7f3ea',
    cover: { saturation: '48%', lightness: '32%' },
  },
  'dark-midnight': {
    status: {
      success: '#8cdab6',
      successHover: '#a6e8c9',
      warning: '#dfbd75',
      warningHover: '#eed08f',
      danger: '#f09ca0',
      dangerHover: '#f8b4a8',
      info: '#9cccf0',
      infoHover: '#b7def8',
    },
    overlayForeground: '#f6f7f8',
    cover: { saturation: '42%', lightness: '30%' },
  },
  'dark-ink': {
    status: {
      success: '#88d2a0',
      successHover: '#a0e1b5',
      warning: '#e3b878',
      warningHover: '#edcb91',
      danger: '#ed9b8d',
      dangerHover: '#f5b0a4',
      info: '#9ec9e5',
      infoHover: '#b5d9ee',
    },
    overlayForeground: '#f0e7d7',
    cover: { saturation: '52%', lightness: '30%' },
  },
  'dark-violet': {
    status: {
      success: '#86d5b8',
      successHover: '#a0e5cb',
      warning: '#e3bd78',
      warningHover: '#eed08e',
      danger: '#ec9cae',
      dangerHover: '#f5b1bf',
      info: '#a9c6ec',
      infoHover: '#c0d8f7',
    },
    overlayForeground: '#f5f1f7',
    cover: { saturation: '56%', lightness: '34%' },
  },
  'dark-pine': {
    status: {
      success: '#8bd4a2',
      successHover: '#a4e3b7',
      warning: '#d9ba76',
      warningHover: '#e8cb91',
      danger: '#eaa38d',
      dangerHover: '#f3b8a3',
      info: '#9fcee0',
      infoHover: '#b7ddec',
    },
    overlayForeground: '#edf0e4',
    cover: { saturation: '42%', lightness: '28%' },
  },
  'dark-lantern': {
    status: {
      success: '#87d1a4',
      successHover: '#a0e1b8',
      warning: '#e5b86e',
      warningHover: '#efca84',
      danger: '#ed9a85',
      dangerHover: '#f5b09d',
      info: '#a9c7e5',
      infoHover: '#c0d9ef',
    },
    overlayForeground: '#f3eadc',
    cover: { saturation: '50%', lightness: '34%' },
  },
  'dark-glass': {
    status: {
      success: '#86d6ba',
      successHover: '#a0e7d0',
      warning: '#e1bd79',
      warningHover: '#efd08f',
      danger: '#ef9d91',
      dangerHover: '#f6b3a7',
      info: '#a1d2ee',
      infoHover: '#b9e0f5',
    },
    overlayForeground: '#f7faff',
    cover: { saturation: '44%', lightness: '30%' },
  },
  'dark-neon': {
    status: {
      success: '#83e7aa',
      successHover: '#a0f2bf',
      warning: '#f0c65b',
      warningHover: '#f8d77d',
      danger: '#ff8b8b',
      dangerHover: '#ffa9a9',
      info: '#8fd8ff',
      infoHover: '#b0e5ff',
    },
    overlayForeground: '#ffffff',
    cover: { saturation: '70%', lightness: '24%' },
  },
  'dark-aqua': {
    status: {
      success: '#82d9be',
      successHover: '#9ce9d2',
      warning: '#dec17a',
      warningHover: '#ecd292',
      danger: '#ef9b91',
      dangerHover: '#f6b2a8',
      info: '#8fd8ed',
      infoHover: '#afe6f5',
    },
    overlayForeground: '#f4fbfa',
    cover: { saturation: '58%', lightness: '28%' },
  },
};

const mixSemantic = (color: string, amount: number, withColor = 'transparent'): string =>
  `color-mix(in srgb, ${color} ${amount}%, ${withColor})`;

function createDefaultManuscriptPalette(palette: PaletteBase): ManuscriptPalette {
  if (palette.manuscript) return palette.manuscript;

  const rail = palette.mode === 'dark' ? palette.panel : palette.content;
  const railCard = palette.mode === 'dark' ? palette.card : palette.panel;
  const railBorder = mixSemantic(palette.effects.border.color, palette.effects.border.subtle);
  const railBorderStrong = mixSemantic(palette.effects.border.color, palette.effects.border.strong);

  return {
    page: palette.page,
    toolbar: palette.content,
    reading: palette.content,
    readingCard: palette.card,
    readingInput: palette.card,
    rail,
    railCard,
    railHover: palette.hover,
    railText: palette.text,
    railSecondary: palette.textSecondary,
    railMuted: palette.textTertiary,
    railBorder,
    railBorderStrong,
    readingText: palette.text,
    readingSecondary: palette.textSecondary,
    readingMuted: palette.textTertiary,
    readingBorder: mixSemantic(palette.effects.border.color, palette.effects.border.normal),
    accent: palette.accent,
    accentHover: palette.accentHover,
  };
}

function createPaletteSemanticTokens(
  paletteName: PaletteName,
  palette: PaletteBase,
): PaletteSemanticTokens {
  const seed = PALETTE_SEMANTIC_SEEDS[paletteName];
  const { effects } = palette;
  const foreground = seed.overlayForeground;

  return {
    status: seed.status,
    surface: {
      popup: palette.card,
      popupWorkspace: palette.panel,
      workspaceCanvas: mixSemantic(palette.page, 76, palette.content),
      workspaceSelected: mixSemantic(palette.accent, 12, palette.card),
      mediaPanel: mixSemantic(palette.panel, 82),
      mediaPanelStrong: mixSemantic(palette.card, 88),
    },
    overlay: {
      foreground,
      foregroundStrong: mixSemantic(foreground, 90),
      foregroundMuted: mixSemantic(foreground, 70),
      foregroundSubtle: mixSemantic(foreground, 50),
      foregroundFaint: mixSemantic(foreground, 30),
      controlBackground: mixSemantic(foreground, 10),
      media: mixSemantic(effects.overlay.color, effects.overlay.media),
      mediaStrong: mixSemantic(effects.overlay.color, effects.overlay.mediaStrong),
    },
    focus: {
      ring: mixSemantic(palette.accent, 24),
      ringStrong: mixSemantic(palette.accent, 40),
      selection: mixSemantic(palette.accent, 12, palette.card),
      shadow: `0 0 0 3px ${mixSemantic(palette.accent, 32)}`,
    },
    media: {
      border: mixSemantic(foreground, 14),
      borderStrong: mixSemantic(foreground, 24),
      highlight: mixSemantic(foreground, 4),
      controlBackground: mixSemantic(foreground, 7),
      controlBackgroundStrong: mixSemantic(foreground, 12),
      controlBackgroundHover: mixSemantic(foreground, 16),
      controlBorder: mixSemantic(foreground, 14),
      controlBorderStrong: mixSemantic(foreground, 26),
      textPrimary: foreground,
      textStrong: mixSemantic(foreground, 90),
      textSecondary: mixSemantic(foreground, 70),
      textTertiary: mixSemantic(foreground, 50),
      captionGradient: `linear-gradient(to top, ${mixSemantic(effects.shadow.color, 94)}, ${mixSemantic(effects.shadow.color, 12)} 90%, transparent)`,
    },
    cover: seed.cover,
    glass: {
      backgroundOverlay: palette.glass?.backgroundOverlay || 'transparent',
      textShadow: `0 1px 8px ${mixSemantic(effects.shadow.color, 42)}`,
      textShadowStrong: `0 1px 12px ${mixSemantic(effects.shadow.color, 84)}`,
      previewOverlay: palette.glass?.backgroundOverlay || mixSemantic(effects.overlay.color, effects.overlay.strong),
      previewShadow: mixSemantic(effects.shadow.color, effects.shadow.overlayFar),
    },
  };
}

export const THEME_PALETTES: Record<PaletteName, PaletteSource> = Object.fromEntries(
  (Object.entries(PALETTE_BASES) as [PaletteName, PaletteBase][]).map(([name, palette]) => [
    name,
    {
      ...palette,
      manuscript: createDefaultManuscriptPalette(palette),
      semantic: createPaletteSemanticTokens(name, palette),
    },
  ]),
) as Record<PaletteName, PaletteSource>;

export const LIGHT_PALETTES = Object.keys(THEME_PALETTES).filter(
  (value): value is LightPalette => value.startsWith('light-'),
);

export const DARK_PALETTES = Object.keys(THEME_PALETTES).filter(
  (value): value is DarkPalette => value.startsWith('dark-'),
);

export function isLightPalette(value: unknown): value is LightPalette {
  return typeof value === 'string' && value in THEME_PALETTES && value.startsWith('light-');
}

export function isDarkPalette(value: unknown): value is DarkPalette {
  return typeof value === 'string' && value in THEME_PALETTES && value.startsWith('dark-');
}

export function isPaletteName(value: unknown): value is PaletteName {
  return isLightPalette(value) || isDarkPalette(value);
}
