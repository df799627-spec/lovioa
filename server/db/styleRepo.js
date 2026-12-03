import { randomUUID } from 'node:crypto';
import { db } from './promptsRepo.js';

function nowIso() {
  return new Date().toISOString();
}

function jsonText(value, fallback) {
  try {
    return JSON.stringify(value ?? fallback);
  } catch {
    return JSON.stringify(fallback);
  }
}

function parseJson(value, fallback) {
  try {
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function rowToStyle(row) {
  if (!row) return null;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    category: row.category,
    businessTypes: parseJson(row.business_types_json, []),
    tags: parseJson(row.tags_json, []),
    visual: parseJson(row.visual_json, {}),
    cinematography: parseJson(row.cinematography_json, {}),
    animation: parseJson(row.animation_json, {}),
    brand: parseJson(row.brand_json, {}),
    continuity: parseJson(row.continuity_json, {}),
    promptBlocks: parseJson(row.prompt_blocks_json, {}),
    negativeRules: parseJson(row.negative_rules_json, []),
    modelAdapters: parseJson(row.model_adapters_json, {}),
    evidence: parseJson(row.evidence_json, []),
    source: parseJson(row.source_json, {}),
    sourceKey: row.source_key || '',
    sourcePath: row.source_path || '',
    libraryNamespace: row.library_namespace,
    status: row.status,
    isPublic: !!row.is_public,
    confidence: row.confidence,
    qualityScore: row.quality_score,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function ensureStyleTables() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS style_knowledge (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'custom',
      business_types_json TEXT NOT NULL DEFAULT '[]',
      tags_json TEXT NOT NULL DEFAULT '[]',
      visual_json TEXT NOT NULL DEFAULT '{}',
      cinematography_json TEXT NOT NULL DEFAULT '{}',
      animation_json TEXT NOT NULL DEFAULT '{}',
      brand_json TEXT NOT NULL DEFAULT '{}',
      continuity_json TEXT NOT NULL DEFAULT '{}',
      prompt_blocks_json TEXT NOT NULL DEFAULT '{}',
      negative_rules_json TEXT NOT NULL DEFAULT '[]',
      model_adapters_json TEXT NOT NULL DEFAULT '{}',
      evidence_json TEXT NOT NULL DEFAULT '[]',
      source_json TEXT NOT NULL DEFAULT '{}',
      source_key TEXT NOT NULL DEFAULT '',
      source_path TEXT NOT NULL DEFAULT '',
      search_text TEXT NOT NULL DEFAULT '',
      library_namespace TEXT NOT NULL DEFAULT 'manual',
      status TEXT NOT NULL DEFAULT 'candidate',
      is_public INTEGER NOT NULL DEFAULT 1,
      confidence REAL NOT NULL DEFAULT 0.5,
      quality_score REAL,
      version TEXT NOT NULL DEFAULT '1',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_style_knowledge_category
      ON style_knowledge(category);
    CREATE INDEX IF NOT EXISTS idx_style_knowledge_namespace
      ON style_knowledge(library_namespace);
    CREATE INDEX IF NOT EXISTS idx_style_knowledge_status
      ON style_knowledge(status);
  `);
}

export function upsertStyle(style) {
  ensureStyleTables();
  const now = nowIso();
  const row = {
    id: String(style.id || randomUUID()),
    slug: String(style.slug || style.id || randomUUID()).trim(),
    name: String(style.name || style.slug || '未命名画风').trim(),
    description: String(style.description || '').trim(),
    category: String(style.category || 'custom').trim(),
    business_types_json: jsonText(style.businessTypes, []),
    tags_json: jsonText(style.tags, []),
    visual_json: jsonText(style.visual, {}),
    cinematography_json: jsonText(style.cinematography, {}),
    animation_json: jsonText(style.animation, {}),
    brand_json: jsonText(style.brand, {}),
    continuity_json: jsonText(style.continuity, {}),
    prompt_blocks_json: jsonText(style.promptBlocks, {}),
    negative_rules_json: jsonText(style.negativeRules, []),
    model_adapters_json: jsonText(style.modelAdapters, {}),
    evidence_json: jsonText(style.evidence, []),
    source_json: jsonText(style.source, {}),
    source_key: String(style.sourceKey || '').trim(),
    source_path: String(style.sourcePath || '').trim(),
    search_text: String(style.searchText || '').trim(),
    library_namespace: String(style.libraryNamespace || 'manual').trim(),
    status: String(style.status || 'candidate').trim(),
    is_public: style.isPublic === false ? 0 : 1,
    confidence: Number.isFinite(Number(style.confidence)) ? Number(style.confidence) : 0.5,
    quality_score: style.qualityScore === null || style.qualityScore === undefined
      ? null
      : Number(style.qualityScore),
    version: String(style.version ?? '1'),
    created_at: now,
    updated_at: now,
  };

  db.prepare(`
    INSERT INTO style_knowledge (
      id, slug, name, description, category,
      business_types_json, tags_json, visual_json, cinematography_json,
      animation_json, brand_json, continuity_json, prompt_blocks_json,
      negative_rules_json, model_adapters_json, evidence_json, source_json,
      source_key, source_path, search_text, library_namespace, status,
      is_public, confidence, quality_score, version, created_at, updated_at
    ) VALUES (
      @id, @slug, @name, @description, @category,
      @business_types_json, @tags_json, @visual_json, @cinematography_json,
      @animation_json, @brand_json, @continuity_json, @prompt_blocks_json,
      @negative_rules_json, @model_adapters_json, @evidence_json, @source_json,
      @source_key, @source_path, @search_text, @library_namespace, @status,
      @is_public, @confidence, @quality_score, @version, @created_at, @updated_at
    )
    ON CONFLICT(slug) DO UPDATE SET
      id = excluded.id,
      name = excluded.name,
      description = excluded.description,
      category = excluded.category,
      business_types_json = excluded.business_types_json,
      tags_json = excluded.tags_json,
      visual_json = excluded.visual_json,
      cinematography_json = excluded.cinematography_json,
      animation_json = excluded.animation_json,
      brand_json = excluded.brand_json,
      continuity_json = excluded.continuity_json,
      prompt_blocks_json = excluded.prompt_blocks_json,
      negative_rules_json = excluded.negative_rules_json,
      model_adapters_json = excluded.model_adapters_json,
      evidence_json = excluded.evidence_json,
      source_json = excluded.source_json,
      source_key = excluded.source_key,
      source_path = excluded.source_path,
      search_text = excluded.search_text,
      library_namespace = excluded.library_namespace,
      status = excluded.status,
      is_public = excluded.is_public,
      confidence = excluded.confidence,
      quality_score = excluded.quality_score,
      version = excluded.version,
      updated_at = excluded.updated_at
  `).run(row);

  return rowToStyle(db.prepare('SELECT * FROM style_knowledge WHERE slug = ?').get(row.slug));
}

export function getStyleById(id) {
  ensureStyleTables();
  return rowToStyle(db.prepare('SELECT * FROM style_knowledge WHERE id = ?').get(id));
}

export function getStyleBySlug(slug) {
  ensureStyleTables();
  return rowToStyle(db.prepare('SELECT * FROM style_knowledge WHERE slug = ?').get(slug));
}

export function listStyles({
  query = '',
  category = '',
  libraryNamespace = '',
  status = '',
  limit = 50,
  offset = 0,
} = {}) {
  ensureStyleTables();
  const clauses = ['is_public = 1'];
  const params = {};
  if (category) {
    clauses.push('category = @category');
    params.category = category;
  }
  if (libraryNamespace) {
    clauses.push('library_namespace = @libraryNamespace');
    params.libraryNamespace = libraryNamespace;
  }
  if (status) {
    clauses.push('status = @status');
    params.status = status;
  }
  if (query) {
    clauses.push('search_text LIKE @query');
    params.query = `%${query}%`;
  }
  const rows = db.prepare(`
    SELECT * FROM style_knowledge
    WHERE ${clauses.join(' AND ')}
    ORDER BY
      CASE library_namespace WHEN 'manual' THEN 0 ELSE 1 END,
      CASE status WHEN 'published' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,
      COALESCE(quality_score, 0) DESC,
      updated_at DESC
    LIMIT @limit OFFSET @offset
  `).all({
    ...params,
    limit: Math.min(Math.max(Number(limit) || 50, 1), 200),
    offset: Math.max(Number(offset) || 0, 0),
  });
  return rows.map(rowToStyle);
}

export function countStyles({
  query = '',
  category = '',
  libraryNamespace = '',
  status = '',
} = {}) {
  ensureStyleTables();
  const clauses = ['is_public = 1'];
  const params = {};
  if (category) {
    clauses.push('category = @category');
    params.category = category;
  }
  if (libraryNamespace) {
    clauses.push('library_namespace = @libraryNamespace');
    params.libraryNamespace = libraryNamespace;
  }
  if (status) {
    clauses.push('status = @status');
    params.status = status;
  }
  if (query) {
    clauses.push('search_text LIKE @query');
    params.query = `%${query}%`;
  }
  return db.prepare(`
    SELECT COUNT(*) AS count
    FROM style_knowledge
    WHERE ${clauses.join(' AND ')}
  `).get(params).count;
}

export function getStyleStats() {
  ensureStyleTables();
  return db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN library_namespace = 'manual' THEN 1 ELSE 0 END) AS manual,
      SUM(CASE WHEN library_namespace = 'source-catalog' THEN 1 ELSE 0 END) AS sourceCatalog
    FROM style_knowledge
    WHERE is_public = 1
  `).get();
}
