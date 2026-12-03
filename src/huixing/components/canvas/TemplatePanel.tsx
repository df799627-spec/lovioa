import { useState, useCallback, useEffect } from 'react';
import { useProjectStore } from '../../store/useProjectStore';
import { LayoutTemplate, Save, Trash2, X } from 'lucide-react';

export default function TemplatePanel() {
  const [showPanel, setShowPanel] = useState(false);
  const templates = useProjectStore(s => s.templates);
  const saveTemplate = useProjectStore(s => s.saveTemplate);
  const loadTemplate = useProjectStore(s => s.loadTemplate);
  const listTemplates = useProjectStore(s => s.listTemplates);
  const deleteTemplate = useProjectStore(s => s.deleteTemplate);
  const [templateName, setTemplateName] = useState('');
  const project = useProjectStore(s => s.project);

  useEffect(() => {
    if (showPanel && project?.id) {
      listTemplates();
    }
  }, [showPanel, project?.id, listTemplates]);

  const handleSave = useCallback(async () => {
    const name = templateName.trim() || ('模板 ' + (templates.length + 1));
    await saveTemplate(name);
    setTemplateName('');
  }, [templateName, templates.length, saveTemplate]);

  return (
    <div className="absolute bottom-0 left-16 z-30">
      <button
        onClick={() => setShowPanel(!showPanel)}
        className="w-8 h-8 rounded-[var(--r-sm)] bg-[var(--color-workspace-panel)] border border-[var(--color-workspace-border)] flex items-center justify-center text-[var(--color-workspace-secondary)] cursor-pointer hover:bg-[var(--color-workspace-hover)] transition"
        title="布局模板"
      >
        <LayoutTemplate size={14} />
      </button>
      {showPanel && (
        <div className="absolute bottom-10 left-0 w-80 bg-[var(--color-workspace-panel)] border border-[var(--color-workspace-border)] rounded-[var(--r-md)] shadow-lg p-3">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-medium text-[var(--color-workspace-secondary)] flex items-center gap-1.5">
              <LayoutTemplate size={12} /> 布局模板
            </span>
            <button onClick={() => setShowPanel(false)} className="text-[var(--color-workspace-muted)] hover:text-[var(--color-accent)] cursor-pointer">
              <X size={14} />
            </button>
          </div>

          {/* Save current layout as template */}
          <div className="flex items-center gap-2 mb-3">
            <input
              type="text"
              value={templateName}
              onChange={e => setTemplateName(e.target.value)}
              placeholder="模板名称..."
              className="flex-1 text-xs bg-[var(--color-workspace-hover)] text-[var(--color-workspace-secondary)] rounded-[var(--r-sm)] px-2.5 py-1.5 border border-[var(--color-workspace-border)] outline-none focus:border-[var(--color-canvas-accent)]"
              onKeyDown={e => { if (e.key === 'Enter') handleSave(); }}
            />
            <button
              onClick={handleSave}
              className="px-2.5 py-1.5 text-xs rounded-[var(--r-sm)] bg-[var(--color-accent)] text-[var(--color-accent-contrast)] hover:bg-[var(--color-accent-hover)] cursor-pointer flex items-center gap-1 shrink-0"
            >
              <Save size={12} /> 保存
            </button>
          </div>

          {/* Template list */}
          <div className="space-y-1 max-h-52 overflow-y-auto">
            {templates.length === 0 ? (
              <p className="text-xs text-[var(--color-workspace-muted)] text-center py-4">
                暂无保存的模板
              </p>
            ) : (
              templates.map(t => (
                <div key={t.id} className="flex items-center justify-between px-2 py-1.5 rounded-[var(--r-sm)] hover:bg-[var(--color-workspace-hover)] group">
                  <div className="flex-1 min-w-0">
                    <div
                      className="text-xs text-[var(--color-workspace-secondary)] truncate cursor-pointer hover:text-[var(--color-accent)] transition"
                      onClick={() => loadTemplate(t.id)}
                    >
                      {t.name}
                    </div>
                    <div className="text-xs text-[var(--color-workspace-muted)]">
                      {t.nodeCount} 个节点
                    </div>
                  </div>
                  <button
                    onClick={() => deleteTemplate(t.id)}
                    className="p-1 text-[var(--color-workspace-muted)] hover:text-[var(--color-danger)] cursor-pointer opacity-0 group-hover:opacity-100 transition"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
