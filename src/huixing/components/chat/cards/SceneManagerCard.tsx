import { useState, useCallback, useRef, useEffect } from 'react';
import { MapPin, Sun, Moon, Check, RefreshCw, Edit3, GitMerge } from 'lucide-react';
import CardShell from './CardShell';

export interface SceneItem {
  id: string;
  name: string;
  description: string;
  timeOfDay?: string;
  mood?: string;
  characters: string[];
  imageUrl?: string;
  confirmed: boolean;
}

export interface SceneManagerData {
  title: string;
  subtitle?: string;
  scenes: SceneItem[];
  status: 'generating' | 'ready' | 'confirmed';
}

interface SceneManagerCardProps {
  data: SceneManagerData;
  onConfirmScene?: (id: string) => void;
  onConfirmAll?: () => void;
  onRegenerate?: () => void;
  onEditScene?: (id: string, updates: Partial<SceneItem>) => void;
  onMergeDuplicates?: () => void;
}

export default function SceneManagerCard({
  data, onConfirmScene, onConfirmAll, onRegenerate, onEditScene, onMergeDuplicates,
}: SceneManagerCardProps) {
  const scenes = Array.isArray(data.scenes) ? data.scenes : [];
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editField, setEditField] = useState<'name' | 'description' | null>(null);
  const [editValue, setEditValue] = useState('');
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  const duplicateCount = (() => {
    const seen = new Map<string, number>();
    let duplicates = 0;
    for (const scene of scenes) {
      const key = String(scene.name || '')
        .trim()
        .toLowerCase()
        .replace(/[\s·•\-_/，,。.!！?？:：()（）\[\]【】<>《》"'“”‘’]/g, '');
      const next = (seen.get(key) ?? 0) + 1;
      seen.set(key, next);
      if (next > 1) duplicates += 1;
    }
    return duplicates;
  })();

  useEffect(() => { if (editingId && inputRef.current) { inputRef.current.focus(); inputRef.current.select(); } }, [editingId]);

  const startEditing = useCallback((sceneId: string, field: 'name' | 'description', currentValue: string) => {
    setEditingId(sceneId); setEditField(field); setEditValue(currentValue);
  }, []);

  const commitEdit = useCallback(() => {
    if (editingId && editField && onEditScene) onEditScene(editingId, { [editField]: editValue });
    setEditingId(null); setEditField(null); setEditValue('');
  }, [editingId, editField, editValue, onEditScene]);

  const cancelEdit = useCallback(() => { setEditingId(null); setEditField(null); setEditValue(''); }, []);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && editField === 'name') commitEdit();
    if (e.key === 'Escape') cancelEdit();
  }, [commitEdit, cancelEdit, editField]);

  const statusLabel = () => {
    switch (data.status) {
      case 'generating':
        return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--spacing-2)', fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
          <RefreshCw size={14} style={{ animation: 'sceneSpin 1s linear infinite' }} />
          生成中...
        </span>;
      case 'ready':
        return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--spacing-2)', fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>准备就绪</span>;
      case 'confirmed':
        return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--spacing-2)', fontSize: 'var(--text-xs)', color: 'var(--color-success)' }}>
          <Check size={14} />已确认
        </span>;
    }
  };

  const statusBadge = statusLabel();

  const actions = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-3)', width: '100%' }}>
      <button onClick={onRegenerate} aria-label="全部重新生成"
        style={{ display: 'flex', cursor: 'pointer', alignItems: 'center', gap: 'var(--spacing-2)', borderRadius: 'var(--r-sm)', padding: 'var(--spacing-2) var(--spacing-3)', fontSize: 'var(--text-xs)', fontWeight: 500, color: 'var(--color-text-secondary)', background: 'transparent', border: '1px solid var(--color-border-subtle)', transition: 'all 0.15s ease' }}>
        <RefreshCw size={14} />全部重新生成
      </button>
      <button onClick={onMergeDuplicates} disabled={duplicateCount === 0}
        aria-label={duplicateCount === 0 ? '暂无可合并场景' : '合并重复场景'}
        style={{ display: 'flex', cursor: duplicateCount === 0 ? 'not-allowed' : 'pointer', alignItems: 'center', gap: 'var(--spacing-2)', borderRadius: 'var(--r-sm)', padding: 'var(--spacing-2) var(--spacing-3)', fontSize: 'var(--text-xs)', fontWeight: 500, color: duplicateCount === 0 ? 'var(--color-text-muted)' : 'var(--color-text-secondary)', background: 'transparent', border: '1px solid var(--color-border-subtle)', transition: 'all 0.15s ease' }}>
        <GitMerge size={14} />{duplicateCount > 0 ? `合并重复场景 (${duplicateCount})` : '合并重复场景'}
      </button>
      <button onClick={onConfirmAll} aria-label="全部确认"
        style={{ marginLeft: 'auto', display: 'flex', cursor: 'pointer', alignItems: 'center', gap: 'var(--spacing-2)', borderRadius: 'var(--r-sm)', padding: 'var(--spacing-2) var(--spacing-3)', fontSize: 'var(--text-xs)', fontWeight: 500, color: 'var(--color-accent-contrast)', background: 'var(--color-accent)', border: 'none', transition: 'all 0.15s ease' }}>
        <Check size={14} />全部确认
      </button>
    </div>
  );

  return (
    <CardShell
      title={data.title}
      subtitle={data.subtitle}
      icon={<MapPin size={16} />}
      statusBadge={statusBadge}
      actions={actions}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-2)' }}>
        {scenes.map((scene) => {
          const sceneCharacters = Array.isArray(scene.characters) ? scene.characters : [];
          const isEditing = editingId === scene.id;
          return (
            <div key={scene.id} style={{
              background: 'var(--color-bg-tertiary)', border: `1px solid ${scene.confirmed ? 'var(--color-border-strong)' : 'var(--color-border-subtle)'}`,
              borderRadius: 'var(--r-md)', padding: 'var(--spacing-3)', position: 'relative', transition: 'border-color 0.15s ease',
            }}
              onMouseEnter={(e) => { const btn = e.currentTarget.querySelector('.scene-confirm-btn') as HTMLElement | null; if (btn && !btn.dataset.confirmed) btn.style.opacity = '1'; }}
              onMouseLeave={(e) => { const btn = e.currentTarget.querySelector('.scene-confirm-btn') as HTMLElement | null; if (btn && !btn.dataset.confirmed) btn.style.opacity = '0'; }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 'var(--spacing-2)' }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  {isEditing && editField === 'name' ? (
                    <input ref={inputRef as React.Ref<HTMLInputElement>} className="chat-card-inline-editor"
                      style={{ marginBottom: 'var(--spacing-1)', width: '100%', padding: 'var(--spacing-1) var(--spacing-2)', fontSize: 'var(--text-base)', fontWeight: 500, color: 'var(--color-text-primary)', outline: 'none' }}
                      value={editValue} onChange={(e) => setEditValue(e.target.value)} onBlur={commitEdit} onKeyDown={handleKeyDown} />
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)' }}>
                      <span style={{ cursor: 'pointer', fontSize: 'var(--text-base)', fontWeight: 600, color: 'var(--color-text-primary)' }}
                        onClick={() => startEditing(scene.id, 'name', scene.name)}>{scene.name}</span>
                      <button style={{ cursor: 'pointer', color: 'var(--color-text-tertiary)', opacity: 0.5, background: 'none', border: 'none', padding: 0, display: 'inline-flex' }}
                        onClick={() => startEditing(scene.id, 'name', scene.name)} title="编辑名称" aria-label="编辑场景名称">
                        <Edit3 size={12} />
                      </button>
                    </div>
                  )}
                  {isEditing && editField === 'description' ? (
                    <textarea ref={inputRef as React.Ref<HTMLTextAreaElement>} className="chat-card-inline-editor"
                      style={{ marginTop: 'var(--spacing-1)', width: '100%', padding: 'var(--spacing-1) var(--spacing-2)', fontSize: 'var(--text-base)', color: 'var(--color-text-secondary)', outline: 'none', minHeight: 48, resize: 'vertical', lineHeight: 1.6 }}
                      value={editValue} onChange={(e) => setEditValue(e.target.value)} onBlur={commitEdit} onKeyDown={handleKeyDown} />
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--spacing-1)', marginTop: 'var(--spacing-1)' }}>
                      <p style={{ cursor: 'pointer', fontSize: 'var(--text-base)', lineHeight: 1.6, color: 'var(--color-text-secondary)', margin: 0 }}
                        onClick={() => startEditing(scene.id, 'description', scene.description)}>{scene.description}</p>
                      <button style={{ marginTop: 2, cursor: 'pointer', color: 'var(--color-text-tertiary)', opacity: 0.5, background: 'none', border: 'none', padding: 0, flexShrink: 0, display: 'inline-flex' }}
                        onClick={() => startEditing(scene.id, 'description', scene.description)} title="编辑描述" aria-label="编辑场景描述">
                        <Edit3 size={12} />
                      </button>
                    </div>
                  )}
                </div>
                <button className="scene-confirm-btn" data-confirmed={scene.confirmed ? 'true' : 'false'} style={{
                  display: 'flex', flexShrink: 0, cursor: scene.confirmed ? 'default' : 'pointer',
                  alignItems: 'center', justifyContent: 'center', borderRadius: '50%', padding: 'var(--spacing-1)',
                  width: 28, height: 28, transition: 'all 0.15s ease',
                  background: scene.confirmed ? 'var(--color-success)' : 'transparent',
                  border: scene.confirmed ? 'none' : '1px solid var(--color-border-subtle)',
                  color: scene.confirmed ? 'var(--color-on-solid)' : 'var(--color-text-secondary)', opacity: scene.confirmed ? 0.9 : 0,
                }} onClick={() => { if (!scene.confirmed) onConfirmScene?.(scene.id); }}
                  title={scene.confirmed ? '已确认' : '确认场景'} aria-label={scene.confirmed ? '已确认' : '确认场景'}>
                  <Check size={14} />
                </button>
              </div>
              <div style={{ marginTop: 'var(--spacing-2)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--spacing-2)' }}>
                {scene.timeOfDay && <TimeOfDayBadge value={scene.timeOfDay} />}
                {scene.mood && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--spacing-1)', borderRadius: 'var(--r-sm)', padding: '2px var(--spacing-2)', fontSize: 'var(--text-xs)', fontWeight: 500, background: 'var(--color-accent-muted)', color: 'var(--color-text-secondary)' }}>{scene.mood}</span>}
                {sceneCharacters.map((char) => (
                  <span key={char} style={{ display: 'inline-flex', alignItems: 'center', borderRadius: 'var(--r-sm)', padding: '2px var(--spacing-2)', fontSize: 'var(--text-xs)', background: 'var(--color-accent-muted)', color: 'var(--color-text-tertiary)' }}>{char}</span>
                ))}
              </div>
              {scene.imageUrl && (
                <div style={{ marginTop: 'var(--spacing-2)', overflow: 'hidden', borderRadius: 'var(--r-sm)'}}>
                  <img src={scene.imageUrl} alt={scene.name} style={{ height: 80, width: '100%', objectFit: 'cover' }} />
                </div>
              )}
            </div>
          );
        })}
        {scenes.length === 0 && (
          <div style={{ padding: 'var(--spacing-6) 0', textAlign: 'center', color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)' }}>
            场景卡待生成
          </div>
        )}
      </div>

      <style>{`
        @keyframes sceneSpin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
      `}</style>
    </CardShell>
  );
}

function TimeOfDayBadge({ value }: { value: string }) {
  const { icon: Icon, label } = (() => {
    switch (value) {
      case 'morning': case 'day': case '白天': return { icon: Sun, label: '白天' };
      case 'night': case 'evening': case '夜晚': return { icon: Moon, label: '夜晚' };
      default: return { icon: MapPin, label: value };
    }
  })();

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--spacing-1)', borderRadius: 'var(--r-sm)', padding: '2px var(--spacing-2)', fontSize: 'var(--text-xs)', fontWeight: 500,
      background: value === '夜晚' || value === 'night' || value === 'evening' ? 'var(--color-status-info-muted)' : 'var(--color-warning-muted)',
      color: value === '夜晚' || value === 'night' || value === 'evening' ? 'var(--color-status-info)' : 'var(--color-text-secondary)' }}>
      <Icon size={12} />
      {label}
    </span>
  );
}
