import React from 'react';
import { Plus, RefreshCw, Check, Download, ChevronDown, ChevronRight, Image, Play, Loader2 } from 'lucide-react';
import StoryboardSlideshow from '../../gallery/StoryboardSlideshow';
import PreviewHeaderPortal from './PreviewHeaderPortal';

// ── Types ──────────────────────────────────────────────────────────
export interface StoryboardRow {
  id: string;
  shotNo: number;
  description: string;               // 画面描述
  prompt: string;                     // 镜头提示词（AI 生成，含 [ref:xxx]）
  narration: string;                  // 旁白（AI 生成）
  duration: number;                   // 秒数（AI 生成）
  resolution: string;                 // 分辨率，如 "480p", "720p"（自动填充）
  dialogue: string;                   // 台词
  camera: string;                     // 景别/角度
  characters: string;                 // 角色
  voiceType: string;                  // 配音音色（自动填充）
  audioUrl?: string;                  // 配音音频 URL
  modelName: string;                  // 模型名（自动填充）
  imageUrl?: string;                  // 生成结果图
  referenceImageUrl?: string;         // 参考图缩略图
  notes: string;                      // 备注
}

export interface StoryboardPanelProps {
  rows: StoryboardRow[];
  title?: string;
  previewHeaderTarget?: Element | null;
  disabled?: boolean;
  onAdd?: () => void;
  onRegenerate?: () => void;
  onConfirm?: () => void;
  onExportCSV?: () => void;
  onGenerateImages?: (rowIds: string[]) => void;
}

// ── Component ──────────────────────────────────────────────────────
const StoryboardPanel: React.FC<StoryboardPanelProps> = ({
  rows,
  title,
  previewHeaderTarget,
  disabled = false,
  onAdd,
  onRegenerate,
  onConfirm,
  onExportCSV,
  onGenerateImages,
}) => {
  const [expandedId, setExpandedId] = React.useState<string | null>(null);
  const [showSlideshow, setShowSlideshow] = React.useState(false);
  const hasContent = rows.length > 0;

  const exportCSV = () => {
    const headers = ['镜号', '画面描述', '镜头提示词', '旁白', '秒数', '分辨率', '台词', '景别', '角色', '配音', '模型', '备注'];
    const keys: (keyof StoryboardRow)[] = [
      'shotNo', 'description', 'prompt', 'narration', 'duration', 'resolution',
      'dialogue', 'camera', 'characters', 'voiceType', 'modelName', 'notes',
    ];
    const escape = (v: string | number | undefined) => {
      const s = String(v ?? '');
      return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csvRows = [headers.map(escape).join(','), ...rows.map((r) => keys.map((k) => escape(r[k])).join(','))];
    const csv = '﻿' + csvRows.join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title || 'storyboard'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="storyboard-preview-panel">
      <PreviewHeaderPortal target={previewHeaderTarget}>
        <div className="preview-panel-inline-header">
          <span className="preview-panel-inline-title">
            {title || '分镜表格'}
          </span>
          <div className="preview-panel-header-actions">
            {onAdd && (
              <button type="button" className="preview-panel-header-icon" onClick={onAdd} disabled={disabled} aria-label="新增分镜" title="新增分镜">
                {disabled ? <Loader2 size={14} style={spinStyle(disabled)} /> : <Plus size={14} />}
              </button>
            )}
            {onRegenerate && (
              <button type="button" className="preview-panel-header-icon" onClick={onRegenerate} disabled={disabled} aria-label="重新生成分镜" title="重新生成">
                {disabled ? <Loader2 size={14} style={spinStyle(disabled)} /> : <RefreshCw size={14} />}
              </button>
            )}
            {onGenerateImages && hasContent && (
              <button type="button" className="preview-panel-header-icon" onClick={() => onGenerateImages(rows.map((row) => row.id))} disabled={disabled} aria-label="生成分镜图" title="生成图片">
                {disabled ? <Loader2 size={14} style={spinStyle(disabled)} /> : <Image size={14} />}
              </button>
            )}
            {onConfirm && hasContent && (
              <button type="button" className="preview-panel-header-icon" onClick={onConfirm} disabled={disabled} aria-label="确认分镜" title="确认">
                <Check size={14} />
              </button>
            )}
            {hasContent && (
              <>
                <button type="button" className="preview-panel-header-icon" onClick={() => { exportCSV(); onExportCSV?.(); }} disabled={disabled} aria-label="导出 CSV" title="导出 CSV">
                  <Download size={14} />
                </button>
                <button type="button" className="preview-panel-header-icon" onClick={() => setShowSlideshow(true)} disabled={disabled} aria-label="预览分镜" title="预览">
                  <Play size={14} />
                </button>
              </>
            )}
          </div>
        </div>
      </PreviewHeaderPortal>

      {/* Empty state */}
      {!hasContent && (
        <div className="storyboard-preview-panel__empty">
          <p>暂无分镜数据</p>
          <div className="storyboard-preview-panel__empty-actions">
            {onAdd && (
              <button className="storyboard-preview-panel__action storyboard-preview-panel__action--primary" onClick={onAdd} disabled={disabled}>
                {disabled ? <Loader2 size={14} style={spinStyle(disabled)} /> : <Plus size={14} />} 创建分镜
              </button>
            )}
            {onRegenerate && (
              <button className="storyboard-preview-panel__action" onClick={onRegenerate} disabled={disabled}>
                {disabled ? <Loader2 size={14} style={spinStyle(disabled)} /> : <RefreshCw size={14} />} AI 生成
              </button>
            )}
          </div>
        </div>
      )}

      {/* Table */}
      {hasContent && (
        <div className="storyboard-preview-panel__table-wrap">
          <table className="storyboard-preview-panel__table">
            <thead>
              <tr>
                <th className="storyboard-preview-panel__table-index">#</th>
                <th className="storyboard-preview-panel__table-reference">参考图</th>
                <th>镜头提示词</th>
                <th className="storyboard-preview-panel__table-duration">秒</th>
                <th className="storyboard-preview-panel__table-dialogue">台词 / 旁白</th>
                <th className="storyboard-preview-panel__table-image">画面</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const isExpanded = expandedId === row.id;
                return (
                  <React.Fragment key={row.id}>
                    <tr
                      className="storyboard-preview-panel__table-row"
                      onClick={() => setExpandedId(isExpanded ? null : row.id)}
                    >
                      <td className="storyboard-preview-panel__table-index">{row.shotNo}</td>
                      <td className="storyboard-preview-panel__table-reference">
                        {row.referenceImageUrl ? (
                          <img src={row.referenceImageUrl} alt="" />
                        ) : row.imageUrl ? (
                          <img src={row.imageUrl} alt="" />
                        ) : (
                          <Image size={14} aria-label="暂无参考图" />
                        )}
                      </td>
                      <td className="storyboard-preview-panel__table-prompt">
                        <div>
                          {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                          <span>{row.prompt || row.description}</span>
                        </div>
                      </td>
                      <td className="storyboard-preview-panel__table-duration">{row.duration}s</td>
                      <td className="storyboard-preview-panel__table-dialogue">
                        <div>
                          <span>{row.dialogue || row.narration || '-'}</span>
                        </div>
                      </td>
                      <td className="storyboard-preview-panel__table-image">
                        {row.imageUrl ? (
                          <img src={row.imageUrl} alt="" />
                        ) : (
                          <Image size={14} aria-label="暂无画面" />
                        )}
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr>
                        <td colSpan={6} className="storyboard-preview-panel__details-cell">
                          <div className="storyboard-preview-panel__details">
                            <div className="storyboard-preview-panel__details-grid">
                              <p><strong>画面描述</strong>{row.description || '—'}</p>
                              <p><strong>景别 / 运镜</strong>{row.camera || '—'}<span aria-hidden="true"> · </span>{row.characters || '—'}</p>
                              <p><strong>台词</strong>{row.dialogue || '—'}</p>
                              <p><strong>时长</strong>{row.duration}s</p>
                            </div>
                            <p className="storyboard-preview-panel__details-prompt"><strong>镜头提示词</strong>{row.prompt || '—'}</p>
                            <p><strong>旁白</strong>{row.narration || '—'}</p>
                            {row.imageUrl && (
                              <div className="storyboard-preview-panel__details-image">
                                <img src={row.imageUrl} alt={row.description || `镜头 ${row.shotNo}`} />
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {showSlideshow && (
        <StoryboardSlideshow
          rows={rows}
          title={title}
          onClose={() => setShowSlideshow(false)}
        />
      )}
    </div>
  );
};

// ── Helpers ──────────────────────────────────────────────────────────
function spinStyle(disabled?: boolean): React.CSSProperties {
  if (!disabled) return {};
  return { animation: 'spin 1s linear infinite' };
}

export default StoryboardPanel;
