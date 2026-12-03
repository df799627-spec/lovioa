import React, { useState, useCallback } from 'react';
import { Users, Check, RefreshCw, Edit3, GitMerge } from 'lucide-react';
import CardShell from './CardShell';

// Types

export interface CharacterItem {
  id: string;
  name: string;
  description: string;
  avatar?: string;
  role: 'protagonist' | 'antagonist' | 'supporting' | 'extra';
  traits: string[];
  imageUrl?: string;
  confirmed: boolean;
}

export interface CharacterManagerData {
  title: string;
  subtitle?: string;
  characters: CharacterItem[];
  status: 'generating' | 'ready' | 'confirmed';
}

interface CharacterManagerCardProps {
  data: CharacterManagerData;
  onConfirmCharacter?: (id: string) => void;
  onConfirmAll?: () => void;
  onRegenerate?: () => void;
  onEditCharacter?: (id: string, updates: Partial<CharacterItem>) => void;
  onMergeDuplicates?: () => void;
}

// Constants

const ROLE_COLORS: Record<CharacterItem['role'], { bg: string; text: string; label: string }> = {
  protagonist: { bg: 'var(--color-danger-muted)', text: 'var(--color-danger)', label: '主角' },
  antagonist: { bg: 'var(--color-border-subtle)', text: 'var(--color-text-secondary)', label: '反派' },
  supporting: { bg: 'var(--color-info-muted)', text: 'var(--color-text-secondary)', label: '配角' },
  extra: { bg: 'var(--color-status-neutral-muted)', text: 'var(--color-text-secondary)', label: '龙套' },
};

const AVATAR_EMOJIS: Record<CharacterItem['role'], string> = {
  protagonist: '🦸', antagonist: '🦹', supporting: '🧑', extra: '👤',
};

// Inline Editable Field

const InlineEditable: React.FC<{
  value: string; onSave: (value: string) => void;
  className?: string; multiline?: boolean;
}> = ({ value, onSave, className = '', multiline = false }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  const startEdit = useCallback(() => { setDraft(value); setEditing(true); }, [value]);
  const commit = useCallback(() => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== value) onSave(trimmed);
    setEditing(false);
  }, [draft, value, onSave]);
  const cancel = useCallback(() => { setDraft(value); setEditing(false); }, [value]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commit(); }
    else if (e.key === 'Escape') cancel();
  }, [commit, cancel]);

  if (editing) {
    const shared: React.CSSProperties = {
      color: 'var(--color-text-primary)', padding: 'var(--spacing-1) var(--spacing-2)', width: '100%',
      outline: 'none', fontSize: 'inherit', fontFamily: 'inherit', lineHeight: 'inherit',
    };
    return multiline ? (
      <textarea value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={handleKeyDown} autoFocus rows={2} className={`${className} chat-card-inline-editor`}
        style={{ ...shared, resize: 'vertical' as const }} />
    ) : (
      <input value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={handleKeyDown} autoFocus className={`${className} chat-card-inline-editor`} style={shared} />
    );
  }

  return (
    <span className={className} onClick={startEdit} style={{ cursor: 'pointer', position: 'relative' }} title="点击编辑">
      {value}
      <Edit3 size={12} style={{ display: 'inline-block', marginLeft: 'var(--spacing-1)', opacity: 0.6, verticalAlign: 'middle' }} />
    </span>
  );
};

// Single Character Card

const CharacterCard: React.FC<{
  character: CharacterItem; onConfirm: (id: string) => void;
  onEdit: (id: string, updates: Partial<CharacterItem>) => void;
}> = ({ character, onConfirm, onEdit }) => {
  const { id, name, description, avatar, role, traits, confirmed } = character;
  const safeRole = role in ROLE_COLORS ? role : 'extra';
  const roleStyle = ROLE_COLORS[safeRole];
  const displayAvatar = avatar || AVATAR_EMOJIS[safeRole] || '👤';
  const safeTraits = Array.isArray(traits) ? traits : [];
  const isEmoji = !avatar && typeof displayAvatar === 'string' && displayAvatar.length <= 2;

  return (
    <div style={{
      background: 'var(--color-bg-tertiary)', border: `1px solid ${confirmed ? 'var(--color-border-strong)' : 'var(--color-border-subtle)'}`,
      borderRadius: 'var(--r-md)', padding: 'var(--spacing-3)', position: 'relative', transition: 'all 0.15s ease',
      animation: 'card-slide-up 0.25s ease',
    }}
      onMouseEnter={(e) => { const btn = e.currentTarget.querySelector('.char-confirm-btn') as HTMLElement | null; if (btn) btn.style.opacity = '1'; }}
      onMouseLeave={(e) => { const btn = e.currentTarget.querySelector('.char-confirm-btn') as HTMLElement | null; if (btn) btn.style.opacity = '0'; }}
    >
      {confirmed && (
        <div style={{ position: 'absolute', top: 8, right: 8, width: 20, height: 20, borderRadius: '50%', background: 'var(--color-success)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Check size={12} color="var(--color-on-solid)" aria-label="已确认" />
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-3)', marginBottom: 'var(--spacing-2)' }}>
        <div style={{ width: 40, height: 40, borderRadius: '50%', background: roleStyle.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: isEmoji ? 'var(--text-xl)' : 'var(--text-lg)', fontWeight: 700, color: roleStyle.text, flexShrink: 0, border: `2px solid ${roleStyle.text}20` }}>
          {isEmoji ? displayAvatar : displayAvatar.charAt(0).toUpperCase()}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <InlineEditable value={name} onSave={(v) => onEdit(id, { name: v })} className="" />
          <span style={{ display: 'inline-block', marginLeft: 'var(--spacing-2)', padding: '1px var(--spacing-2)', borderRadius: 'var(--r-sm)', fontSize: 'var(--text-xs)', fontWeight: 600, background: roleStyle.bg, color: roleStyle.text, verticalAlign: 'middle' }}>
            {roleStyle.label}
          </span>
        </div>
      </div>
      <div style={{ marginBottom: 'var(--spacing-2)', fontSize: 'var(--text-base)', color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
        <InlineEditable value={description} onSave={(v) => onEdit(id, { description: v })} multiline />
      </div>
      {safeTraits.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--spacing-1)', marginBottom: 'var(--spacing-3)' }}>
          {safeTraits.map((trait, i) => (
            <span key={i} style={{ padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)', fontSize: 'var(--text-xs)', background: 'var(--color-accent-muted)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }}>
              {trait}
            </span>
          ))}
        </div>
      )}
      {!confirmed && (
        <button onClick={() => onConfirm(id)} aria-label="确认角色"
          className="char-confirm-btn"
          style={{ width: '100%', padding: 'var(--spacing-1) 0', borderRadius: 'var(--r-sm)', border: '1px solid var(--color-border-subtle)', background: 'transparent', color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--spacing-1)', transition: 'all 0.15s ease', opacity: 0 }}>
          <Check size={14} /> 确认角色
        </button>
      )}
    </div>
  );
};

// Main Component

const CharacterManagerCard: React.FC<CharacterManagerCardProps> = ({
  data, onConfirmCharacter, onConfirmAll, onRegenerate, onEditCharacter, onMergeDuplicates,
}) => {
  const { title, subtitle, characters, status } = data;
  const safeCharacters = Array.isArray(characters) ? characters : [];
  const isGenerating = status === 'generating';
  const allConfirmed = safeCharacters.length > 0 && safeCharacters.every((c) => c.confirmed);
  const duplicateCount = (() => {
    const seen = new Map<string, number>();
    let duplicates = 0;
    for (const character of safeCharacters) {
      const key = String(character.name || '')
        .trim()
        .toLowerCase()
        .replace(/[\s·•\-_/，,。.!！?？:：()（）\[\]【】<>《》"'“”‘’]/g, '');
      const next = (seen.get(key) ?? 0) + 1;
      seen.set(key, next);
      if (next > 1) duplicates += 1;
    }
    return duplicates;
  })();

  const statusBadge = isGenerating ? (
    <span style={{ fontSize: 'var(--text-xs)', padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)', background: 'var(--color-border-subtle)', color: 'var(--color-text-secondary)' }}>生成中...</span>
  ) : status === 'confirmed' ? (
    <span style={{ fontSize: 'var(--text-xs)', padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)', background: 'var(--color-success-muted)', color: 'var(--color-success)' }}>已确认</span>
  ) : undefined;

  const actions = (
    <div style={{ display: 'flex', gap: 'var(--spacing-2)', width: '100%' }}>
      <button onClick={onRegenerate} disabled={isGenerating} aria-label="全部重新生成"
        style={{ flex: 1, padding: 'var(--spacing-2) 0', borderRadius: 'var(--r-sm)', border: '1px solid var(--color-border-subtle)', background: 'transparent', color: isGenerating ? 'var(--color-text-muted)' : 'var(--color-text-secondary)', fontSize: 'var(--text-xs)', cursor: isGenerating ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--spacing-1)', transition: 'all 0.15s ease' }}>
        <RefreshCw size={14} /> 全部重新生成
      </button>
      <button onClick={onMergeDuplicates} disabled={isGenerating || duplicateCount === 0}
        aria-label={duplicateCount === 0 ? '暂无可合并角色' : '合并重复角色'}
        style={{ flex: 1, padding: 'var(--spacing-2) 0', borderRadius: 'var(--r-sm)', border: '1px solid var(--color-border-subtle)', background: 'transparent', color: isGenerating || duplicateCount === 0 ? 'var(--color-text-muted)' : 'var(--color-text-secondary)', fontSize: 'var(--text-xs)', cursor: isGenerating || duplicateCount === 0 ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--spacing-1)', transition: 'all 0.15s ease' }}>
        <GitMerge size={14} /> {duplicateCount > 0 ? `合并重复角色 (${duplicateCount})` : '合并重复角色'}
      </button>
      <button onClick={onConfirmAll} disabled={isGenerating || allConfirmed} aria-label={allConfirmed ? '全部已确认' : '全部确认'}
        style={{ flex: 1, padding: 'var(--spacing-2) 0', borderRadius: 'var(--r-sm)', border: 'none', background: allConfirmed ? 'var(--color-success-muted)' : 'var(--color-accent)', color: isGenerating ? 'var(--color-control-disabled-text)' : allConfirmed ? 'var(--color-success)' : 'var(--color-accent-contrast)', fontSize: 'var(--text-xs)', cursor: isGenerating || allConfirmed ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--spacing-1)', transition: 'all 0.15s ease', fontWeight: 500 }}>
        <Check size={14} /> {allConfirmed ? '全部已确认' : '全部确认'}
      </button>
    </div>
  );

  return (
    <CardShell
      title={title}
      subtitle={subtitle}
      icon={<Users size={16} />}
      statusBadge={statusBadge}
      actions={actions}
    >
      {isGenerating && safeCharacters.length === 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--spacing-3)' }}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} style={{ background: 'var(--color-bg-tertiary)', border: '1px solid var(--color-border-subtle)', borderRadius: 'var(--r-md)', padding: 'var(--spacing-4)', minHeight: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <RefreshCw size={20} color="var(--color-text-secondary)" style={{ animation: 'charSpin 1.5s linear infinite' }} aria-label="加载中" />
            </div>
          ))}
        </div>
      )}

      {safeCharacters.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--spacing-3)', marginBottom: 'var(--spacing-4)' }}>
          {safeCharacters.map((char) => (
            <CharacterCard key={char.id} character={char}
              onConfirm={onConfirmCharacter ?? (() => {})} onEdit={onEditCharacter ?? (() => {})} />
          ))}
        </div>
      )}
      {safeCharacters.length === 0 && !isGenerating && (
        <div style={{ padding: 'var(--spacing-5) 0', textAlign: 'center', color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)' }}>
          角色卡待生成
        </div>
      )}

      <style>{`
        @keyframes charSpin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
      `}</style>
    </CardShell>
  );
};

export default CharacterManagerCard;
