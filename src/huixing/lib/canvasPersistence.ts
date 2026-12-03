import type { Edge, Viewport } from '@xyflow/react';
import type { CanvasMediaEntry, CanvasNode } from '../types';

export type { CanvasMediaEntry };

export interface CompactCanvasGraph {
  nodes: CanvasNode[];
  edges: Edge[];
  viewport: Viewport | null;
}

export interface CompactCanvasState {
  layout: CompactCanvasGraph;
  media: CanvasMediaEntry[];
}

const MEDIA_KEYS = new Set([
  'src',
  'url',
  'image',
  'imageurl',
  'image_url',
  'imageurls',
  'image_urls',
  'videourl',
  'video_url',
  'audiourl',
  'audio_url',
  'storyboardurl',
  'storyboard_url',
  'storyboardframes',
  'storyboard_frames',
  'referenceimageurl',
  'reference_image_url',
  'referenceimageurls',
  'reference_image_urls',
  'referenceimages',
  'reference_images',
  'referencesources',
  'reference_sources',
  'thumbnailurl',
  'thumbnail_url',
  'fileurl',
  'file_url',
  'mediaurl',
  'media_url',
  'posterurl',
  'poster_url',
  'asseturl',
  'asset_url',
  'resourceurl',
  'resource_url',
]);

function hasValue(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value as object).length > 0;
  return true;
}

function looksLikeMediaUrl(value: unknown): boolean {
  return typeof value === 'string'
    && /^(?:https?:|data:|blob:|file:|\/|\/\/)/i.test(value.trim());
}

/**
 * Strip display-only query strings before media is persisted.
 *
 * `resolveMediaUrl` tags private paths with `?access_token=...` so <img> tags
 * can render them. Those tagged strings leak back into canvas node data when
 * the API response is normalized, and saving the canvas must never forward the
 * auth token (or any query string) to the backend.
 */
function stripMediaQuery(value: unknown): unknown {
  if (typeof value === 'string') {
    const raw = value.trim();
    if (!raw.startsWith('/')) return value;
    const cut = raw.search(/[?#]/);
    return cut === -1 ? value : raw.slice(0, cut);
  }
  if (Array.isArray(value)) {
    return value.map((child) => stripMediaQuery(child));
  }
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(
      ([key, child]) => [key, stripMediaQuery(child)],
    ),
  );
}

function isMediaField(key: string, value: unknown): boolean {
  const normalized = key.replaceAll('-', '_').toLowerCase();
  return MEDIA_KEYS.has(normalized)
    || (normalized === 'url' && looksLikeMediaUrl(value));
}

function stripMedia(
  value: unknown,
  path: Array<string | number>,
  media: CanvasMediaEntry[],
): unknown {
  if (Array.isArray(value)) {
    return value.map((child, index) => stripMedia(child, [...path, index], media));
  }
  if (!value || typeof value !== 'object') return value;

  const compact: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (isMediaField(key, child) && hasValue(child)) {
      media.push({ path: [...path, key], value: stripMediaQuery(child) });
      continue;
    }
    compact[key] = stripMedia(child, [...path, key], media);
  }
  return compact;
}

function clone<T>(value: T): T {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value)) as T;
}

export function compactCanvasState(
  graph: CompactCanvasGraph,
): CompactCanvasState {
  const media: CanvasMediaEntry[] = [];
  const compact = stripMedia(clone(graph), [], media) as CompactCanvasGraph;
  if (media.length > 0) {
    (compact as CompactCanvasGraph & { _canvasMediaDetached?: number })
      ._canvasMediaDetached = 1;
  }
  return {
    layout: compact,
    media,
  };
}

function setAtPath(
  target: unknown,
  path: Array<string | number>,
  value: unknown,
): void {
  if (!path.length || !target || typeof target !== 'object') return;
  let cursor = target as Record<string | number, unknown>;
  for (const segment of path.slice(0, -1)) {
    const next = cursor[segment];
    if (!next || typeof next !== 'object') return;
    cursor = next as Record<string | number, unknown>;
  }
  cursor[path[path.length - 1]] = clone(value);
}

export function hydrateCanvasState(
  layout: CompactCanvasGraph,
  media: CanvasMediaEntry[] | undefined,
): CompactCanvasGraph {
  const hydrated = clone(layout);
  delete (hydrated as CompactCanvasGraph & { _canvasMediaDetached?: number })
    ._canvasMediaDetached;
  for (const entry of media ?? []) {
    if (entry && Array.isArray(entry.path)) {
      setAtPath(hydrated, entry.path, entry.value);
    }
  }
  return hydrated;
}

export function canvasMediaSignature(media: CanvasMediaEntry[]): string {
  return JSON.stringify(media);
}
