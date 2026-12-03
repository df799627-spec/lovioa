import Select from '../ui/Select.tsx';
import { useCallback, useState, useEffect, useRef } from 'react';
import { useProjectStore } from '../../store/useProjectStore';
import api from '../../api/client';
import type { Shot } from '../../types';

/** Walk chapters to find a shot by id */
function findStoryboardShot(
  chapters: ReturnType<typeof useProjectStore.getState>['chapters'],
  _canvasNodes: ReturnType<typeof useProjectStore.getState>['canvasNodes'],
  shotId: string,
): { id: string; chapterIndex: number; shotIndex: number; description: string; prompt: string; imageUrl: string; status: Shot['status']; characterIds: string[]; dialogue: string; cameraAngle: string; notes: string } | undefined {
  for (const ch of chapters) {
    const idx = ch.shots.findIndex((s) => s.id === shotId);
    if (idx !== -1) {
      const s = ch.shots[idx];
      return {
        id: s.id,
        chapterIndex: ch.index,
        shotIndex: idx,
        description: s.description,
        prompt: s.prompt ?? '',
        imageUrl: s.imageUrl ?? '',
        status: s.status ?? 'pending',
        characterIds: s.characterIds ?? [],
        dialogue: s.dialogue ?? '',
        cameraAngle: s.cameraAngle ?? '',
        notes: s.notes ?? '',
      };
    }
  }
  return undefined;
}

/** ── Camera angle options ── */
const CAMERA_ANGLES = [
  { value: '', label: '--' },
  { value: '远景', label: '远景' },
  { value: '中景', label: '中景' },
  { value: '近景', label: '近景' },
  { value: '特写', label: '特写' },
  { value: '俯拍', label: '俯拍' },
  { value: '仰拍', label: '仰拍' },
];

/** ── Status chip ── */
function StatusChip({ status }: { status: Shot['status'] }) {
  const config: Record<Shot['status'], { label: string; className: string }> = {
    pending:     { label: '待生成', className: 'bg-[var(--color-warning-muted)] text-[var(--color-warning)]' },
    generating:  { label: '生成中', className: 'bg-[var(--color-info-muted)] text-[var(--color-info)]' },
    completed:   { label: '完成',   className: 'bg-[var(--color-success-muted)] text-[var(--color-success)]' },
    failed:      { label: '失败',   className: 'bg-[var(--color-danger-muted)] text-[var(--color-danger)]' },
  };
  const c = config[status];
  return (
    <span className={`px-1.5 py-0.5 rounded-[var(--r-sm)] text-xs ${c.className}`}>
      {c.label}
    </span>
  );
}

/** ── Text field row (input or textarea) ── */
function FieldRow({
  label,
  value,
  onChange,
  multiline = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  multiline?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-xs text-[var(--color-workspace-secondary)] font-medium">{label}</label>
      {multiline ? (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={3}
          className="ui-form-field w-full resize-none bg-[var(--color-workspace-input)] border border-[var(--color-workspace-border)] rounded-[var(--r-sm)] px-2.5 py-1.5 text-xs text-[var(--color-workspace-secondary)] outline-none placeholder-[var(--color-workspace-muted)] focus:border-[var(--color-workspace-active)] transition-colors"
        />
      ) : (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="ui-form-field w-full bg-[var(--color-workspace-input)] border border-[var(--color-workspace-border)] rounded-[var(--r-sm)] px-2.5 py-1.5 text-xs text-[var(--color-workspace-secondary)] outline-none placeholder-[var(--color-workspace-muted)] focus:border-[var(--color-workspace-active)] transition-colors"
        />
      )}
    </div>
  );
}

/** ── Select row (dropdown) ── */
function SelectRow({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-xs text-[var(--color-workspace-secondary)] font-medium">{label}</label>
      <Select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="ui-form-field w-full bg-[var(--color-workspace-input)] border border-[var(--color-workspace-border)] rounded-[var(--r-sm)] px-2.5 py-1.5 text-xs text-[var(--color-workspace-secondary)] outline-none focus:border-[var(--color-workspace-active)] transition-colors"
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </Select>
    </div>
  );
}

/** ── Given a selectedShotId, find the matching Shot ── */
function findShot(
  chapters: ReturnType<typeof useProjectStore.getState>['chapters'],
  canvasNodes: ReturnType<typeof useProjectStore.getState>['canvasNodes'],
  shotId: string,
): Shot | undefined {
  const shot = findStoryboardShot(chapters, canvasNodes, shotId);
  if (!shot) return undefined;
  return {
    id: shot.id,
    chapterIndex: shot.chapterIndex,
    shotIndex: shot.shotIndex,
    description: shot.description,
    prompt: shot.prompt,
    imageUrl: shot.imageUrl,
    status: shot.status,
    characterIds: shot.characterIds,
    dialogue: shot.dialogue,
    cameraAngle: shot.cameraAngle,
    notes: shot.notes,
  };
}

// ─────────────────────────────────────────────────────────────
//  ShotDetailView
// ─────────────────────────────────────────────────────────────

export default function ShotDetail() {
  const selectedShotId = useProjectStore((s) => s.selectedShotId);
  const chapters = useProjectStore((s) => s.chapters);
  const canvasNodes = useProjectStore((s) => s.canvasNodes);
  const updateShot = useProjectStore((s) => s.updateShot);
  const setRightPanel = useProjectStore((s) => s.setRightPanel);

  const shot = findShot(chapters, canvasNodes, selectedShotId);

  // ── local editable state ──
  const [description, setDescription] = useState('');
  const [prompt, setPrompt] = useState('');
  const [dialogue, setDialogue] = useState('');
  const [cameraAngle, setCameraAngle] = useState('');
  const [notes, setNotes] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Refs to previous shot so we can compare — avoids exhaustive-dep issues
  const shotRef = useRef(shot);
  shotRef.current = shot;

  // Re-initialize local state when the selected shot changes
  useEffect(() => {
    if (shot) {
      setDescription(shot.description ?? '');
      setPrompt(shot.prompt ?? '');
      setDialogue(shot.dialogue ?? '');
      setCameraAngle(shot.cameraAngle ?? '');
      setNotes(shot.notes ?? '');
    } else {
      setDescription('');
      setPrompt('');
      setDialogue('');
      setCameraAngle('');
      setNotes('');
    }
    setDirty(false);
    setSaveSuccess(false);
  }, [selectedShotId]);

  // Track dirty via manual comparison to store values on each render
  useEffect(() => {
    if (!shotRef.current) return;
    const s = shotRef.current;
    const isDirty =
      description !== (s.description ?? '') ||
      prompt !== (s.prompt ?? '') ||
      dialogue !== (s.dialogue ?? '') ||
      cameraAngle !== (s.cameraAngle ?? '') ||
      notes !== (s.notes ?? '');
    setDirty(isDirty);
    // Clear success feedback when user edits again
    if (isDirty) setSaveSuccess(false);
  }, [description, prompt, dialogue, cameraAngle, notes]);

  // ── save handler ──
  const handleSave = useCallback(async () => {
    if (!shotRef.current || !dirty) return;
    setSaving(true);
    setSaveSuccess(false);

    const updates: Record<string, string> = {};
    if (description !== (shotRef.current.description ?? '')) updates.description = description;
    if (prompt !== (shotRef.current.prompt ?? '')) updates.prompt = prompt;
    if (dialogue !== (shotRef.current.dialogue ?? '')) updates.dialogue = dialogue;
    if (cameraAngle !== (shotRef.current.cameraAngle ?? '')) updates.cameraAngle = cameraAngle;
    if (notes !== (shotRef.current.notes ?? '')) updates.notes = notes;

    // Optimistic local update
    updateShot(shotRef.current.id, updates);

    // Persist to backend
    try {
      const res = await api.updateShot(shotRef.current.id, updates);
      if (res.code !== 0) {
        console.warn('保存到后端失败:', res.message);
      } else {
        setSaveSuccess(true);
      }
    } catch (err) {
      console.warn('保存到后端异常:', err);
    }

    setSaving(false);
    setDirty(false);
  }, [dirty, description, prompt, dialogue, cameraAngle, notes, updateShot]);

  // ── placeholder when no shot selected ──
  if (!shot) {
    return (
      <div className="flex-1 flex items-center justify-center text-xs text-[var(--color-workspace-secondary)]">
        <p>未选中镜头</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-[var(--color-workspace-panel)] rounded-[var(--r-md)] overflow-hidden">
      {/* scrollable content */}
      <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-5">
        {/* shot header */}
        <div className="flex items-center gap-2 text-xs font-medium">
          镜头 {shot.shotIndex + 1}
          <StatusChip status={shot.status} />
        </div>

        {/* image preview */}
        <div
          className="w-full aspect-[9/16] max-w-[220px] rounded-[var(--r-sm)] border border-[var(--color-workspace-border)] flex items-center justify-center relative overflow-hidden self-center"
          style={{
            background: shot.imageUrl
              ? undefined
              : 'var(--color-shot-placeholder)',
          }}
        >
          {shot.imageUrl ? (
            <img
              src={shot.imageUrl}
              alt={shot.description}
              className="w-full h-full object-contain"
            />
          ) : (
            <>
              <div className="w-10 h-10 bg-[var(--color-media-control-bg)] rounded-[var(--r-full)] flex items-center justify-center backdrop-blur">
                <svg viewBox="0 0 24 24" className="w-4 h-4 fill-[var(--color-media-text-primary)] ml-0.5">
                  <polygon points="5 3 19 12 5 21 5 3" />
                </svg>
              </div>
              <div className="absolute bottom-2.5 right-2.5">
                <svg viewBox="0 0 24 24" className="w-4 h-4 fill-[var(--color-media-text-primary)]">
                  <circle cx="12" cy="12" r="1" />
                  <circle cx="12" cy="5" r="1" />
                  <circle cx="12" cy="19" r="1" />
                </svg>
              </div>
            </>
          )}
        </div>

        {/* editable fields */}
        <div className="flex flex-col gap-3.5 border-t border-[var(--color-workspace-border)] pt-4">
          <FieldRow label="画面描述" value={description} onChange={setDescription} multiline />
          <FieldRow label="Prompt" value={prompt} onChange={setPrompt} multiline />
          <FieldRow label="对白" value={dialogue} onChange={setDialogue} multiline />

          <SelectRow
            label="镜头角度"
            value={cameraAngle}
            onChange={setCameraAngle}
            options={CAMERA_ANGLES}
          />

          <FieldRow label="备注" value={notes} onChange={setNotes} multiline />
        </div>

        {/* bottom spacer */}
        <div className="h-4 shrink-0" />
      </div>

      {/* footer / save bar */}
      <div className="px-5 py-4 border-t border-[var(--color-workspace-border)] bg-[var(--color-workspace-panel)] rounded-b-[var(--r-md)] shrink-0">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setRightPanel('chat')}
            className="px-3.5 py-1.5 border border-[var(--color-workspace-border)] rounded-[var(--r-full)] bg-transparent text-[var(--color-workspace-secondary)] text-xs transition hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-workspace-secondary)] hover:border-[var(--color-workspace-secondary)]"
          >
            返回对话
          </button>

          <div className="flex items-center gap-2">
            {saveSuccess && (
              <span className="text-xs text-[var(--color-success)] font-medium">已保存</span>
            )}
            <button
              type="button"
              onClick={handleSave}
              disabled={!dirty || saving}
              className="px-4 py-1.5 rounded-[var(--r-full)] text-xs font-medium transition disabled:opacity-40 disabled:cursor-not-allowed bg-[var(--color-workspace-active)] text-[var(--color-accent-contrast)] hover:opacity-90"
            >
              {saving ? '保存中...' : dirty ? '保存修改' : '已保存'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
