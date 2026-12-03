import { createHash, randomBytes, randomUUID } from 'crypto';
import {
  db,
  normalizePublicMediaUrl,
  sanitizePublicText,
} from './promptsRepo.js';

const MAX_EVENT_PAYLOAD_LENGTH = 240000;
const MAX_ARTIFACT_PAYLOAD_LENGTH = 8000000;
const MAX_STRING_LENGTH = 50000;
const PRIVATE_KEYS = new Set([
  'apikey',
  'authorization',
  'password',
  'passwordhash',
  'secret',
  'token',
  'access_token',
  'refresh_token',
  'cookie',
  'set-cookie',
]);

function hashShareToken(token) {
  return createHash('sha256').update(String(token || '')).digest('hex');
}

let tablesReady = false;

function nowIso() {
  return new Date().toISOString();
}

function normalizeString(value, maxLength = MAX_STRING_LENGTH) {
  return String(value || '').trim().slice(0, maxLength);
}

function deriveRunTitle(prompt) {
  const value = normalizeString(prompt, MAX_STRING_LENGTH);
  if (!value) return '未命名任务';
  const firstParagraph = value.split(/\n\s*\n/)[0].replace(/\s+/g, ' ').trim();
  return firstParagraph.length <= 160
    ? firstParagraph
    : `${firstParagraph.slice(0, 157).trim()}…`;
}

function ensureColumn(tableName, columnName, definition) {
  const columns = db.prepare(`PRAGMA table_info(${tableName})`).all();
  if (columns.some(column => column.name === columnName)) return;
  db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
}

function snapshotValue(value, key = '') {
  if (PRIVATE_KEYS.has(String(key).toLowerCase())) return '[redacted]';
  if (typeof value === 'string') return value.slice(0, MAX_STRING_LENGTH);
  if (Array.isArray(value)) return value.map(item => snapshotValue(item, key));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([entryKey, entryValue]) => [
      entryKey,
      snapshotValue(entryValue, entryKey),
    ]),
  );
}

function serializePayload(value) {
  const snapshot = snapshotValue(value);
  const serialized = JSON.stringify(snapshot === undefined ? null : snapshot);
  if (serialized.length <= MAX_EVENT_PAYLOAD_LENGTH) return serialized;
  return JSON.stringify({
    truncated: true,
    preview: serialized.slice(0, MAX_EVENT_PAYLOAD_LENGTH - 80),
  });
}

function serializeArtifact(value) {
  const snapshot = snapshotValue(value);
  const serialized = JSON.stringify(snapshot === undefined ? null : snapshot);
  if (serialized.length > MAX_ARTIFACT_PAYLOAD_LENGTH) {
    throw new Error(
      `Agent artifact payload exceeds ${MAX_ARTIFACT_PAYLOAD_LENGTH} characters`,
    );
  }
  return serialized;
}

export function ensureAgentRunTables() {
  if (tablesReady) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      agent_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL DEFAULT '',
      title_text TEXT NOT NULL DEFAULT '',
      prompt_text TEXT NOT NULL DEFAULT '',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'running',
      error_code TEXT NOT NULL DEFAULT '',
      error_message TEXT NOT NULL DEFAULT '',
      last_seq INTEGER NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL,
      finished_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_agent_runs_user_started
      ON agent_runs(user_id, started_at DESC);
    CREATE INDEX IF NOT EXISTS idx_agent_runs_status_started
      ON agent_runs(status, started_at DESC);

    CREATE TABLE IF NOT EXISTS agent_run_events (
      run_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      turn INTEGER,
      step INTEGER,
      payload_json TEXT NOT NULL DEFAULT '{}',
      offset_ms INTEGER NOT NULL DEFAULT 0,
      visibility TEXT NOT NULL DEFAULT 'internal',
      created_at TEXT NOT NULL,
      PRIMARY KEY (run_id, seq),
      FOREIGN KEY (run_id) REFERENCES agent_runs(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_agent_run_events_run_seq
      ON agent_run_events(run_id, seq);

    CREATE TABLE IF NOT EXISTS agent_run_artifacts (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      artifact_type TEXT NOT NULL,
      turn INTEGER,
      step INTEGER,
      chunk_index INTEGER,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (run_id) REFERENCES agent_runs(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_agent_run_artifacts_run_created
      ON agent_run_artifacts(run_id, created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_agent_run_artifacts_run_type
      ON agent_run_artifacts(run_id, artifact_type, created_at ASC);

    CREATE TABLE IF NOT EXISTS agent_run_checkpoints (
      run_id TEXT NOT NULL,
      checkpoint_seq INTEGER NOT NULL,
      step INTEGER,
      phase TEXT NOT NULL,
      state_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (run_id, checkpoint_seq),
      FOREIGN KEY (run_id) REFERENCES agent_runs(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_agent_run_checkpoints_run_seq
      ON agent_run_checkpoints(run_id, checkpoint_seq DESC);

    CREATE TABLE IF NOT EXISTS agent_run_shares (
      token_hash TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT,
      revoked_at TEXT,
      view_count INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (run_id) REFERENCES agent_runs(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_agent_run_shares_run
      ON agent_run_shares(run_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS agent_run_showcases (
      run_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (run_id) REFERENCES agent_runs(id) ON DELETE CASCADE
    );
  `);
  ensureColumn('agent_runs', 'title_text', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('agent_run_events', 'offset_ms', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('agent_run_events', 'visibility', "TEXT NOT NULL DEFAULT 'internal'");
  ensureColumn('agent_run_shares', 'view_count', 'INTEGER NOT NULL DEFAULT 0');
  db.exec(`
    UPDATE agent_run_events
    SET visibility = 'public'
    WHERE visibility = 'internal'
      AND event_type IN (
        'user_message',
        'step_started',
        'tool_result',
        'run_completed',
        'run_failed',
        'run_cancelled'
      )
    ;
    UPDATE agent_run_events
    SET visibility = 'internal'
    WHERE event_type = 'model_response'
    ;
  `);
  tablesReady = true;
}

function parseJson(value, fallback) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function rowToAgentRun(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    agentId: row.agent_id,
    conversationId: row.conversation_id || '',
    title: row.title_text || deriveRunTitle(row.prompt_text),
    prompt: row.prompt_text || '',
    metadata: parseJson(row.metadata_json || '{}', {}),
    status: row.status,
    errorCode: row.error_code || '',
    errorMessage: row.error_message || '',
    lastSeq: Number(row.last_seq || 0),
    startedAt: row.started_at,
    finishedAt: row.finished_at || null,
  };
}

function rowToAgentEvent(row) {
  return {
    runId: row.run_id,
    seq: Number(row.seq),
    type: row.event_type,
    turn: row.turn === null ? null : Number(row.turn),
    step: row.step === null ? null : Number(row.step),
    payload: parseJson(row.payload_json || '{}', {}),
    offsetMs: Number(row.offset_ms || 0),
    visibility: row.visibility || 'internal',
    createdAt: row.created_at,
  };
}

function rowToAgentArtifact(row) {
  if (!row) return null;
  return {
    id: row.id,
    runId: row.run_id,
    type: row.artifact_type,
    turn: row.turn === null ? null : Number(row.turn),
    step: row.step === null ? null : Number(row.step),
    chunkIndex: row.chunk_index === null ? null : Number(row.chunk_index),
    payload: parseJson(row.payload_json || 'null', null),
    createdAt: row.created_at,
  };
}

function rowToAgentCheckpoint(row) {
  if (!row) return null;
  return {
    runId: row.run_id,
    seq: Number(row.checkpoint_seq),
    step: row.step === null ? null : Number(row.step),
    phase: row.phase,
    state: parseJson(row.state_json || '{}', {}),
    createdAt: row.created_at,
  };
}

export function beginAgentRun({
  id = randomUUID(),
  userId,
  agentId,
  conversationId = '',
  title = '',
  prompt = '',
  metadata = {},
} = {}) {
  ensureAgentRunTables();
  const normalizedUserId = normalizeString(userId, 160);
  const normalizedAgentId = normalizeString(agentId, 120);
  if (!normalizedUserId) throw new Error('Agent run userId is required');
  if (!normalizedAgentId) throw new Error('Agent run agentId is required');

  const startedAt = nowIso();
  db.prepare(`
    INSERT INTO agent_runs (
      id, user_id, agent_id, conversation_id, title_text, prompt_text, metadata_json,
      status, started_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'running', ?)
  `).run(
    normalizeString(id, 160),
    normalizedUserId,
    normalizedAgentId,
    normalizeString(conversationId, 160),
    normalizeString(title, 160) || deriveRunTitle(prompt),
    normalizeString(prompt),
    serializePayload(metadata),
    startedAt,
  );

  return getAgentRunForUser(id, normalizedUserId);
}

export function appendAgentRunEvent({
  runId,
  type,
  turn = null,
  step = null,
  visibility = 'internal',
  payload = {},
} = {}) {
  ensureAgentRunTables();
  const normalizedRunId = normalizeString(runId, 160);
  const eventType = normalizeString(type, 120);
  if (!normalizedRunId) throw new Error('Agent event runId is required');
  if (!eventType) throw new Error('Agent event type is required');

  const append = db.transaction(() => {
    const run = db.prepare(`
      SELECT
        agent_runs.last_seq,
        agent_runs.started_at,
        (
          SELECT offset_ms
          FROM agent_run_events
          WHERE run_id = agent_runs.id
          ORDER BY seq DESC
          LIMIT 1
        ) AS last_offset_ms
      FROM agent_runs
      WHERE agent_runs.id = ?
    `).get(normalizedRunId);
    if (!run) throw new Error(`Agent run "${normalizedRunId}" does not exist`);
    const seq = Number(run.last_seq || 0) + 1;
    const createdAt = nowIso();
    const measuredOffsetMs = Math.max(
      0,
      Date.parse(createdAt) - (Date.parse(run.started_at) || Date.parse(createdAt)),
    );
    const offsetMs = Math.max(Number(run.last_offset_ms || 0), measuredOffsetMs);
    db.prepare(`
      INSERT INTO agent_run_events (
        run_id, seq, event_type, turn, step, payload_json, offset_ms, visibility, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      normalizedRunId,
      seq,
      eventType,
      Number.isInteger(turn) ? turn : null,
      Number.isInteger(step) ? step : null,
      serializePayload(payload),
      offsetMs,
      normalizeString(visibility, 32) || 'internal',
      createdAt,
    );
    db.prepare('UPDATE agent_runs SET last_seq = ? WHERE id = ?').run(seq, normalizedRunId);
    return seq;
  });

  return append();
}

export function appendAgentRunArtifact({
  id = randomUUID(),
  runId,
  type,
  turn = null,
  step = null,
  chunkIndex = null,
  payload = null,
} = {}) {
  ensureAgentRunTables();
  const normalizedRunId = normalizeString(runId, 160);
  const artifactType = normalizeString(type, 120);
  if (!normalizedRunId) throw new Error('Agent artifact runId is required');
  if (!artifactType) throw new Error('Agent artifact type is required');

  const artifactId = normalizeString(id, 160);
  const run = db.prepare('SELECT id FROM agent_runs WHERE id = ?').get(normalizedRunId);
  if (!run) throw new Error(`Agent run "${normalizedRunId}" does not exist`);

  db.prepare(`
    INSERT INTO agent_run_artifacts (
      id, run_id, artifact_type, turn, step, chunk_index, payload_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    artifactId,
    normalizedRunId,
    artifactType,
    Number.isInteger(turn) ? turn : null,
    Number.isInteger(step) ? step : null,
    Number.isInteger(chunkIndex) ? chunkIndex : null,
    serializeArtifact(payload),
    nowIso(),
  );
  return artifactId;
}

export function saveAgentRunCheckpoint({
  runId,
  step = null,
  phase = 'unknown',
  state = {},
} = {}) {
  ensureAgentRunTables();
  const normalizedRunId = normalizeString(runId, 160);
  const normalizedPhase = normalizeString(phase, 120);
  if (!normalizedRunId) throw new Error('Agent checkpoint runId is required');
  if (!normalizedPhase) throw new Error('Agent checkpoint phase is required');

  const save = db.transaction(() => {
    const run = db.prepare('SELECT id FROM agent_runs WHERE id = ?').get(normalizedRunId);
    if (!run) throw new Error(`Agent run "${normalizedRunId}" does not exist`);
    const last = db.prepare(`
      SELECT checkpoint_seq
      FROM agent_run_checkpoints
      WHERE run_id = ?
      ORDER BY checkpoint_seq DESC
      LIMIT 1
    `).get(normalizedRunId);
    const checkpointSeq = Number(last?.checkpoint_seq || 0) + 1;
    db.prepare(`
      INSERT INTO agent_run_checkpoints (
        run_id, checkpoint_seq, step, phase, state_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      normalizedRunId,
      checkpointSeq,
      Number.isInteger(step) ? step : null,
      normalizedPhase,
      serializeArtifact(state),
      nowIso(),
    );
    return checkpointSeq;
  });
  return save();
}

export function finishAgentRun({
  runId,
  status,
  errorCode = '',
  errorMessage = '',
} = {}) {
  ensureAgentRunTables();
  const normalizedStatus = ['completed', 'failed', 'cancelled'].includes(status)
    ? status
    : 'failed';
  db.prepare(`
    UPDATE agent_runs
    SET status = ?, error_code = ?, error_message = ?, finished_at = ?
    WHERE id = ?
  `).run(
    normalizedStatus,
    normalizeString(errorCode, 120),
    normalizeString(errorMessage, 2000),
    nowIso(),
    normalizeString(runId, 160),
  );
  return getAgentRun(runId);
}

export function getAgentRun(runId) {
  ensureAgentRunTables();
  const row = db.prepare('SELECT * FROM agent_runs WHERE id = ?').get(normalizeString(runId, 160));
  return rowToAgentRun(row);
}

export function getAgentRunForUser(runId, userId) {
  ensureAgentRunTables();
  const row = db.prepare(`
    SELECT * FROM agent_runs
    WHERE id = ? AND user_id = ?
  `).get(normalizeString(runId, 160), normalizeString(userId, 160));
  return rowToAgentRun(row);
}

export function getLatestAgentRunCheckpoint(runId, userId) {
  ensureAgentRunTables();
  const run = getAgentRunForUser(runId, userId);
  if (!run) return null;
  const row = db.prepare(`
    SELECT run_id, checkpoint_seq, step, phase, state_json, created_at
    FROM agent_run_checkpoints
    WHERE run_id = ?
    ORDER BY checkpoint_seq DESC
    LIMIT 1
  `).get(run.id);
  return rowToAgentCheckpoint(row);
}

export function listAgentRunArtifacts(runId, userId, { type = '', limit = 100 } = {}) {
  ensureAgentRunTables();
  const run = getAgentRunForUser(runId, userId);
  if (!run) return null;
  const normalizedType = normalizeString(type, 120);
  const normalizedLimit = Math.min(
    2000,
    Math.max(1, Number.isFinite(Number(limit)) ? Math.floor(Number(limit)) : 100),
  );
  const rows = db.prepare(`
    SELECT id, run_id, artifact_type, turn, step, chunk_index, payload_json, created_at
    FROM agent_run_artifacts
    WHERE run_id = ?
      AND (? = '' OR artifact_type = ?)
    ORDER BY created_at ASC
    LIMIT ?
  `).all(run.id, normalizedType, normalizedType, normalizedLimit);
  return rows.map(rowToAgentArtifact);
}

export function getAgentRunArtifact(runId, userId, artifactId) {
  ensureAgentRunTables();
  const run = getAgentRunForUser(runId, userId);
  if (!run) return null;
  const row = db.prepare(`
    SELECT id, run_id, artifact_type, turn, step, chunk_index, payload_json, created_at
    FROM agent_run_artifacts
    WHERE run_id = ? AND id = ?
  `).get(run.id, normalizeString(artifactId, 160));
  return rowToAgentArtifact(row);
}

export function listAgentRunEvents(runId, userId) {
  ensureAgentRunTables();
  const run = getAgentRunForUser(runId, userId);
  if (!run) return null;
  const rows = db.prepare(`
    SELECT run_id, seq, event_type, turn, step, payload_json, offset_ms, visibility, created_at
    FROM agent_run_events
    WHERE run_id = ?
    ORDER BY seq ASC
  `).all(run.id);
  const checkpoint = getLatestAgentRunCheckpoint(run.id, userId);
  const runStartedAt = Date.parse(run.startedAt);
  let lastOffsetMs = 0;
  const events = rows.map(row => {
    const event = rowToAgentEvent(row);
    const timestampOffset = Date.parse(event.createdAt) - runStartedAt;
    event.offsetMs = Math.max(
      lastOffsetMs,
      event.offsetMs,
      Number.isFinite(timestampOffset) ? timestampOffset : 0,
    );
    lastOffsetMs = event.offsetMs;
    return event;
  });
  return {
    run,
    events,
    checkpoint: checkpoint
      ? {
          runId: checkpoint.runId,
          seq: checkpoint.seq,
          step: checkpoint.step,
          phase: checkpoint.phase,
          createdAt: checkpoint.createdAt,
        }
      : null,
  };
}

function firstPayloadEvent(events, type) {
  return events.find(event => event.type === type) || null;
}

function firstPayloadArtifact(artifacts, type) {
  return artifacts.find(artifact => artifact.type === type) || null;
}

function cleanPublicReplayText(value, maxLength = 2400) {
  const text = String(value || '')
    .replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, ' ')
    .replace(/<\/?(?:name|arguments|summary|tool_call)>/gi, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.length > maxLength ? `${text.slice(0, maxLength - 1).trim()}…` : text;
}

function publicModelResponse(value) {
  let text = String(value || '');
  try {
    const parsed = JSON.parse(text);
    if (parsed?.type === 'final' && typeof parsed.message === 'string') {
      text = parsed.message;
    }
  } catch {
    // Older runs stored the model's final response as a JSON decision object.
  }
  return cleanPublicReplayText(sanitizePublicText(text));
}

function publicStepResult(result) {
  if (!result || typeof result !== 'object') {
    return result
      ? { message: cleanPublicReplayText(sanitizePublicText(result), 1000) }
      : null;
  }
  const message = result.message || result.summary || '';
  const safe = {};
  if (message) safe.message = cleanPublicReplayText(sanitizePublicText(message), 1000);
  for (const key of ['count', 'files', 'matches', 'shotCount', 'referenceAssetCount']) {
    const value = key === 'files' && Array.isArray(result[key])
      ? result[key].length
      : Number(result[key]);
    if (result[key] !== undefined && result[key] !== null && Number.isFinite(value)) safe[key] = value;
  }
  if (typeof result.title === 'string') {
    safe.title = cleanPublicReplayText(sanitizePublicText(result.title), 160);
  }
  if (Array.isArray(result.selected)) {
    safe.selected = result.selected
      .filter(value => typeof value === 'string')
      .slice(0, 12)
      .map(value => cleanPublicReplayText(sanitizePublicText(value), 120));
  }
  return Object.keys(safe).length ? safe : null;
}

function changedWorkspaceItems(before, after, key) {
  const previousItems = Array.isArray(before?.[key]) ? before[key] : [];
  const nextItems = Array.isArray(after?.[key]) ? after[key] : [];
  const itemKey = (item, index) => String(
    item?.id
      || item?.storyboardId
      || item?.key
      || item?.name
      || `index:${item?.index ?? index}`,
  );
  const previousByKey = new Map(
    previousItems.map((item, index) => [itemKey(item, index), JSON.stringify(item)]),
  );

  return nextItems.filter((item, index) => (
    previousByKey.get(itemKey(item, index)) !== JSON.stringify(item)
  ));
}

function publicStepOutputs(before, after) {
  const outputs = [];
  const append = (items, project) => {
    for (const item of items) {
      const output = project(item);
      if (output) outputs.push(output);
    }
  };
  const safeText = (value, limit = 1200) => cleanPublicReplayText(
    sanitizePublicText(value),
    limit,
  );

  append(changedWorkspaceItems(before, after, 'images'), item => {
    const url = normalizePublicMediaUrl(item?.url, 'image');
    return {
      type: 'image',
      title: safeText(item?.title || item?.meta || '生成图片', 160),
      description: safeText(item?.meta || item?.category, 400),
      ...(url && url !== '/image-placeholder.svg' ? { url } : {}),
    };
  });
  append(changedWorkspaceItems(before, after, 'videos'), item => {
    const url = normalizePublicMediaUrl(item?.url, 'video');
    return {
      type: 'video',
      title: safeText(item?.title || item?.meta || '生成视频', 160),
      description: safeText(item?.meta, 400),
      ...(url ? { url } : {}),
    };
  });
  append(changedWorkspaceItems(before, after, 'storyboardShots'), item => ({
    type: 'storyboard',
    title: safeText(item?.title || item?.scene || '分镜', 160),
    description: safeText(item?.description || item?.prompt || item?.imagePrompt || item?.videoPrompt),
  }));
  append(changedWorkspaceItems(before, after, 'referenceAssets'), item => ({
    type: 'reference',
    title: safeText(item?.name || item?.type || '参考资产', 160),
    description: safeText(item?.description || item?.prompt),
  }));
  append(changedWorkspaceItems(before, after, 'files'), item => {
    const url = normalizePublicMediaUrl(item?.url, 'video');
    return {
      type: 'file',
      title: safeText(item?.name || item?.title || '任务文件', 160),
      description: safeText(item?.mimeType, 120),
      ...(url ? { url } : {}),
    };
  });

  return {
    items: outputs.slice(0, 40),
    omittedCount: Math.max(0, outputs.length - 40),
  };
}

function publicRecordedToolOutputs(step) {
  const result = step?.result;
  if (!result || result.ok === false) return [];
  const safeText = (value, limit = 1200) => cleanPublicReplayText(
    sanitizePublicText(value),
    limit,
  );

  if (step.tool === 'create_storyboard' && result.type === 'storyboard') {
    const storyboard = result.storyboard || {};
    const shots = (Array.isArray(storyboard.shots) ? storyboard.shots : []).map(shot => ({
      type: 'storyboard',
      title: safeText(shot?.title || shot?.scene || storyboard.title || '分镜', 160),
      description: safeText(
        shot?.description || shot?.prompt || shot?.imagePrompt || shot?.videoPrompt,
      ),
    }));
    const referenceAssets = (Array.isArray(storyboard.referenceAssets)
      ? storyboard.referenceAssets
      : []).map(asset => ({
        type: 'reference',
        title: safeText(asset?.name || asset?.type || '参考资产', 160),
        description: safeText(asset?.description || asset?.prompt),
      }));
    return [...shots, ...referenceAssets].slice(0, 40);
  }

  if (step.tool === 'write_file' && result.type === 'file_write' && result.file) {
    const file = result.file;
    const url = normalizePublicMediaUrl(file.url, 'video');
    return [{
      type: 'file',
      title: safeText(file.name || file.title || file.filename || '任务文件', 160),
      description: safeText(file.mimeType, 120),
      ...(url ? { url } : {}),
    }];
  }

  return [];
}

const PUBLIC_TOOL_TITLES = {
  read: '读取内容',
  write: '写入文件',
  edit: '修改文件',
  search: '查询内容',
  bash: '执行命令',
  read_workspace: '查看工作区',
  read_image: '查看图片素材',
  read_file: '查看文件',
  read_storyboard: '查看分镜',
  search_assets: '查找相关素材',
  search_skills: '查找可用能力',
  load_skill: '准备任务能力',
  search_styles: '查找创作风格',
  load_style: '准备创作风格',
  write_file: '写入文件',
  create_storyboard: '创建分镜',
  update_storyboard: '更新分镜',
  delete_image: '删除图片',
  delete_storyboard: '删除分镜',
  create_image: '生成图片',
  create_video: '生成视频',
};

const PUBLIC_WORKSPACE_COLLECTIONS = [
  'images',
  'videos',
  'storyboardShots',
  'referenceAssets',
  'files',
];

function publicWorkspaceItemKey(item, index) {
  return String(
    item?.id
      || item?.storyboardId
      || item?.key
      || item?.name
      || `index:${item?.index ?? index}`,
  );
}

function emptyPublicWorkspaceSnapshot() {
  return {
    version: 1,
    workspaceId: '',
    workspaceRoot: '',
    images: [],
    videos: [],
    storyboardShots: [],
    referenceAssets: [],
    files: [],
    agentFileIds: [],
    selectedImageIds: [],
    activeShotId: '',
    counts: {
      images: 0,
      videos: 0,
      storyboardShots: 0,
      referenceAssets: 0,
      files: 0,
    },
  };
}

function clonePublicWorkspaceSnapshot(snapshot) {
  return {
    ...snapshot,
    ...Object.fromEntries(PUBLIC_WORKSPACE_COLLECTIONS.map(key => [
      key,
      snapshot[key].map(item => ({ ...item })),
    ])),
    agentFileIds: [...snapshot.agentFileIds],
    selectedImageIds: [...snapshot.selectedImageIds],
    workspaceId: snapshot.workspaceId || '',
    workspaceRoot: snapshot.workspaceRoot || '',
    counts: { ...snapshot.counts },
  };
}

function publicWorkspaceItem(item, collection) {
  const safeText = (value, limit = 400) => cleanPublicReplayText(
    sanitizePublicText(value),
    limit,
  );
  const id = safeText(item?.id, 160);
  if (!id) return null;

  if (collection === 'images') {
    const url = normalizePublicMediaUrl(item?.url, 'image');
    const storyboardShotId = safeText(item?.storyboardShotId, 160);
    return {
      id,
      title: safeText(item?.title || item?.meta || '工作区图片', 160),
      meta: safeText(item?.meta || item?.category, 400),
      category: safeText(item?.category, 120),
      url: url === '/image-placeholder.svg' ? '' : url,
      storyboardShotId,
      ...(storyboardShotId ? { versionGroupKey: `shot:${storyboardShotId}` } : {}),
    };
  }

  if (collection === 'videos') {
    return {
      id,
      title: safeText(item?.title || item?.meta || '工作区视频', 160),
      meta: safeText(item?.meta, 400),
      url: normalizePublicMediaUrl(item?.url, 'video'),
      shotId: safeText(item?.shotId, 160),
      storyboardId: safeText(item?.storyboardId, 160),
    };
  }

  if (collection === 'storyboardShots') {
    return {
      id,
      storyboardId: safeText(item?.storyboardId, 160),
      scene: safeText(item?.scene, 40),
      title: safeText(item?.title || item?.scene || '分镜', 160),
      description: safeText(
        item?.description || item?.prompt || item?.imagePrompt || item?.videoPrompt,
      ),
      referenceAssetIds: Array.isArray(item?.referenceAssetIds)
        ? item.referenceAssetIds.map(value => safeText(value, 160)).filter(Boolean)
        : [],
      referenceAssetKeys: Array.isArray(item?.referenceAssetKeys)
        ? item.referenceAssetKeys.map(value => safeText(value, 512)).filter(Boolean)
        : [],
    };
  }

  if (collection === 'referenceAssets') {
    return {
      id,
      key: safeText(item?.key, 512),
      type: safeText(item?.type, 120),
      name: safeText(item?.name || item?.type || '参考资产', 160),
      description: safeText(item?.description || item?.prompt),
    };
  }

  return {
    id,
    name: safeText(item?.name || item?.title || '任务文件', 160),
    title: safeText(item?.title || item?.name || '任务文件', 160),
    path: safeText(item?.relativePath || item?.path || item?.name || item?.title, 512),
    directory: safeText(item?.directory, 240),
    workspaceId: safeText(item?.workspaceId, 160),
    workspaceRoot: safeText(item?.workspaceRoot, 240),
    mimeType: safeText(item?.mimeType, 120),
    size: Math.max(0, Number(item?.size) || 0),
    url: normalizePublicMediaUrl(item?.url, 'video'),
  };
}

function projectPublicWorkspaceSnapshot(source) {
  const snapshot = emptyPublicWorkspaceSnapshot();
  if (!source || typeof source !== 'object') return snapshot;
  snapshot.workspaceId = cleanPublicReplayText(sanitizePublicText(source.workspaceId), 160);
  snapshot.workspaceRoot = cleanPublicReplayText(sanitizePublicText(source.workspaceRoot), 240);

  for (const collection of PUBLIC_WORKSPACE_COLLECTIONS) {
    const sourceItems = Array.isArray(source[collection]) ? source[collection] : [];
    snapshot[collection] = sourceItems
      .map(item => publicWorkspaceItem(item, collection))
      .filter(Boolean);
    snapshot.counts[collection] = snapshot[collection].length;
  }

  const fileIds = new Set(snapshot.files.map(file => file.id));
  snapshot.agentFileIds = (Array.isArray(source.agentFileIds) ? source.agentFileIds : [])
    .map(value => String(value || '').trim())
    .filter(value => fileIds.has(value));
  const imageIds = new Set(snapshot.images.map(image => image.id));
  snapshot.selectedImageIds = (Array.isArray(source.selectedImageIds) ? source.selectedImageIds : [])
    .map(value => String(value || '').trim())
    .filter(value => imageIds.has(value));
  const shotIds = new Set(snapshot.storyboardShots.map(shot => shot.id));
  const activeShotId = String(source.activeShotId || '').trim();
  snapshot.activeShotId = shotIds.has(activeShotId)
    ? activeShotId
    : snapshot.storyboardShots[0]?.id || '';
  return snapshot;
}

function applyPublicWorkspaceChanges(snapshot, before, after) {
  const next = clonePublicWorkspaceSnapshot(snapshot);
  next.workspaceId = cleanPublicReplayText(sanitizePublicText(after?.workspaceId), 160);
  next.workspaceRoot = cleanPublicReplayText(sanitizePublicText(after?.workspaceRoot), 240);
  for (const collection of PUBLIC_WORKSPACE_COLLECTIONS) {
    const beforeItems = Array.isArray(before?.[collection]) ? before[collection] : [];
    const afterItems = Array.isArray(after?.[collection]) ? after[collection] : [];
    const beforeKeys = new Set(beforeItems.map(publicWorkspaceItemKey));
    const afterKeys = new Set(afterItems.map(publicWorkspaceItemKey));
    const removedKeys = new Set([...beforeKeys].filter(key => !afterKeys.has(key)));
    const entries = new Map(next[collection].map(item => [
      publicWorkspaceItemKey(item),
      item,
    ]));

    removedKeys.forEach(key => entries.delete(key));
    changedWorkspaceItems(before, after, collection).forEach(item => {
      const key = publicWorkspaceItemKey(item);
      const projected = publicWorkspaceItem(item, collection);
      if (projected) entries.set(key, projected);
    });
    next[collection] = [...entries.values()];
  }

  const publicFileIds = new Set(next.files.map(file => file.id));
  next.agentFileIds = (Array.isArray(after?.agentFileIds) ? after.agentFileIds : [])
    .map(value => String(value || '').trim())
    .filter(value => publicFileIds.has(value));
  const publicImageIds = new Set(next.images.map(image => image.id));
  next.selectedImageIds = (Array.isArray(after?.selectedImageIds) ? after.selectedImageIds : [])
    .map(value => String(value || '').trim())
    .filter(value => publicImageIds.has(value));
  const publicShotIds = new Set(next.storyboardShots.map(shot => shot.id));
  const activeShotId = String(after?.activeShotId || '').trim();
  next.activeShotId = publicShotIds.has(activeShotId)
    ? activeShotId
    : next.storyboardShots[0]?.id || '';
  next.counts = Object.fromEntries(PUBLIC_WORKSPACE_COLLECTIONS.map(key => [
    key,
    next[key].length,
  ]));
  return next;
}

function buildPublicReplayTimeline(replay) {
  const hasPublicModelResponse = replay.events.some(event => (
    event.type === 'model_response'
    && event.visibility === 'public'
    && event.payload?.contentPreview
  ));
  return replay.events
    .filter(event => {
      if (event.type === 'tool_call') {
        // Tool arguments stay private; the public projection below only uses
        // the display summary and a server-owned title.
        return Number.isInteger(Number(event.step))
          && Number(event.step) > 0
          && typeof event.payload?.tool === 'string';
      }
      return (
        (event.visibility === 'public' || event.visibility === 'user')
        && [
          'user_message',
          'step_started',
          'model_response',
          'tool_result',
          'run_completed',
          'run_failed',
          'run_cancelled',
        ].includes(event.type)
        && (event.type !== 'model_response' || event.payload?.contentPreview)
      );
    })
    .map(event => {
      const payload = event.payload || {};
      const tool = String(payload.tool || '').trim();
      const type = event.type === 'user_message' || event.type === 'model_response'
        ? 'message'
        : event.type === 'tool_call'
          ? 'tool'
          : event.type === 'tool_result'
            ? 'result'
            : event.type === 'step_started'
              ? 'step'
              : event.type === 'run_completed'
                ? 'completed'
                : 'failed';
      const text = event.type === 'user_message'
        ? payload.content
        : event.type === 'model_response'
          ? publicModelResponse(payload.contentPreview)
          : event.type === 'tool_call'
            ? sanitizePublicText(payload.summary)
            : event.type === 'step_started'
              ? sanitizePublicText(payload.summary)
              : event.type === 'tool_result'
                ? payload.resultSummary?.message
                : event.type === 'run_completed'
                  ? (hasPublicModelResponse ? '' : payload.message)
                  : payload.message || payload.error || '';
      const toolResultStatus = ['completed', 'failed'].includes(payload.status)
        ? payload.status
        : payload.resultSummary?.ok === true
          ? 'completed'
          : payload.resultSummary?.ok === false
            ? 'failed'
            : 'unknown';
      const status = event.type === 'tool_result'
        ? toolResultStatus
        : event.type === 'run_failed'
          ? 'failed'
          : event.type === 'run_cancelled'
            ? 'cancelled'
            : event.type === 'tool_call' || event.type === 'step_started'
              ? 'running'
              : 'completed';
      return {
        id: `${replay.run.id}:event:${event.seq}`,
        eventType: event.type,
        type,
        ...(tool ? { tool } : {}),
        step: event.step,
        offsetMs: event.offsetMs,
        title: cleanPublicReplayText(
          event.type === 'user_message'
            ? '用户目标'
            : event.type === 'model_response'
              ? '任务答复'
              : event.type === 'tool_call'
                ? PUBLIC_TOOL_TITLES[tool] || '开始执行一个操作'
                : event.type === 'step_started'
                  ? '开始处理'
                  : event.type === 'tool_result'
                    ? PUBLIC_TOOL_TITLES[tool] || '完成一个操作'
                    : event.type === 'run_completed'
                      ? '任务完成'
                      : event.type === 'run_cancelled'
                        ? '任务已取消'
                        : '任务未完成',
          160,
        ),
        text: cleanPublicReplayText(sanitizePublicText(text), 2400),
        status,
        durationMs: event.type === 'tool_result'
          && Number.isFinite(Number(payload.durationMs))
          ? Math.max(0, Number(payload.durationMs))
          : null,
      };
    });
}

function buildPublicReplayFrames(run, steps, timeline) {
  const stepsByNumber = new Map(steps.map(step => [Number(step.step), step]));
  const frameEvents = timeline
    .map((event, timelineIndex) => ({ event, timelineIndex }))
    .filter(({ event }) => [
      'user_message',
      'step_started',
      'tool_call',
      'tool_result',
      'model_response',
      'run_completed',
      'run_failed',
      'run_cancelled',
    ].includes(event.eventType));

  return frameEvents.map(({ event, timelineIndex }, frameIndex) => {
    const step = stepsByNumber.get(Number(event.step));
    const isToolCall = event.eventType === 'tool_call';
    const isToolResult = event.eventType === 'tool_result';
    const isToolEvent = isToolCall || isToolResult;
    const text = isToolResult
      ? step?.summary || event.text
      : event.text;
    const kind = event.eventType === 'user_message'
      ? 'goal'
      : event.eventType === 'step_started'
        ? 'thinking'
      : isToolEvent
        ? 'tool'
        : event.eventType === 'model_response'
          ? 'answer'
          : 'complete';

    return {
      frameIndex,
      timelineIndex,
      id: `${run.id}:frame:${frameIndex}`,
      kind,
      eventType: event.eventType,
      ...(event.tool ? { tool: event.tool } : {}),
      ...(Number.isInteger(Number(event.step)) ? { step: Number(event.step) } : {}),
      offsetMs: event.offsetMs,
      title: event.eventType === 'step_started'
        ? event.text || event.title
        : event.title,
      text: cleanPublicReplayText(sanitizePublicText(text), 2400),
      status: event.status,
      durationMs: event.durationMs,
    };
  });
}

function buildPublicReplayMessages(run, steps, timeline) {
  const stepsByNumber = new Map(steps.map(step => [Number(step.step), step]));
  const messages = [];
  let actionMessage = null;

  timeline.forEach((event, timelineIndex) => {
    if (event.eventType === 'user_message') {
      actionMessage = null;
      messages.push({
        id: event.id,
        role: 'user',
        content: event.text || run.prompt,
        timelineStartIndex: timelineIndex,
        timelineEndIndex: timelineIndex,
      });
      return;
    }

    if (event.eventType === 'tool_call' || event.eventType === 'step_started') {
      return;
    }

    if (event.eventType === 'tool_result') {
      if (!actionMessage) {
        actionMessage = {
          id: `${run.id}:actions:${event.id}`,
          role: 'assistant',
          content: '',
          step: event.step,
          actions: [],
          timelineStartIndex: timelineIndex,
          timelineEndIndex: timelineIndex,
        };
        messages.push(actionMessage);
      }
      actionMessage.timelineEndIndex = timelineIndex;
      const step = stepsByNumber.get(Number(event.step));
      actionMessage.actions.push({
        id: event.id,
        title: event.title,
        summary: step?.summary || '',
        result: event.text,
        status: event.status,
        offsetMs: event.offsetMs,
        durationMs: event.durationMs,
        timelineIndex,
        outputs: step?.outputs || [],
        outputsOmittedCount: step?.outputsOmittedCount || 0,
      });
      return;
    }

    actionMessage = null;
    if (event.eventType === 'model_response') {
      messages.push({
        id: event.id,
        role: 'assistant',
        content: event.text,
        step: event.step,
        timelineStartIndex: timelineIndex,
        timelineEndIndex: timelineIndex,
      });
      return;
    }

    messages.push({
      id: event.id,
      role: 'status',
      content: event.text || event.title,
      status: event.status,
      timelineStartIndex: timelineIndex,
      timelineEndIndex: timelineIndex,
    });
  });

  if (run.prompt && !messages.some(message => message.role === 'user')) {
    messages.unshift({
      id: `${run.id}:prompt`,
      role: 'user',
      content: run.prompt,
      timelineStartIndex: 0,
      timelineEndIndex: 0,
    });
  }

  return messages;
}

export function buildPublicAgentReplay(replay) {
  const initialWorkspaceSource = replay.workspace
    || replay.steps.find(step => step.workspaceBefore)?.workspaceBefore;
  const initialPublicWorkspace = projectPublicWorkspaceSnapshot(initialWorkspaceSource);
  let publicWorkspace = clonePublicWorkspaceSnapshot(initialPublicWorkspace);
  const steps = replay.steps.map(step => {
    const snapshotOutputs = publicStepOutputs(step.workspaceBefore, step.workspaceAfter);
    const outputs = snapshotOutputs.items.length > 0
      ? snapshotOutputs
      : {
          items: publicRecordedToolOutputs(step),
          omittedCount: 0,
        };
    const workspaceBefore = clonePublicWorkspaceSnapshot(publicWorkspace);
    publicWorkspace = applyPublicWorkspaceChanges(
      publicWorkspace,
      step.workspaceBefore,
      step.workspaceAfter,
    );
    return {
      id: step.id,
      step: step.step,
      tool: step.tool,
      title: cleanPublicReplayText(sanitizePublicText(step.summary), 160),
      status: step.status,
      summary: cleanPublicReplayText(sanitizePublicText(step.summary), 2400),
      result: publicStepResult(step.result),
      workspaceBefore,
      workspaceAfter: clonePublicWorkspaceSnapshot(publicWorkspace),
      outputs: outputs.items,
      outputsOmittedCount: outputs.omittedCount,
      durationMs: step.durationMs,
      startedAt: step.startedAt,
      finishedAt: step.finishedAt,
    };
  });
  const startedAt = replay.run.startedAt ? new Date(replay.run.startedAt).getTime() : NaN;
  const finishedAt = replay.run.finishedAt ? new Date(replay.run.finishedAt).getTime() : NaN;
  const publicRun = {
    id: replay.run.id,
    title: cleanPublicReplayText(sanitizePublicText(replay.run.title), 160),
    prompt: cleanPublicReplayText(sanitizePublicText(replay.run.prompt), 2400),
    status: replay.run.status,
    startedAt: replay.run.startedAt,
    finishedAt: replay.run.finishedAt,
  };
  const frames = buildPublicReplayFrames(publicRun, steps, replay.timeline);

  return {
    run: publicRun,
    steps,
    timeline: replay.timeline,
    frames,
    messages: buildPublicReplayMessages(publicRun, steps, replay.timeline),
    workspace: initialPublicWorkspace,
    stats: {
      stepCount: replay.steps.length,
      eventCount: replay.timeline.length,
      frameCount: frames.length,
      durationMs: Number.isFinite(startedAt) && Number.isFinite(finishedAt)
        ? Math.max(0, finishedAt - startedAt)
        : null,
    },
  };
}

function getShowcaseReplay(runId, userId) {
  const replay = listAgentRunReplay(runId, userId);
  if (!replay || replay.run.status !== 'completed') return null;
  const publicReplay = buildPublicAgentReplay(replay);
  const videos = publicReplay.steps.flatMap(step => step.outputs)
    .filter(output => output.type === 'video' && output.url);
  if (videos.length === 0) return null;
  return { ...publicReplay, videos };
}

export function setAgentRunShowcase(runId, userId, published) {
  ensureAgentRunTables();
  const run = getAgentRunForUser(runId, userId);
  if (!run) return null;

  if (published) {
    if (!getShowcaseReplay(run.id, run.userId)) {
      throw new Error('只有已完成且包含真实视频文件的任务才能发布到首页');
    }
    db.prepare(`
      INSERT INTO agent_run_showcases (run_id, user_id, created_at)
      VALUES (?, ?, ?)
      ON CONFLICT(run_id) DO UPDATE SET
        user_id = excluded.user_id,
        created_at = excluded.created_at
    `).run(run.id, run.userId, nowIso());
  } else {
    db.prepare(`
      DELETE FROM agent_run_showcases
      WHERE run_id = ? AND user_id = ?
    `).run(run.id, run.userId);
  }

  return { runId: run.id, published: Boolean(published) };
}

export function getAgentRunShowcaseStatus(runId, userId) {
  ensureAgentRunTables();
  const run = getAgentRunForUser(runId, userId);
  if (!run) return null;
  const row = db.prepare(`
    SELECT 1 AS published
    FROM agent_run_showcases
    WHERE run_id = ? AND user_id = ?
  `).get(run.id, run.userId);
  return { runId: run.id, published: Boolean(row) };
}

export function listAgentRunShowcaseVideos({ limit = 12 } = {}) {
  ensureAgentRunTables();
  const normalizedLimit = Math.min(48, Math.max(1, Number(limit) || 12));
  const rows = db.prepare(`
    SELECT run_id, user_id, created_at
    FROM agent_run_showcases
    ORDER BY created_at DESC
    LIMIT ?
  `).all(normalizedLimit);

  return rows.flatMap(row => {
    const showcase = getShowcaseReplay(row.run_id, row.user_id);
    if (!showcase) return [];
    return [{
      runId: showcase.run.id,
      title: cleanPublicReplayText(showcase.videos[0].title || showcase.run.title || 'AI 视频作品', 160),
      prompt: cleanPublicReplayText(showcase.run.prompt, 240),
      video: showcase.videos[0],
      videoCount: showcase.videos.length,
      stepCount: showcase.stats.stepCount,
      publishedAt: row.created_at,
    }];
  });
}

export function getAgentRunShowcaseReplay(runId) {
  ensureAgentRunTables();
  const normalizedRunId = normalizeString(runId, 160);
  const row = db.prepare(`
    SELECT user_id
    FROM agent_run_showcases
    WHERE run_id = ?
  `).get(normalizedRunId);
  if (!row) return null;
  return getShowcaseReplay(normalizedRunId, row.user_id);
}

function buildAgentReplaySteps(run, events, artifacts, initialWorkspaceSnapshot = null) {
  const stepsByNumber = new Map();

  for (const event of events) {
    if (!Number.isInteger(event.step)) continue;
    if (!stepsByNumber.has(event.step)) stepsByNumber.set(event.step, []);
    stepsByNumber.get(event.step).push(event);
  }

  for (const artifact of artifacts) {
    if (!Number.isInteger(artifact.step)) continue;
    if (!stepsByNumber.has(artifact.step)) stepsByNumber.set(artifact.step, []);
  }

  return [...stepsByNumber.entries()]
    .filter(([stepNumber, stepEvents]) => {
      if (stepNumber !== 0) return true;
      const stepArtifacts = artifacts.filter(artifact => artifact.step === stepNumber);
      const isInitialWorkspaceOnly = stepEvents.length === 0
        && stepArtifacts.length > 0
        && stepArtifacts.every(artifact => (
          artifact.type === 'workspace_snapshot'
          && artifact.payload?.phase === 'before_run'
        ));
      return !isInitialWorkspaceOnly;
    })
    .sort(([left], [right]) => left - right)
    .map(([stepNumber, stepEvents]) => {
      const stepArtifacts = artifacts.filter(artifact => artifact.step === stepNumber);
      const toolCallEvent = firstPayloadEvent(stepEvents, 'tool_call');
      const toolResultEvent = firstPayloadEvent(stepEvents, 'tool_result');
      const modelResponseEvent = firstPayloadEvent(stepEvents, 'model_response');
      const toolCallArtifact = firstPayloadArtifact(stepArtifacts, 'tool_call');
      const toolResultArtifact = firstPayloadArtifact(stepArtifacts, 'tool_result');
      const modelResponseArtifact = firstPayloadArtifact(stepArtifacts, 'model_response');
      const orderedTimestamps = [
        ...stepEvents.map(event => event.createdAt),
        ...stepArtifacts.map(artifact => artifact.createdAt),
      ]
        .map(value => new Date(value).getTime())
        .filter(Number.isFinite);
      const startedAt = orderedTimestamps.length
        ? new Date(Math.min(...orderedTimestamps)).toISOString()
        : null;
      const finishedAt = orderedTimestamps.length
        ? new Date(Math.max(...orderedTimestamps)).toISOString()
        : null;
      const toolCallPayload = {
        ...(toolCallArtifact?.payload || {}),
        ...(toolCallEvent?.payload || {}),
      };
      const toolResultPayload = {
        ...(toolResultArtifact?.payload || {}),
        ...(toolResultEvent?.payload || {}),
      };
      const modelResponsePayload = {
        ...(modelResponseArtifact?.payload || {}),
        ...(modelResponseEvent?.payload || {}),
      };
      const workspaceSnapshotArtifacts = stepArtifacts
        .filter(artifact => artifact.type === 'workspace_snapshot')
        .map(artifact => artifact.payload)
        .filter(payload => payload && typeof payload === 'object');
      const beforeWorkspaceSnapshot = workspaceSnapshotArtifacts.find(
        snapshot => snapshot.phase === 'before_tool_execute',
      ) || initialWorkspaceSnapshot;
      const afterWorkspaceSnapshot = workspaceSnapshotArtifacts.find(
        snapshot => snapshot.phase === 'after_tool_result',
      ) || beforeWorkspaceSnapshot;
      const status = toolResultEvent?.payload?.status
        || toolResultPayload.status
        || (run.status === 'failed' ? 'failed' : run.status === 'running' ? 'running' : 'completed');
      const durationMs = Number.isFinite(Number(toolResultEvent?.payload?.durationMs))
        ? Number(toolResultEvent.payload.durationMs)
        : Number.isFinite(Number(toolResultPayload.durationMs))
          ? Number(toolResultPayload.durationMs)
          : null;

      return {
        id: `${run.id}:step:${stepNumber}`,
        runId: run.id,
        step: stepNumber,
        status,
        tool: toolCallPayload.tool || null,
        callId: toolCallPayload.callId || null,
        summary: toolCallPayload.summary
          || toolResultEvent?.payload?.resultSummary?.message
          || toolResultPayload.result?.message
          || modelResponseEvent?.payload?.contentPreview
          || `Step ${stepNumber}`,
        arguments: toolCallPayload.arguments || toolCallPayload.input || null,
        result: toolResultPayload.result || toolResultPayload.resultSummary || null,
        modelResponse: modelResponsePayload.content
          || modelResponseEvent?.payload?.contentPreview
          || null,
        workspaceBefore: beforeWorkspaceSnapshot?.state || null,
        workspaceAfter: afterWorkspaceSnapshot?.state || null,
        durationMs,
        startedAt,
        finishedAt,
        events: stepEvents,
        artifacts: stepArtifacts,
      };
    });
}

export function listAgentRunReplay(runId, userId) {
  const replay = listAgentRunEvents(runId, userId);
  if (!replay) return null;
  const artifacts = listAgentRunArtifacts(runId, userId, { limit: 2000 }) || [];
  const initialWorkspaceArtifact = artifacts.find(artifact => (
    artifact.type === 'workspace_snapshot'
    && Number(artifact.step) === 0
    && artifact.payload?.phase === 'before_run'
  ));
  const initialWorkspaceSnapshot = initialWorkspaceArtifact?.payload || null;
  const steps = buildAgentReplaySteps(
    replay.run,
    replay.events,
    artifacts,
    initialWorkspaceSnapshot,
  );
  const timeline = buildPublicReplayTimeline(replay);
  const frames = buildPublicReplayFrames(replay.run, steps, timeline);
  const toolCallCount = steps.filter(step => Boolean(step.tool)).length;
  const startedAt = replay.run.startedAt ? new Date(replay.run.startedAt).getTime() : NaN;
  const finishedAt = replay.run.finishedAt ? new Date(replay.run.finishedAt).getTime() : NaN;

  return {
    ...replay,
    artifacts,
    workspace: initialWorkspaceSnapshot?.state || null,
    steps,
    timeline,
    frames,
    stats: {
      eventCount: timeline.length,
      frameCount: frames.length,
      stepCount: steps.length,
      toolCallCount,
      artifactCount: artifacts.length,
      durationMs: Number.isFinite(startedAt) && Number.isFinite(finishedAt)
        ? Math.max(0, finishedAt - startedAt)
        : null,
    },
  };
}

export function createAgentRunShare(runId, userId, { expiresInDays = 30 } = {}) {
  ensureAgentRunTables();
  const run = getAgentRunForUser(runId, userId);
  if (!run) return null;

  const token = randomBytes(32).toString('base64url');
  const tokenHash = hashShareToken(token);
  const safeDays = Math.min(365, Math.max(1, Number(expiresInDays) || 30));
  const expiresAt = new Date(Date.now() + safeDays * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(`
    INSERT INTO agent_run_shares (
      token_hash, run_id, user_id, created_at, expires_at, view_count
    ) VALUES (?, ?, ?, ?, ?, 0)
  `).run(tokenHash, run.id, run.userId, nowIso(), expiresAt);

  return {
    token,
    runId: run.id,
    createdAt: nowIso(),
    expiresAt,
  };
}

export function getAgentRunShareReplay(token) {
  ensureAgentRunTables();
  const normalizedToken = normalizeString(token, 240);
  if (!normalizedToken) return null;
  const share = db.prepare(`
    SELECT token_hash, run_id, user_id, created_at, expires_at, revoked_at, view_count
    FROM agent_run_shares
    WHERE token_hash = ?
  `).get(hashShareToken(normalizedToken));
  if (!share || share.revoked_at) return null;
  if (share.expires_at && new Date(share.expires_at).getTime() <= Date.now()) return null;

  const replay = listAgentRunReplay(share.run_id, share.user_id);
  if (!replay) return null;
  const publicReplay = buildPublicAgentReplay(replay);
  db.prepare(`
    UPDATE agent_run_shares
    SET view_count = view_count + 1
    WHERE token_hash = ?
  `).run(hashShareToken(normalizedToken));

  return {
    ...publicReplay,
    share: {
      createdAt: share.created_at,
      expiresAt: share.expires_at,
      viewCount: Number(share.view_count || 0) + 1,
    },
  };
}
