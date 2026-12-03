import { EXPLORE_CATEGORIES, LEGACY_CATEGORY_MAP } from '../../src/config/exploreCategories.js';
import { inferCategoryAndTags } from './promptTaxonomy.js';

const SOURCE_CATEGORIES = [
  'Portrait', 'Landscape', 'Fashion', 'Editorial', 'Abstract', 'Street',
  'UIDesign', 'Gaming', 'Architecture', 'Ecommerce', 'Food', 'Travel',
  'Illustration', 'SocialMedia', 'Avatar', 'Brand', 'Generated',
];

const CATEGORY_KEYS = EXPLORE_CATEGORIES
  .map((category) => category.key)
  .filter((key) => key !== 'featured');

const CATEGORY_PROMPT = EXPLORE_CATEGORIES
  .filter((category) => category.key !== 'featured')
  .map((category) => {
    const subcategories = category.subcategories
      .filter((item) => item.key !== 'all')
      .map((item) => `${item.key} (${item.labels.zh})`)
      .join(', ');
    return `${category.key}: ${category.labels.zh}; subcategories: ${subcategories}`;
  })
  .join('\n');

function makePromptForBatch(items) {
  return [
    '你是 AI 图片提示词分类器。',
    '请逐条判断每个提示词的用途和视觉主体，并返回严格 JSON。',
    'category 必须是旧系统分类之一，exploreCategory 必须是新版一级分类 key，exploreSubcategory 必须是该一级分类下的二级分类 key。',
    '如果没有明确二级分类，exploreSubcategory 返回 all。',
    'tags 返回 5 到 10 个简短标签，使用中文或英文均可。',
    'confidence 返回 0 到 1 之间的小数。',
    '',
    `旧系统分类: ${SOURCE_CATEGORIES.join(', ')}`,
    `新版分类和二级分类:\n${CATEGORY_PROMPT}`,
    '',
    '只返回以下 JSON 结构，不要 markdown，不要解释：',
    '{"results":[{"id":"...","category":"Ecommerce","exploreCategory":"ecommerce","exploreSubcategory":"kidswear","tags":["童装","商品主图"],"confidence":0.95}]}',
    '',
    '输入:',
    ...items.map((item) => `- id=${item.id}; prompt=${JSON.stringify(item.prompt)}`),
  ].join('\n');
}

function parseJson(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    const first = text.indexOf('{');
    const last = text.lastIndexOf('}');
    if (first >= 0 && last > first) {
      try { return JSON.parse(text.slice(first, last + 1)); } catch {}
    }
  }
  return null;
}

function normalizeTags(tags) {
  if (!Array.isArray(tags)) return [];
  return [...new Set(
    tags
      .map((tag) => String(tag || '').trim().toLowerCase())
      .filter(Boolean),
  )].slice(0, 12);
}

function normalizeCategoryKey(value) {
  const normalized = String(value || '').trim().toLowerCase();
  const match = EXPLORE_CATEGORIES.find((category) =>
    category.key.toLowerCase() === normalized
    || category.labels.zh.toLowerCase() === normalized
    || category.labels.en.toLowerCase() === normalized,
  );
  return match?.key || '';
}

function normalizeSubcategoryKey(category, value) {
  const normalized = String(value || '').trim().toLowerCase();
  const match = category.subcategories.find((item) => {
    if (item.key.toLowerCase() === normalized) return true;
    if (item.labels.zh.toLowerCase() === normalized) return true;
    if (item.labels.en.toLowerCase() === normalized) return true;
    return item.keywords.some((keyword) => {
      const candidate = String(keyword || '').toLowerCase();
      return candidate === normalized
        || candidate.includes(normalized)
        || normalized.includes(candidate);
    });
  });
  return match?.key || '';
}

function validateResult(row, item) {
  const id = String(row?.id || '');
  if (id !== String(item.id)) {
    throw new Error(`Explore classification returned an unexpected id: ${id || '(empty)'}`);
  }
  if (!SOURCE_CATEGORIES.includes(row?.category)) {
    throw new Error(`Explore classification returned an invalid source category for ${id}`);
  }
  const exploreCategory = normalizeCategoryKey(row?.exploreCategory);
  if (!CATEGORY_KEYS.includes(exploreCategory)) {
    throw new Error(`Explore classification returned an invalid explore category for ${id}`);
  }
  const category = EXPLORE_CATEGORIES.find((entry) => entry.key === exploreCategory);
  const exploreSubcategory = normalizeSubcategoryKey(category, row?.exploreSubcategory);
  if (!exploreSubcategory) {
    throw new Error(`Explore classification returned an invalid subcategory for ${id}`);
  }
  const confidence = Number(row?.confidence);
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
    throw new Error(`Explore classification returned an invalid confidence for ${id}`);
  }
  const tags = normalizeTags(row.tags);
  if (tags.length < 1) {
    throw new Error(`Explore classification returned no tags for ${id}`);
  }
  return {
    id,
    category: row.category,
    exploreCategory,
    exploreSubcategory,
    tags,
    confidence,
    source: 'llm',
  };
}

export async function classifyExplorePromptBatch(items, options = {}) {
  const apiKey = String(options.apiKey || process.env.DEEPSEEK_API_KEY || '').trim();
  if (!apiKey) throw new Error('DEEPSEEK_API_KEY is missing');
  const baseUrl = String(options.baseUrl || process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1')
    .replace(/\/+$/, '');
  const model = String(options.model || process.env.DEEPSEEK_TAG_MODEL || 'deepseek-chat');
  const timeoutMs = Math.max(1000, Number(options.timeoutMs || 120000));
  const maxNetworkRetries = Math.max(0, Number(options.maxNetworkRetries ?? 2));

  if (!Array.isArray(items) || items.length === 0) return [];

  const request = {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      max_tokens: 3200,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'Output strict JSON only.' },
        { role: 'user', content: makePromptForBatch(items) },
      ],
    }),
  };

  let response;
  for (let attempt = 0; attempt <= maxNetworkRetries; attempt += 1) {
    try {
      response = await fetch(`${baseUrl}/chat/completions`, {
        ...request,
        signal: AbortSignal.timeout(timeoutMs),
      });
      break;
    } catch (error) {
      const isTimeout = error?.name === 'TimeoutError'
        || error?.name === 'AbortError'
        || error?.cause?.code === 'ETIMEDOUT'
        || error?.cause?.code === 'UND_ERR_CONNECT_TIMEOUT';
      if (!isTimeout || attempt >= maxNetworkRetries) {
        if (isTimeout) throw new Error(`DeepSeek request timed out after ${timeoutMs}ms`);
        throw error;
      }
      const delayMs = 1000 * (2 ** attempt);
      console.warn(`[exploreTagging] transient network error, retry ${attempt + 1}/${maxNetworkRetries} after ${delayMs}ms`);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`DeepSeek HTTP ${response.status}: ${body.slice(0, 500)}`);
  }

  const data = await response.json();
  const parsed = parseJson(data?.choices?.[0]?.message?.content);
  const rows = Array.isArray(parsed?.results) ? parsed.results : [];
  const byId = new Map(rows.map((row) => [String(row?.id || ''), row]));

  if (byId.size !== items.length) {
    throw new Error(`Explore classification returned ${byId.size}/${items.length} results`);
  }

  return items.map((item) => validateResult(byId.get(String(item.id)), item));
}

export async function classifyExplorePromptsInParallel(items, options = {}) {
  const batchSize = Math.max(1, Number(options.batchSize || 10));
  const concurrency = Math.max(1, Number(options.concurrency || 2));
  const chunks = [];
  for (let i = 0; i < items.length; i += batchSize) {
    chunks.push(items.slice(i, i + batchSize));
  }

  const results = [];
  let cursor = 0;
  const classifyChunk = async (chunk) => {
    try {
      return await classifyExplorePromptBatch(chunk, options);
    } catch (error) {
      const isShapeError = /^Explore classification returned /.test(String(error?.message || ''));
      if (!isShapeError || chunk.length <= 1) throw error;
      const midpoint = Math.ceil(chunk.length / 2);
      console.warn(`[exploreTagging] invalid model batch, retrying as ${midpoint}+${chunk.length - midpoint}`);
      const left = await classifyChunk(chunk.slice(0, midpoint));
      const right = await classifyChunk(chunk.slice(midpoint));
      return [...left, ...right];
    }
  };
  const workers = Array.from({ length: Math.min(concurrency, chunks.length) }).map(async () => {
    while (cursor < chunks.length) {
      const chunk = chunks[cursor++];
      const tagged = await classifyChunk(chunk);
      results.push(...tagged);
    }
  });
  await Promise.all(workers);
  return results;
}

export function inferExploreFallback(prompt = '') {
  const inferred = inferCategoryAndTags(prompt);
  return {
    category: inferred.category,
    exploreCategory: LEGACY_CATEGORY_MAP[inferred.category] || 'featured',
    exploreSubcategory: 'all',
    tags: inferred.tags,
    confidence: 0,
    source: 'rules',
  };
}
