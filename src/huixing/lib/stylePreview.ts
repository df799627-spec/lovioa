import type { StyleKnowledge } from '../types';

// These are the curated manual styles whose showcase images were imported
// into the frontend bundle. Other libraries keep using their API-provided URL.
const LOCAL_STYLE_PREVIEW_SLUGS = new Set([
  'manual-ink-wash-storybook',
  'manual-graphite-printmaking',
  'manual-layered-paper-folk',
  'manual-risograph-poster',
  'manual-gouache-storybook',
  'manual-retro-pixel-art',
  'manual-stained-glass-geometric',
  'manual-clay-stop-motion',
  'manual-noir-cel-animation',
  'manual-watercolor-pencil-drama',
  'manual-linocut-comic',
  'manual-urban-marker-film',
  'manual-collage-editorial-ad',
  'manual-chalk-pastel-theatre',
  'manual-blueprint-technical-drama',
  'manual-felt-puppet-stage',
  'manual-ceramic-glaze-fantasy',
  'manual-woodblock-flat-color',
  'manual-lowpoly-diorama',
]);

export function getStylePreviewUrl(style: Pick<StyleKnowledge, 'id' | 'slug' | 'preview_image_url'>): string {
  const slug = String(style.slug || style.id || '').trim();
  if (LOCAL_STYLE_PREVIEW_SLUGS.has(slug)) {
    return `/huixing/style-library/${encodeURIComponent(slug)}.jpg`;
  }
  return typeof style.preview_image_url === 'string' ? style.preview_image_url : '';
}
