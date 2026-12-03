import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronRight, Download, Image as ImageIcon, Maximize2, Plus, RefreshCw, Table, Trash2, X } from 'lucide-react';
import { useCardStore } from '../../../store/useCardStore';
import CardShell from './CardShell';
import '../../../storyboard-table.css';

export interface StoryboardRow {
  id: string;
  shotNo?: number;
  shotId?: string;
  chapterIndex?: number;
  description: string;
  scene: string;
  sceneId?: string;
  chapterId?: string;
  camera: string;
  characters: string;
  characterIds?: string[];
  characterStageIds?: string[];
  dialogue: string;
  dialogueLines?: Array<{
    speaker?: string;
    mode?: 'dialogue' | 'os' | 'vo' | 'narrator';
    text?: string;
    emotion?: string;
  }>;
  duration: string;
  notes: string;
  props?: string;
  prompt?: string;
  narration?: string;
  voiceLines?: Array<{
    start_sec?: number;
    end_sec?: number;
    speaker?: string;
    mode?: 'dialogue' | 'os' | 'vo' | 'narrator';
    text?: string;
    delivery?: string;
  }>;
  shotType?: string;
  focalLength?: string;
  cameraMovement?: string;
  composition?: string;
  action?: string;
  lighting?: string;
  animationChain?: string;
  physicsDetail?: string;
  styleConsistency?: string;
  energyLevel?: string;
  sound?: string;
  transition?: string;
  promptComposition?: 'llm' | 'manual' | 'legacy';
  storyboardPrompt?: string;
  videoPrompt?: string;
  videoEffect?: Record<string, unknown>;
  imageUrl?: string;
  storyboardUrl?: string;
  storyboardFrames?: string[];
  storyboardModel?: string;
  storyboardReferenceHash?: string;
  storyboardReferenceImages?: Array<{
    kind?: string;
    name?: string;
    assetId?: string;
    url: string;
    characterId?: string;
    characterStageId?: string;
    version?: string;
  }>;
  referenceImageIds?: string[];
  referenceImages?: string[];
}

export interface StoryboardTableCardData {
  title: string;
  subtitle?: string;
  rows: StoryboardRow[];
  status: 'generating' | 'ready' | 'confirmed' | 'rejected';
  globalConfig?: {
    visualStyle?: string;
    globalLighting?: string;
    transitions?: string;
    pacingNotes?: string;
  };
}

interface StoryboardTableCardProps {
  cardId?: string;
  data: StoryboardTableCardData;
  onConfirm?: (rows: StoryboardRow[]) => void;
  onRegenerate?: () => void;
  onRowUpdate?: (rowId: string, updates: Partial<StoryboardRow>) => void;
  onRowDelete?: (rowId: string) => void;
  onRowAdd?: (afterId?: string) => void;
  onGenerateImages?: (rowIds: string[]) => void;
}

const STATUS_CONFIG: Record<StoryboardTableCardData['status'], { label: string; bg: string; color: string }> = {
  generating: { label: '生成中', bg: 'var(--color-border-subtle)', color: 'var(--color-text-secondary)' },
  ready: { label: '待确认', bg: 'var(--color-border-subtle)', color: 'var(--color-text-secondary)' },
  confirmed: { label: '已确认', bg: 'var(--color-success-muted)', color: 'var(--color-success)' },
  rejected: { label: '已驳回', bg: 'var(--color-danger-muted)', color: 'var(--color-danger)' },
};

function genRowId(): string {
  return `st_row_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function exportCSV(rows: StoryboardRow[], title: string) {
  const headers = ['镜号', '画面描述', '场景', '角色', '道具', '动作', '景别', '机位', '运镜', '构图', '光照', '声音', '声音台词（说话人/模式）', '时长', '完整提示词', '故事板提示词', '视频提示词', '备注'];
  const escape = (value: unknown) => {
    const text = String(value ?? '');
    return text.includes(',') || text.includes('"') || text.includes('\n')
      ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const csv = '\ufeff' + [
    headers.map(escape).join(','),
    ...rows.map((row) => [
      row.shotNo,
      row.description,
      row.scene,
      row.characters,
      row.props,
      row.action,
      row.shotType,
      row.camera,
      row.cameraMovement,
      row.composition,
      row.lighting,
      row.sound,
      voiceSummary(row),
      row.duration,
      row.prompt,
      row.storyboardPrompt,
      row.videoPrompt,
      row.notes,
    ].map(escape).join(',')),
  ].join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${title || 'storyboard'}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

function voiceSummary(row: StoryboardRow): string {
  if (Array.isArray(row.dialogueLines) && row.dialogueLines.length > 0) {
    return row.dialogueLines
      .map((line) => {
        const speaker = String(line.speaker || '说话人未明确').trim();
        const mode = line.mode === 'dialogue' || !line.mode ? '对白' : String(line.mode);
        const text = String(line.text || '').trim();
        return text ? `${speaker}（${mode}）：${text}` : '';
      })
      .filter(Boolean)
      .join(' / ');
  }
  if (Array.isArray(row.voiceLines) && row.voiceLines.length > 0) {
    const modeLabels: Record<string, string> = {
      dialogue: '对白',
      os: 'OS',
      vo: 'VO',
      narrator: '解说员',
    };
    return row.voiceLines
      .map((line) => {
        const speaker = String(line.speaker || '').trim();
        const mode = modeLabels[line.mode || ''] || String(line.mode || '').trim();
        const text = String(line.text || '').trim();
        return `${speaker}（${mode}）：${text}`;
      })
      .filter(Boolean)
      .join(' / ');
  }
  const legacyDialogue = typeof row.dialogue === 'string' ? row.dialogue : '';
  const legacyNarration = typeof row.narration === 'string' ? row.narration : '';
  return [legacyDialogue, legacyNarration].filter(Boolean).join(' / ');
}

function cameraSummary(row: StoryboardRow): string {
  return row.camera || [row.shotType, row.focalLength, row.cameraMovement].filter(Boolean).join(' · ') || '未指定';
}

function imageForRow(row: StoryboardRow): string {
  return row.storyboardUrl || row.imageUrl || '';
}

function normalizeRow(row: StoryboardRow): StoryboardRow {
  const prompt = row.prompt || '';
  return {
    ...row,
    description: row.description || row.composition || prompt,
    prompt,
  };
}

export default function StoryboardTableCard({
  cardId,
  data,
  onConfirm,
  onRegenerate,
  onRowUpdate,
  onRowDelete,
  onRowAdd,
  onGenerateImages,
}: StoryboardTableCardProps) {
  const safeRows = useMemo(
    () => (Array.isArray(data.rows) ? data.rows : []).map(normalizeRow),
    [data.rows],
  );
  const safeStatus = data.status ?? 'ready';
  const globalConfig = data.globalConfig ?? (data as StoryboardTableCardData & { global_config?: StoryboardTableCardData['globalConfig'] }).global_config;
  const [rows, setRows] = useState<StoryboardRow[]>(safeRows);
  const [status, setStatus] = useState<StoryboardTableCardData['status']>(safeStatus);
  const [selectedRows, setSelectedRows] = useState<Set<string>>(new Set());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<StoryboardRow>>({});

  const rowsSignature = JSON.stringify(safeRows);
  useEffect(() => {
    setRows(safeRows);
    setStatus(safeStatus);
    setDetailId((current) => safeRows.some((row) => row.id === current) ? current : null);
    setSelectedRows((current) => new Set([...current].filter((id) => safeRows.some((row) => row.id === id))));
  }, [rowsSignature, safeStatus, safeRows]);

  const activeRow = rows.find((row) => row.id === detailId) ?? null;
  useEffect(() => {
    if (!activeRow) {
      setDraft({});
      return;
    }
    setDraft({
      prompt: activeRow.prompt || activeRow.description || '',
      scene: activeRow.scene,
      characters: activeRow.characters,
      props: activeRow.props,
      action: activeRow.action,
      shotType: activeRow.shotType,
      camera: activeRow.camera,
      focalLength: activeRow.focalLength,
      cameraMovement: activeRow.cameraMovement,
      composition: activeRow.composition,
      lighting: activeRow.lighting,
      dialogue: activeRow.dialogue,
      narration: activeRow.narration,
      sound: activeRow.sound,
      duration: activeRow.duration,
      notes: activeRow.notes,
    });
  }, [activeRow]);

  useEffect(() => {
    if (!isFullscreen) return undefined;
    const previousOverflow = document.body.style.overflow;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (detailId) setDetailId(null);
        else setIsFullscreen(false);
      }
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [detailId, isFullscreen]);

  const persistCardState = useCallback((nextRows: StoryboardRow[], nextStatus: StoryboardTableCardData['status']) => {
    if (!cardId) return;
    const existing = useCardStore.getState().getCard(cardId);
    useCardStore.getState().setCard(cardId, {
      id: cardId,
      messageId: existing?.messageId ?? '',
      type: 'storyboard_table',
      status: nextStatus,
      data: { ...data, rows: nextRows, status: nextStatus },
    });
  }, [cardId, data]);

  const isConfirmed = status === 'confirmed';
  const isGenerating = status === 'generating';
  const isEditable = !isGenerating;
  const allSelected = rows.length > 0 && selectedRows.size === rows.length;
  const selectedCount = selectedRows.size;

  const updateRow = useCallback((rowId: string, field: keyof StoryboardRow, value: string) => {
    const nextRows = rows.map((row) => row.id === rowId ? { ...row, [field]: value } : row);
    setRows(nextRows);
    setStatus('ready');
    persistCardState(nextRows, 'ready');
    onRowUpdate?.(rowId, { [field]: value } as Partial<StoryboardRow>);
  }, [onRowUpdate, persistCardState, rows]);

  const commitDraftField = useCallback((field: keyof StoryboardRow) => {
    if (!activeRow || !isEditable) return;
    const value = String(draft[field] ?? '');
    if (value !== String(activeRow[field] ?? '')) {
      updateRow(activeRow.id, field, value);
    }
  }, [activeRow, draft, isEditable, updateRow]);

  const addRowLocal = useCallback(() => {
    const newRow: StoryboardRow = {
      id: genRowId(),
      description: '',
      scene: '',
      camera: '',
      characters: '',
      dialogue: '',
      duration: '',
      notes: '',
      prompt: '',
    };
    const nextRows = [...rows, newRow];
    setRows(nextRows);
    setIsFullscreen(true);
    setDetailId(newRow.id);
    setStatus('ready');
    persistCardState(nextRows, 'ready');
    onRowAdd?.(rows[rows.length - 1]?.id);
  }, [onRowAdd, persistCardState, rows]);

  const deleteRowLocal = useCallback((rowId: string) => {
    const nextRows = rows.filter((row) => row.id !== rowId);
    setRows(nextRows);
    if (detailId === rowId) setDetailId(null);
    setSelectedRows((current) => {
      const next = new Set(current);
      next.delete(rowId);
      return next;
    });
    setStatus('ready');
    persistCardState(nextRows, 'ready');
    onRowDelete?.(rowId);
  }, [detailId, onRowDelete, persistCardState, rows]);

  const toggleSelectAll = useCallback(() => {
    setSelectedRows(allSelected ? new Set() : new Set(rows.map((row) => row.id)));
  }, [allSelected, rows]);

  const toggleRowSelection = useCallback((rowId: string) => {
    setSelectedRows((current) => {
      const next = new Set(current);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  }, []);

  const openFullscreen = useCallback(() => {
    setIsFullscreen(true);
    setDetailId(null);
  }, []);

  const actionButtons = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', flexWrap: 'wrap', width: '100%' }}>
      {isGenerating && <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>正在生成新的镜头方案...</span>}
      {isEditable && (
        <>
          <button type="button" onClick={addRowLocal} style={secondaryButtonStyle}>
            <Plus size={14} />新增分镜
          </button>
          {onRegenerate && (
            <button type="button" onClick={() => { persistCardState(rows, 'generating'); setStatus('generating'); onRegenerate(); }} style={secondaryButtonStyle}>
              <RefreshCw size={14} />重新生成
            </button>
          )}
          {onConfirm && (
            <button type="button" onClick={() => { persistCardState(rows, 'confirmed'); setStatus('confirmed'); onConfirm(rows); }} style={primaryButtonStyle}>
              <Check size={14} />确认分镜
            </button>
          )}
          {selectedCount > 0 && onGenerateImages && (
            <button type="button" onClick={() => onGenerateImages([...selectedRows])} style={accentButtonStyle}>
              <ImageIcon size={14} />生成选中画面 ({selectedCount})
            </button>
          )}
          {onGenerateImages && rows.length > 0 && (
            <button type="button" onClick={() => onGenerateImages(rows.map((row) => row.id))} style={secondaryButtonStyle}>
              <ImageIcon size={14} />生成全部画面
            </button>
          )}
        </>
      )}
      {isConfirmed && <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-success)' }}><Check size={12} style={{ verticalAlign: 'middle' }} /> 分镜已确认，可继续编辑</span>}
      <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 'var(--spacing-3)' }}>
        <button type="button" onClick={() => exportCSV(rows, data.title)} style={secondaryButtonStyle}>
          <Download size={14} />导出 CSV
        </button>
        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>共 {rows.length} 镜</span>
      </div>
    </div>
  );

  const globalConfigItems = useMemo(() => {
    const config = globalConfig;
    return config ? [
      ['统一风格', config.visualStyle],
      ['全局光影', config.globalLighting],
      ['转场规则', config.transitions],
      ['节奏', config.pacingNotes],
    ].filter(([, value]) => Boolean(value)) : [];
  }, [globalConfig]);

  const renderTable = (fullscreen = false) => (
    <div className={`storyboard-table-scroll${fullscreen ? ' storyboard-table-scroll--fullscreen' : ''}`}>
      <table className={`storyboard-table${fullscreen ? ' storyboard-table--fullscreen' : ''}`}>
        <thead>
          <tr>
            {!fullscreen && <th className="storyboard-table__expand" aria-hidden="true" />}
            <th className="storyboard-table__number">镜号</th>
            <th className="storyboard-table__summary">画面 / 提示词摘要</th>
            {fullscreen && <th className="storyboard-table__scene">场景</th>}
            {fullscreen && <th>道具</th>}
            {fullscreen && <th>动作</th>}
            <th className="storyboard-table__camera">镜头</th>
            {fullscreen && <th>构图</th>}
            {fullscreen && <th>光照</th>}
            {fullscreen && <th>声音</th>}
            <th className="storyboard-table__duration">时长</th>
            {fullscreen && <th className="storyboard-table__dialogue">声音台词（说话人 / 模式）</th>}
            <th className="storyboard-table__image">画面</th>
            <th className="storyboard-table__select">选择</th>
            <th className="storyboard-table__actions">操作</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={fullscreen ? 14 : 8} className="storyboard-table__empty">
                {isGenerating ? '正在生成分镜，请稍候...' : '暂无分镜'}
              </td>
            </tr>
          ) : rows.map((row, rowIndex) => {
            const imageUrl = imageForRow(row);
            const dialogueSummary = voiceSummary(row);
            const displayShotNo = row.shotNo ?? rowIndex + 1;
            return (
              <tr
                key={row.id}
                onClick={() => fullscreen ? setDetailId(row.id) : openFullscreen()}
                className={detailId === row.id ? 'is-active' : undefined}
                title={fullscreen ? `打开镜头 ${displayShotNo} 详情` : '进入全屏表格'}
              >
                {!fullscreen && (
                  <td className="storyboard-table__expand">
                    <ChevronRight size={14} />
                  </td>
                )}
                <td className="storyboard-table__number">{displayShotNo}</td>
                <td className="storyboard-table__summary">
                  <div className="storyboard-table__primary">{row.description || row.prompt || '未填写画面描述'}</div>
                  <div className="storyboard-table__secondary">
                    {row.promptComposition === 'llm'
                      ? '大模型已合成最终提示词'
                      : row.prompt
                        ? '已有提示词，待大模型合成'
                        : '提示词待补全'}
                  </div>
                </td>
                {fullscreen && <td className="storyboard-table__scene">{row.scene || '-'}</td>}
                {fullscreen && <td>{row.props || '-'}</td>}
                {fullscreen && <td>{row.action || '-'}</td>}
                <td className="storyboard-table__camera">{cameraSummary(row)}</td>
                {fullscreen && <td>{row.composition || '-'}</td>}
                {fullscreen && <td>{row.lighting || '-'}</td>}
                {fullscreen && <td>{row.sound || '-'}</td>}
                <td className="storyboard-table__duration">{row.duration || '-'}</td>
                {fullscreen && <td className="storyboard-table__dialogue">{dialogueSummary || '-'}</td>}
                <td className="storyboard-table__image">
                  {imageUrl ? <img src={imageUrl} alt={`镜头 ${displayShotNo}`} /> : <span>未生成</span>}
                </td>
                <td className="storyboard-table__select">
                  <input
                    type="checkbox"
                    checked={selectedRows.has(row.id)}
                    onChange={() => toggleRowSelection(row.id)}
                    onClick={(event) => event.stopPropagation()}
                    aria-label={`选择镜头 ${displayShotNo}`}
                  />
                </td>
                <td className="storyboard-table__actions">
                  {isEditable && (
                    <button
                      type="button"
                      onClick={(event) => { event.stopPropagation(); deleteRowLocal(row.id); }}
                      className="storyboard-icon-button"
                      title="删除此镜头"
                      aria-label={`删除镜头 ${displayShotNo}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  const detailPanel = activeRow && (
    <aside className="storyboard-detail-panel" aria-label="当前镜头详情">
      <div className="storyboard-detail-panel__header">
        <div>
          <h2>{activeRow.description || '未命名镜头'}</h2>
        </div>
        <button
          type="button"
          className="storyboard-icon-button storyboard-icon-button--close"
          onClick={() => setDetailId(null)}
          title="关闭详情"
          aria-label="关闭详情"
        >
          <X size={16} />
        </button>
      </div>

      <div className="storyboard-detail-panel__body">
        <label className="storyboard-detail-prompt">
          <span className="storyboard-detail-label-row">
            <strong>完整画面提示词</strong>
          </span>
          <textarea className="storyboard-inline-editor"
            value={String(draft.prompt ?? '')}
            onChange={(event) => setDraft((current) => ({ ...current, prompt: event.target.value }))}
            onBlur={() => commitDraftField('prompt')}
            disabled={!isEditable}
            rows={10}
            placeholder="这里应包含画面、镜头、运镜、动作、光影、构图、节拍和风格一致性"
          />
        </label>
        <label className="storyboard-detail-prompt">
          <span className="storyboard-detail-label-row">
            <strong>故事板 / 关键帧提示词</strong>
          </span>
          <textarea className="storyboard-inline-editor"
            value={String(draft.storyboardPrompt ?? '')}
            onChange={(event) => setDraft((current) => ({ ...current, storyboardPrompt: event.target.value }))}
            onBlur={() => commitDraftField('storyboardPrompt')}
            disabled={!isEditable}
            rows={8}
            placeholder="这里应包含关键帧构图、叙事节拍、动作起止状态和连续性约束"
          />
        </label>
        <label className="storyboard-detail-prompt">
          <span className="storyboard-detail-label-row">
            <strong>视频运镜提示词</strong>
          </span>
          <textarea className="storyboard-inline-editor"
            value={String(draft.videoPrompt ?? '')}
            onChange={(event) => setDraft((current) => ({ ...current, videoPrompt: event.target.value }))}
            onBlur={() => commitDraftField('videoPrompt')}
            disabled={!isEditable}
            rows={8}
            placeholder="这里应包含角色名、时间轴动作、镜头运动、音效和参考图连续性约束"
          />
        </label>

        <div className="storyboard-detail-fields">
          {([
            ['scene', '场景'],
            ['characters', '角色'],
            ['props', '道具'],
            ['action', '动作'],
            ['shotType', '景别'],
            ['camera', '机位'],
            ['focalLength', '焦段'],
            ['cameraMovement', '运镜'],
            ['composition', '构图'],
            ['lighting', '光照'],
            ['sound', '声音'],
            ['dialogue', '对白'],
            ['narration', '旁白'],
            ['duration', '时长'],
            ['notes', '备注'],
          ] as Array<[keyof StoryboardRow, string]>).map(([field, label]) => (
            <label key={field} className="storyboard-detail-field">
              <span>{label}</span>
              <input className="storyboard-inline-editor"
                value={String(draft[field] ?? '')}
                onChange={(event) => setDraft((current) => ({ ...current, [field]: event.target.value }))}
                onBlur={() => commitDraftField(field)}
                disabled={!isEditable}
              />
            </label>
          ))}
        </div>
      </div>

      <div className="storyboard-detail-panel__footer">
        <span>{isGenerating ? '生成中，编辑暂时停用' : '离开输入框后自动保存'}</span>
        <button type="button" onClick={() => setDetailId(null)} className="storyboard-detail-done">
          完成
        </button>
      </div>
    </aside>
  );

  return (
    <CardShell
      title={data.title}
      subtitle={data.subtitle}
      icon={<Table size={16} />}
      statusBadge={<span style={{ fontSize: 'var(--text-xs)', padding: '3px var(--spacing-2)', borderRadius: 'var(--r-sm)', background: STATUS_CONFIG[status].bg, color: STATUS_CONFIG[status].color }}>{STATUS_CONFIG[status].label}</span>}
      headerExtra={
        <div className="storyboard-card-header-actions">
          <span>{rows.length} 镜</span>
          <button type="button" onClick={openFullscreen} className="storyboard-fullscreen-button">
            <Maximize2 size={14} />
            全屏编辑
          </button>
        </div>
      }
      actions={actionButtons}
    >
      {globalConfigItems.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 'var(--spacing-2)', marginBottom: 'var(--spacing-3)' }}>
          {globalConfigItems.map(([label, value]) => (
            <div key={label} style={{ minWidth: 0, padding: 'var(--spacing-2) var(--spacing-3)', borderRadius: 'var(--r-md)', background: 'var(--color-bg-tertiary)', border: '1px solid var(--color-border-subtle)' }}>
              <div style={{ marginBottom: 'var(--spacing-1)', fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>{label}</div>
              <div style={{ display: '-webkit-box', overflow: 'hidden', color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)', lineHeight: 1.45, WebkitBoxOrient: 'vertical', WebkitLineClamp: 2 }}>{value}</div>
            </div>
          ))}
        </div>
      )}

      {renderTable()}

      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', marginTop: 'var(--spacing-3)', color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)' }}>
        <input type="checkbox" checked={allSelected} onChange={toggleSelectAll} style={{ cursor: 'pointer', accentColor: 'var(--color-accent)' }} />
        <span>{selectedCount > 0 ? `已选 ${selectedCount} 镜` : '可选择多个镜头批量生成画面'}</span>
      </div>

      {isFullscreen && createPortal(
        <div className={`storyboard-workbench-overlay${activeRow ? ' is-detail-open' : ''}`} role="dialog" aria-modal="true" aria-label={`${data.title}全屏编辑`}>
          <button type="button" className="storyboard-workbench-backdrop" onClick={() => { setDetailId(null); setIsFullscreen(false); }} aria-label="关闭全屏编辑" />
          <div className="storyboard-workbench-layout">
            <section className="storyboard-workbench-shell">
              <header className="storyboard-workbench-header">
                <div className="storyboard-workbench-heading">
                  <div className="storyboard-workbench-mark"><Table size={16} /> </div>
                  <div>
                    <h2>{data.title}</h2>
                    <p>{rows.length} 个镜头</p>
                  </div>
                </div>
                <div className="storyboard-workbench-header-actions">
                  <button type="button" onClick={addRowLocal} disabled={!isEditable} className="storyboard-workbench-add">
                    <Plus size={14} />新增分镜
                  </button>
                  <span className="storyboard-workbench-status">{STATUS_CONFIG[status].label}</span>
                  <button type="button" onClick={() => { setDetailId(null); setIsFullscreen(false); }} className="storyboard-icon-button storyboard-icon-button--close" title="退出全屏" aria-label="退出全屏">
                    <X size={20} />
                  </button>
                </div>
              </header>
              <div className="storyboard-workbench-table">
                {renderTable(true)}
              </div>
              <footer className="storyboard-workbench-footer">
                <label>
                  <input type="checkbox" checked={allSelected} onChange={toggleSelectAll} />
                  <span>{selectedCount > 0 ? `已选 ${selectedCount} 镜` : '选择镜头后可批量生成画面'}</span>
                </label>
                <span>按 `Esc` 退出全屏</span>
              </footer>
            </section>
            {detailPanel}
          </div>
        </div>,
        document.body,
      )}
    </CardShell>
  );
}

const secondaryButtonStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 'var(--spacing-1)',
  padding: 'var(--spacing-2) var(--spacing-3)',
  border: '1px solid var(--color-border-default)',
  borderRadius: 'var(--r-sm)',
  background: 'transparent',
  color: 'var(--color-text-secondary)',
  fontSize: 'var(--text-xs)',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

const primaryButtonStyle: React.CSSProperties = {
  ...secondaryButtonStyle,
  border: 'none',
  background: 'var(--color-accent)',
  color: 'var(--color-accent-contrast)',
  fontWeight: 600,
};

const accentButtonStyle: React.CSSProperties = {
  ...secondaryButtonStyle,
  borderColor: 'var(--color-accent)',
  background: 'var(--color-accent-muted)',
  color: 'var(--color-accent)',
};
