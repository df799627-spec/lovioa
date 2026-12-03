import Select from '../ui/Select.tsx';
import { useEffect, useMemo, useState } from 'react';
import type { CanvasNode, RelationMeta, RelationType } from '../../types';
import { useProjectStore } from '../../store/useProjectStore';

const RELATION_TYPE_ICONS: Record<RelationType, string> = {
  sequence: "→",
  text_to_shot: "✎→🖼",
  reference: "◎",
  parent_child: "⊞",
  version_of: "↔",
  inspiration: "✦",
  input_output: "▶",
  feedback: "✉",
  related: "◇",
  derived_from: "↳",
  generated_image: "▣",
  generated_video: "▶",
};

const RELATION_OPTIONS: Array<{ value: RelationType; label: string }> = [
  { value: 'related', label: '关联' },
  { value: 'reference', label: '参考' },
  { value: 'sequence', label: '顺序' },
  { value: 'inspiration', label: '灵感' },
  { value: 'feedback', label: '反馈' },
  { value: 'input_output', label: '输入→输出' },
];

interface RelationItem {
  edgeId: string;
  otherNode: CanvasNode;
  direction: 'outgoing' | 'incoming' | 'both';
  meta: RelationMeta;
}

export default function RelationPanel() {
  const nodes = useProjectStore(s => s.canvasNodes);
  const edges = useProjectStore(s => s.canvasEdges);
  const selectedShotId = useProjectStore(s => s.selectedShotId);
  const selectedScriptNodeId = useProjectStore(s => s.selectedScriptNodeId);
  const setSelectedShotId = useProjectStore(s => s.setSelectedShotId);
  const setSelectedScriptNodeId = useProjectStore(s => s.setSelectedScriptNodeId);
  const removeCanvasRelation = useProjectStore(s => s.removeCanvasRelation);
  const createCanvasRelation = useProjectStore(s => s.createCanvasRelation);

  // Find the currently "active" canvas object (from selectedShotId or first selected)
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);

  useEffect(() => {
    let nextActiveNodeId: string | null = null;
    if (selectedShotId) {
      const node = nodes.find(n => String(n.data?.shotId) === selectedShotId || String(n.data?.shot_id) === selectedShotId);
      nextActiveNodeId = node?.id ?? null;
    } else if (selectedScriptNodeId) {
      const node = nodes.find(n =>
        n.id === selectedScriptNodeId
        || String(n.data?.chapterId ?? '') === selectedScriptNodeId
        || `text_${String(n.data?.chapterId ?? '')}` === selectedScriptNodeId,
      );
      nextActiveNodeId = node?.id ?? null;
    } else {
      const selected = nodes.find(n => n.selected);
      nextActiveNodeId = selected?.id ?? null;
    }
    setActiveNodeId(nextActiveNodeId);
  }, [selectedShotId, selectedScriptNodeId, nodes]);

  const relations: RelationItem[] = [];
  edges.forEach(e => {
    const meta = e.data?.relation as RelationMeta | undefined;
    if (!meta) return;
    if (e.source === activeNodeId) {
      const other = nodes.find(n => n.id === e.target);
      if (other) relations.push({ edgeId: e.id, otherNode: other, direction: 'outgoing', meta });
    }
    if (e.target === activeNodeId) {
      const other = nodes.find(n => n.id === e.source);
      if (other) relations.push({ edgeId: e.id, otherNode: other, direction: 'incoming', meta });
    }
  });

  const handleNodeClick = (nodeId: string) => {
    // Focus canvas on this item — dispatch a custom event
    window.dispatchEvent(new CustomEvent('canvas:focusNode', { detail: { nodeId } }));
    const node = nodes.find((n) => n.id === nodeId);
    if (node?.data?.type === 'shotContainer' || node?.data?.shotId || node?.data?.shot_id) {
      const shotId = String(node.data?.shotId ?? node.data?.shot_id ?? nodeId);
      setSelectedShotId(shotId);
    } else if (node?.data?.type === 'textNode' || node?.data?.type === 'chapterNode') {
      setSelectedScriptNodeId(nodeId);
    } else {
      // Media nodes do not have a script/shot semantic ID. Clear any stale
      // semantic selection without switching the current right-panel tab.
      setSelectedScriptNodeId('');
    }
  };

  const availableTargets = useMemo(
    () => nodes.filter((node) => node.id !== activeNodeId),
    [activeNodeId, nodes],
  );
  const [targetNodeId, setTargetNodeId] = useState('');
  const [relationType, setRelationType] = useState<RelationType>('related');

  useEffect(() => {
    if (targetNodeId && availableTargets.some((node) => node.id === targetNodeId)) return;
    setTargetNodeId(availableTargets[0]?.id ?? '');
  }, [availableTargets, targetNodeId]);

  const handleCreateRelation = () => {
    if (!activeNodeId || !targetNodeId) return;
    const edgeId = createCanvasRelation(activeNodeId, targetNodeId, {
      type: relationType,
      label: RELATION_OPTIONS.find((option) => option.value === relationType)?.label,
      strength: 1,
    });
    if (edgeId) {
      setTargetNodeId('');
    }
  };

  if (!activeNodeId) {
    return (
      <div className="p-4 text-xs text-[var(--color-workspace-muted)] text-center">
        {'选择一个内容查看关联'}
      </div>
    );
  }

  return (
    <div className="p-3 space-y-3">
      <div className="text-xs font-medium text-[var(--color-workspace-secondary)] mb-2 flex items-center gap-2">
        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 stroke-current fill-none"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></svg>
        {'关联图'}
      </div>

      {activeNodeId && availableTargets.length > 0 && (
        <div className="space-y-2 p-2 rounded-[var(--r-sm)] bg-[var(--color-workspace-hover)] border border-[var(--color-workspace-border)]">
          <div className="text-xs text-[var(--color-workspace-muted)]">手动创建关联</div>
          <Select
            aria-label="关联目标"
            value={targetNodeId}
            onChange={(event) => setTargetNodeId(event.target.value)}
            className="w-full rounded-[var(--r-sm)] px-2 py-1.5 text-xs bg-[var(--color-workspace-panel)] border border-[var(--color-workspace-border)] text-[var(--color-workspace-secondary)]"
          >
            {availableTargets.map((node) => (
              <option key={node.id} value={node.id}>
                {String(node.data?.label || node.data?.text || node.data?.description || node.id).slice(0, 50)}
              </option>
            ))}
          </Select>
          <div className="flex gap-2">
            <Select
              aria-label="关联类型"
              value={relationType}
              onChange={(event) => setRelationType(event.target.value as RelationType)}
              className="flex-1 rounded-[var(--r-sm)] px-2 py-1.5 text-xs bg-[var(--color-workspace-panel)] border border-[var(--color-workspace-border)] text-[var(--color-workspace-secondary)]"
            >
              {RELATION_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </Select>
            <button
              type="button"
              onClick={handleCreateRelation}
              className="rounded-[var(--r-sm)] px-3 py-1.5 text-xs bg-[var(--color-accent)] text-[var(--color-accent-contrast)] hover:opacity-90"
            >
              创建
            </button>
          </div>
        </div>
      )}

      {relations.length === 0 ? (
        <div className="text-xs text-[var(--color-workspace-muted)] text-center py-4">
          {'该内容暂无关联连线'}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {relations.map(r => {
            const otherLabel = String(
              r.otherNode.data?.label
              || r.otherNode.data?.text
              || r.otherNode.data?.type
              || r.otherNode.id,
            );
            const icon = RELATION_TYPE_ICONS[r.meta.type] || '◇';
            return (
              <div
                key={r.edgeId}
                className="flex items-center gap-2 p-2 rounded-[var(--r-sm)] bg-[var(--color-workspace-hover)] border border-[var(--color-workspace-border)] cursor-pointer hover:border-[var(--color-accent)] transition"
                onClick={() => handleNodeClick(r.otherNode.id)}
              >
                <div className="text-xs shrink-0">{r.direction === 'incoming' ? '←' : '→'}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-xs text-[var(--color-workspace-secondary)] truncate">{otherLabel}</div>
                  <div className="text-xs text-[var(--color-workspace-muted)]">
                    {icon} {r.meta.type}
                  </div>
                </div>
                {r.meta.strength != null && (
                  <div className="w-12 h-1.5 rounded-[var(--r-full)] bg-[var(--color-workspace-border)] overflow-hidden shrink-0">
                    <div className="h-full bg-[var(--color-accent)] rounded-[var(--r-full)]" style={{ width: Math.round(r.meta.strength * 100) + '%' }} />
                  </div>
                )}
                <button
                  type="button"
                  aria-label="删除关联"
                  className="shrink-0 text-[var(--color-workspace-muted)] hover:text-[var(--color-danger)]"
                  onClick={(event) => {
                    event.stopPropagation();
                    removeCanvasRelation(r.edgeId);
                  }}
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
