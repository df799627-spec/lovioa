import { useState, useRef, useEffect, useCallback } from 'react';
import { Play, RefreshCw, Check, Music } from 'lucide-react';
import CardShell from './CardShell';

// Types
export interface VoiceoverItem {
  id: string;
  character: string;
  dialogue: string;
  voiceType: string;
  emotion: string;
  duration: string;
  audioUrl?: string;
}

export interface VoiceoverCardData {
  title: string;
  subtitle?: string;
  items: VoiceoverItem[];
  status: 'generating' | 'ready' | 'confirmed';
}

interface VoiceoverCardProps {
  data: VoiceoverCardData;
  onPlay?: (itemId: string) => void;
  onRegenerate?: () => void;
  onConfirmAll?: () => void;
  onVoiceTypeChange?: (itemId: string, voiceType: string) => void;
  onEmotionChange?: (itemId: string, emotion: string) => void;
}

// Column definitions (3 core columns)
const COLUMNS: { key: keyof VoiceoverItem; label: string; width: string }[] = [
  { key: 'character', label: '角色', width: '80px' },
  { key: 'dialogue', label: '台词片段', width: 'minmax(120px, 1fr)' },
];

// Status badge config (monochrome)
const STATUS_CONFIG: Record<VoiceoverCardData['status'], { label: string; bg: string; color: string }> = {
  generating: { label: '生成中...', bg: 'var(--color-border-subtle)', color: 'var(--color-text-secondary)' },
  ready: { label: '待确认', bg: 'var(--color-border-subtle)', color: 'var(--color-text-secondary)' },
  confirmed: { label: '已确认', bg: 'var(--color-success-muted)', color: 'var(--color-success)' },
};

// Dropdown options
const VOICE_TYPE_OPTIONS = [
  '男低音', '男中音', '男高音', '女低音', '女中音', '女高音',
  '童声', '少年音', '御姐音', '大叔音',
];
const EMOTION_OPTIONS = [
  '平静', '开心', '悲伤', '愤怒', '惊讶', '恐惧',
  '温柔', '冷酷', '兴奋', '低沉', '嘲讽', '坚定',
];

export default function VoiceoverCard({
  data, onPlay, onRegenerate, onConfirmAll,
  onVoiceTypeChange, onEmotionChange,
}: VoiceoverCardProps) {
  const safeItems = Array.isArray(data.items) ? data.items : [];
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [collapsed] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<{ rowId: string; field: 'voiceType' | 'emotion' } | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const isConfirmed = data.status === 'confirmed';
  const isGenerating = data.status === 'generating';
  const isEditable = !isGenerating;
  const statusCfg = STATUS_CONFIG[data.status] ?? STATUS_CONFIG.ready;

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) setOpenDropdown(null);
    }
    if (openDropdown) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [openDropdown]);

  const handlePlay = useCallback((itemId: string, audioUrl?: string) => {
    if (playingId === itemId) {
      if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; }
      setPlayingId(null); return;
    }
    if (audioUrl) {
      if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; }
      const audio = new Audio(audioUrl);
      audio.onended = () => { setPlayingId(null); if (audioRef.current === audio) audioRef.current = null; };
      audio.play();
      audioRef.current = audio;
      setPlayingId(itemId);
    } else if (onPlay) onPlay(itemId);
  }, [playingId, onPlay]);

  const handlePlayAll = useCallback(() => {
    if (safeItems.length === 0) return;
    if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; }
    setPlayingId(null);
    const items = safeItems;
    let index = 0;
    function playNext() {
      if (index >= items.length) { setPlayingId(null); audioRef.current = null; return; }
      const item = items[index];
      if (item.audioUrl) {
        const audio = new Audio(item.audioUrl);
        setPlayingId(item.id);
        audio.onended = () => { index++; if (audioRef.current === audio) audioRef.current = null; playNext(); };
        audio.onerror = () => { index++; playNext(); };
        audio.play();
        audioRef.current = audio;
      } else { index++; playNext(); }
    }
    playNext();
  }, [safeItems]);

  const toggleDropdown = (rowId: string, field: 'voiceType' | 'emotion') => {
    if (!isEditable) return;
    setOpenDropdown((prev) => prev?.rowId === rowId && prev?.field === field ? null : { rowId, field });
  };

  const headerExtra = (
    <><span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>({safeItems.length}条)</span></>
  );

  const actions = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', flexWrap: 'wrap', width: '100%' }}>
      {isGenerating && (
        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)' }}>
          正在生成配音...
        </span>
      )}
      {!isGenerating && (
        <>
          <ActionButton icon={<Play size={12} />} label="全部试听" onClick={handlePlayAll} />
          <ActionButton icon={<RefreshCw size={12} />} label="重新生成" onClick={onRegenerate} />
          <ActionButton icon={<Check size={12} />} label="全部确认" variant="primary" onClick={onConfirmAll} disabled={isConfirmed} />
        </>
      )}
      {isConfirmed && (
        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-success)', display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)' }}>
          <Check size={12} /> 配音已确认 · 可调整
        </span>
      )}
      <div style={{ marginLeft: 'auto' }}>
        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>共 {safeItems.length} 条</span>
      </div>
    </div>
  );

  return (
    <CardShell
      title={data.title}
      subtitle={data.subtitle}
      icon={<Music size={16} />}
      statusBadge={<span style={{ fontSize: 'var(--text-xs)', padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)', background: statusCfg.bg, color: statusCfg.color, whiteSpace: 'nowrap' }}>{statusCfg.label}</span>}
      headerExtra={headerExtra}
      actions={actions}
    >
      {!collapsed && (
        <>
          <div style={{ overflow: 'auto', maxHeight: 360 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--text-base)', minWidth: 360 }}>
              <thead>
                <tr>
                  {COLUMNS.map((col) => (
                    <th key={col.key}
                      style={{ padding: 'var(--spacing-2) var(--spacing-3)', textAlign: 'left', fontWeight: 500, color: 'var(--color-text-tertiary)', whiteSpace: 'nowrap', minWidth: col.width, width: col.key === 'character' ? 80 : col.key === 'dialogue' ? undefined : undefined, position: 'sticky', top: 0, zIndex: 1, background: 'var(--color-bg-secondary)' }}>
                      {col.label}
                    </th>
                  ))}
                  <th style={{ padding: 'var(--spacing-2) var(--spacing-3)', minWidth: 140, textAlign: 'left', fontWeight: 500, color: 'var(--color-text-tertiary)', position: 'sticky', top: 0, zIndex: 1, background: 'var(--color-bg-secondary)' }}>
                    声线/情感
                  </th>
                  <th style={{ padding: 'var(--spacing-2) var(--spacing-3)', width: 80, minWidth: 60, textAlign: 'center', fontWeight: 500, color: 'var(--color-text-tertiary)', position: 'sticky', top: 0, zIndex: 1, background: 'var(--color-bg-secondary)' }}>
                    操作
                  </th>
                </tr>
              </thead>
              <tbody>
                {safeItems.length === 0 && (
                  <tr>
                    <td colSpan={4} style={{ padding: 'var(--spacing-8) var(--spacing-4)', textAlign: 'center', color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)' }}>
                      暂无可显示的配音
                    </td>
                  </tr>
                )}
                {safeItems.map((item) => (
                  <tr key={item.id} style={{ transition: 'background 0.15s ease' }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--color-bg-hover)'; const btn = e.currentTarget.querySelector('.voiceover-play-btn') as HTMLElement | null; if (btn) btn.style.opacity = '1'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; const btn = e.currentTarget.querySelector('.voiceover-play-btn') as HTMLElement | null; if (btn) btn.style.opacity = '0'; }}>
                    <td style={{ padding: 'var(--spacing-2) var(--spacing-3)', color: 'var(--color-text-primary)', fontWeight: 500, whiteSpace: 'nowrap' }}>{item.character}</td>
                    <td style={{ padding: 'var(--spacing-2) var(--spacing-3)', color: 'var(--color-text-secondary)', wordBreak: 'break-word', lineHeight: 1.6 }}>
                      <span style={{ display: 'block', maxHeight: 48, overflow: 'hidden' }}>{item.dialogue}</span>
                    </td>
                    <td style={{ padding: 'var(--spacing-2) var(--spacing-3)', position: 'relative' }}>
                      <div style={{ display: 'flex', gap: 'var(--spacing-1)', alignItems: 'center', flexWrap: 'wrap' }}>
                        <DropdownCell value={item.voiceType} options={VOICE_TYPE_OPTIONS} editable={isEditable}
                          isOpen={openDropdown?.rowId === item.id && openDropdown?.field === 'voiceType'}
                          onToggle={() => toggleDropdown(item.id, 'voiceType')}
                          onChange={(val) => onVoiceTypeChange?.(item.id, val)}
                          dropdownRef={openDropdown?.rowId === item.id && openDropdown?.field === 'voiceType' ? dropdownRef : undefined} />
                        <DropdownCell value={item.emotion} options={EMOTION_OPTIONS} editable={isEditable}
                          isOpen={openDropdown?.rowId === item.id && openDropdown?.field === 'emotion'}
                          onToggle={() => toggleDropdown(item.id, 'emotion')}
                          onChange={(val) => onEmotionChange?.(item.id, val)}
                          dropdownRef={openDropdown?.rowId === item.id && openDropdown?.field === 'emotion' ? dropdownRef : undefined} />
                        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>{item.duration}</span>
                      </div>
                    </td>
                    <td style={{ padding: 'var(--spacing-2) var(--spacing-3)', textAlign: 'center' }}>
                      <button onClick={(e) => { e.stopPropagation(); handlePlay(item.id, item.audioUrl); }} disabled={isGenerating}
                        title="试听" aria-label="试听该角色配音" className="voiceover-play-btn"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 3, padding: '3px var(--spacing-2)', borderRadius: 'var(--r-sm)', border: 'none', background: playingId === item.id ? 'var(--color-border-subtle)' : 'var(--color-accent-muted)', color: playingId === item.id ? 'var(--color-text-secondary)' : 'var(--color-text-secondary)', fontSize: 'var(--text-xs)', cursor: isGenerating ? 'not-allowed' : 'pointer', transition: 'all 0.15s ease', whiteSpace: 'nowrap', opacity: playingId === item.id ? 1 : 0 }}>
                        <Play size={12} /> 试听
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </CardShell>
  );
}

// DropdownCell sub-component
function DropdownCell({
  value, options, editable, isOpen, onToggle, onChange, dropdownRef,
}: {
  value: string; options: string[]; editable: boolean; isOpen: boolean;
  onToggle: () => void; onChange: (val: string) => void;
  dropdownRef?: React.RefObject<HTMLDivElement | null>;
}) {
  return (
    <div ref={dropdownRef} style={{ position: 'relative' }}>
      <button
        onClick={(e) => { e.stopPropagation(); onToggle(); }}
        aria-label={`选择${value}`}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 'var(--spacing-1)',
          padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)',
          border: editable ? '1px solid var(--color-border-default)' : '1px solid transparent',
          background: editable ? 'var(--color-bg-tertiary)' : 'transparent',
          color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)', cursor: editable ? 'pointer' : 'default',
          transition: 'all 0.15s ease', whiteSpace: 'nowrap',
        }}
      >
        {value}
        {editable && <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', marginLeft: 2 }}>▼</span>}
      </button>
      {isOpen && editable && (
        <div
          style={{
            position: 'absolute', top: '100%', left: 0, zIndex: 50, marginTop: 2,
            background: 'var(--color-bg-tertiary)', border: '1px solid var(--color-border-default)',
            borderRadius: 'var(--r-sm)', padding: 'var(--spacing-1)', minWidth: 100, maxHeight: 180, overflowY: 'auto',
            boxShadow: 'var(--shadow-md)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {options.map((opt) => (
            <div
              key={opt}
              onClick={() => onChange(opt)}
              style={{
                padding: 'var(--spacing-1) var(--spacing-3)', borderRadius: 'var(--r-sm)', fontSize: 'var(--text-xs)',
                color: opt === value ? 'var(--color-accent)' : 'var(--color-text-secondary)',
                background: opt === value ? 'var(--color-border-subtle)' : 'transparent',
                cursor: 'pointer', transition: 'all 0.15s ease', whiteSpace: 'nowrap',
              }}
              onMouseEnter={(e) => { if (opt !== value) e.currentTarget.style.background = 'var(--color-bg-hover)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = opt === value ? 'var(--color-border-subtle)' : 'transparent'; }}
            >
              {opt}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ActionButton sub-component (monochrome)
function ActionButton({
  icon, label, variant = 'ghost', onClick, disabled = false,
}: {
  icon: React.ReactNode; label: string; variant?: 'primary' | 'ghost';
  onClick?: () => void; disabled?: boolean;
}) {
  const isPrimary = variant === 'primary';
  return (
    <button
      onClick={onClick} disabled={disabled} aria-label={label}
      style={{
        display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)', padding: 'var(--spacing-1) var(--spacing-3)',
        borderRadius: 'var(--r-sm)',
        border: isPrimary ? 'none' : '1px solid var(--color-border-subtle)',
        background: isPrimary ? (disabled ? 'var(--color-border-strong)' : 'var(--color-accent)') : 'transparent',
        color: isPrimary ? (disabled ? 'var(--color-control-disabled-text)' : 'var(--color-accent-contrast)') : 'var(--color-text-secondary)',
        fontSize: 'var(--text-xs)', cursor: disabled ? 'not-allowed' : 'pointer',
        transition: 'all 0.15s ease', whiteSpace: 'nowrap',
        opacity: disabled && !isPrimary ? 0.4 : 1,
      }}
    >
      {icon}
      {label}
    </button>
  );
}
