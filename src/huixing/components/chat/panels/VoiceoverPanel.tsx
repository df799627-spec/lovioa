import React, { useState, useRef } from 'react';
import { Mic, Play, RefreshCw, Check, Square, Loader2 } from 'lucide-react';
import PreviewHeaderPortal from './PreviewHeaderPortal';

export interface VoiceoverItem {
  id: string;
  character: string;
  dialogue: string;
  voiceType: string;
  emotion: string;
  duration: string;
  audioUrl?: string;
}

export interface VoiceoverPanelProps {
  items: VoiceoverItem[];
  title?: string;
  previewHeaderTarget?: Element | null;
  disabled?: boolean;
  onPlay?: (itemId: string) => void;
  onRegenerate?: () => void;
  onConfirmAll?: () => void;
  onStartVoiceover?: () => void;
  onVoiceTypeChange?: (itemId: string, voiceType: string) => void;
}

const VoiceoverPanel: React.FC<VoiceoverPanelProps> = ({
  items,
  title,
  previewHeaderTarget,
  disabled = false,
  onPlay,
  onRegenerate,
  onConfirmAll,
  onStartVoiceover,
  onVoiceTypeChange: _onVoiceTypeChange,
}) => {
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const safeItems = Array.isArray(items) ? items : [];
  const hasContent = safeItems.length > 0;
  const allConfirmed = hasContent && safeItems.every((i) => i.audioUrl);

  const handlePlay = (item: VoiceoverItem) => {
    if (playingId === item.id) {
      audioRef.current?.pause();
      setPlayingId(null);
      return;
    }
    if (audioRef.current) audioRef.current.pause();
    if (item.audioUrl) {
      const audio = new Audio(item.audioUrl);
      audio.onended = () => setPlayingId(null);
      audio.play();
      audioRef.current = audio;
      setPlayingId(item.id);
    }
    onPlay?.(item.id);
  };

  return (
    <div className="voiceover-preview-panel">
      <PreviewHeaderPortal target={previewHeaderTarget}>
        <div className="preview-panel-inline-header">
          <span className="preview-panel-inline-title">
            {title || '配音'}
          </span>
          <div className="preview-panel-header-actions">
            {onRegenerate && hasContent && (
              <button type="button" className="preview-panel-header-icon" onClick={onRegenerate} disabled={disabled} aria-label="重新生成配音" title="重新生成">
                {disabled ? <Loader2 size={14} style={spinStyle(disabled)} /> : <RefreshCw size={14} />}
              </button>
            )}
            {onConfirmAll && hasContent && !allConfirmed && (
              <button type="button" className="preview-panel-header-icon" onClick={onConfirmAll} disabled={disabled} aria-label="确认全部配音" title="全部确认">
                {disabled ? <Loader2 size={14} style={spinStyle(disabled)} /> : <Check size={14} />}
              </button>
            )}
            {onStartVoiceover && !hasContent && (
              <button type="button" className="preview-panel-header-icon" onClick={onStartVoiceover} disabled={disabled} aria-label="开始配音" title="开始配音">
                {disabled ? <Loader2 size={14} style={spinStyle(disabled)} /> : <Mic size={14} />}
              </button>
            )}
          </div>
        </div>
      </PreviewHeaderPortal>

      {!hasContent && (
        <div className="voiceover-preview-panel__empty">
          <p>还未生成配音</p>
          <span>
            完成分镜和画面后，即可为角色分配配音
          </span>
          {onStartVoiceover && (
            <button className="voiceover-preview-panel__action" onClick={onStartVoiceover} disabled={disabled}>
              {disabled ? <Loader2 size={14} style={spinStyle(disabled)} /> : <Mic size={14} />} 开始配音
            </button>
          )}
        </div>
      )}

      {hasContent && (
        <div className="voiceover-preview-panel__list">
          {safeItems.map((item) => (
            <div
              key={item.id}
              className="voiceover-preview-panel__item"
            >
              <button
                type="button"
                className={`voiceover-preview-panel__play${playingId === item.id ? ' is-playing' : ''}`}
                onClick={() => handlePlay(item)}
                disabled={!item.audioUrl}
                aria-label={item.audioUrl ? `播放 ${item.character} 的台词` : `${item.character} 暂无音频`}
              >
                {playingId === item.id ? <Square size={12} /> : <Play size={12} />}
              </button>

              <div className="voiceover-preview-panel__content">
                <div className="voiceover-preview-panel__heading">
                  <strong>{item.character}</strong>
                  <span>{item.voiceType} · {item.emotion}</span>
                </div>
                <div className="voiceover-preview-panel__dialogue">
                  {item.dialogue}
                </div>
              </div>

              <span className="voiceover-preview-panel__duration">{item.duration}</span>
            </div>
          ))}
        </div>
      )}

    </div>
  );
};

// ── Helpers ──────────────────────────────────────────────────────────
function spinStyle(disabled?: boolean): React.CSSProperties {
  if (!disabled) return {};
  return { animation: 'spin 1s linear infinite' };
}

export default VoiceoverPanel;
