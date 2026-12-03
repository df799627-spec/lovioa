import { useState, useCallback } from 'react';
import { X, Check, Loader2 } from 'lucide-react';
import api from '../../api/client';
import { useProjectStore } from '../../store/useProjectStore';
import {
  isLovioaCanvasRoute,
  runLovioaCanvasTextSuggestion,
} from '../../lib/lovioaCanvasAgent';

interface TextNodeAIOverlayProps {
  nodeId: string;
  currentText: string;
  onClose: () => void;
}

interface AISuggestion {
  id: string;
  label: string;
  text: string;
}

const AI_ACTIONS: { id: string; label: string }[] = [
  { id: 'polish', label: '润色' },
  { id: 'expand', label: '扩写' },
  { id: 'summarize', label: '摘要' },
  { id: 'translate_cn', label: '翻译为中文' },
  { id: 'translate_en', label: '翻译为英文' },
  { id: 'keywords', label: '提取关键词' },
  { id: 'to_poem', label: '改为诗歌' },
  { id: 'to_dialogue', label: '改为对话' },
];

export default function TextNodeAIOverlay({ nodeId, currentText, onClose }: TextNodeAIOverlayProps) {
  const [loading, setLoading] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<AISuggestion[]>([]);
  const setCanvasState = useProjectStore(s => s.setCanvasState);
  const canvasNodes = useProjectStore(s => s.canvasNodes);
  const canvasEdges = useProjectStore(s => s.canvasEdges);
  const canvasViewport = useProjectStore(s => s.canvasViewport);

  const handleAIAction = useCallback(async (actionId: string, label: string) => {
    setLoading(actionId);
    try {
      const projectId = useProjectStore.getState().project?.id;
      const fullText = isLovioaCanvasRoute()
        ? await runLovioaCanvasTextSuggestion({
          actionId,
          actionLabel: label,
          currentText,
          nodeId,
          store: useProjectStore.getState(),
        })
        : await (async () => {
          const res = await api.executeAction(actionId, [
            { type: 'textNode', text: currentText, nodeId },
          ], projectId);
          if (!res.ok) throw new Error('API error');
          const reader = res.body?.getReader();
          if (!reader) throw new Error('No stream');
          const decoder = new TextDecoder();
          let text = '';
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            text += decoder.decode(value, { stream: true });
          }
          return text;
        })();
      setSuggestions(prev => [...prev, { id: actionId, label, text: fullText }]);
    } catch (e) {
      setSuggestions(prev => [...prev, { id: actionId, label, text: '操作失败，请重试' }]);
    } finally {
      setLoading(null);
    }
  }, [currentText, nodeId]);

  const applySuggestion = useCallback((text: string) => {
    const updated = canvasNodes.map(n =>
      n.id === nodeId ? { ...n, data: { ...n.data, text } } : n
    );
    setCanvasState(updated, canvasEdges, canvasViewport);
    void useProjectStore.getState().persistCanvasState();
    onClose();
  }, [nodeId, canvasNodes, canvasEdges, canvasViewport, setCanvasState, onClose]);

  return (
    <div
      className="flex flex-col h-full overflow-hidden"
      onDoubleClick={e => e.stopPropagation()}
      onClick={e => e.stopPropagation()}
    >
      <div className="flex items-center justify-end py-1.5 mb-1">
        <button onClick={onClose} className="text-[var(--color-workspace-muted)] hover:text-[var(--color-workspace-text)] cursor-pointer">
          <X size={12} />
        </button>
      </div>

      {/* Action buttons */}
      <div className="flex flex-wrap gap-1 mb-2">
        {AI_ACTIONS.map(a => (
          <button
            key={a.id}
            onClick={() => handleAIAction(a.id, a.label)}
            disabled={loading !== null}
            className="px-1.5 py-0.5 text-xs rounded-[var(--r-sm)] bg-[var(--color-workspace-hover)] text-[var(--color-workspace-secondary)] hover:bg-[var(--color-workspace-border)] hover:text-[var(--color-workspace-text)] transition disabled:opacity-40 cursor-pointer"
          >
            {loading === a.id ? <Loader2 size={12} className="animate-spin" /> : a.label}
          </button>
        ))}
      </div>

      {/* Suggestions */}
      <div className="flex-1 overflow-y-auto space-y-1.5">
        {loading && !suggestions.length && (
          <div className="flex items-center gap-1.5 text-xs text-[var(--color-workspace-muted)] py-2 justify-center">
            <Loader2 size={12} className="animate-spin text-[var(--color-workspace-text)]" />
            处理中...
          </div>
        )}
        {suggestions.map(s => (
          <div key={s.id} className="bg-[var(--color-workspace-panel)] rounded-[var(--r-sm)] p-1.5 border border-[var(--color-workspace-border)]">
            <div className="flex items-center justify-between mb-0.5">
              <span className="text-xs font-medium text-[var(--color-workspace-text)]">{s.label}</span>
              <button
                onClick={() => applySuggestion(s.text)}
                className="flex items-center gap-0.5 text-xs text-[var(--color-success)] hover:text-[var(--color-success)] cursor-pointer"
              >
                <Check size={12} /> 应用
              </button>
            </div>
            <div className="text-xs text-[var(--color-workspace-secondary)] leading-relaxed whitespace-pre-wrap">
              {s.text}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
