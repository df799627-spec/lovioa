import { useCallback, useEffect, useRef, useState } from 'react';
import type { TextNodeData } from '../../types';

// ============================================================
// Preset colors for the color picker
// ============================================================
const PRESET_COLORS = [
  '#ffffff', 'var(--color-accent)', 'var(--color-text-secondary)', 'var(--color-text-tertiary)',
  '#666666', '#444444', '#888888', '#a0a0a0',
] as const;

const FONT_SIZES = [12, 14, 16, 18, 20, 24] as const;

// ============================================================
// Toolbar position (above the selection, centered)
// ============================================================
interface ToolbarPosition {
  top: number;
  left: number;
}

// ============================================================
// Props
// ============================================================
interface TextFormatToolbarProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  data: TextNodeData;
  onFormatChange: (updates: Partial<Pick<TextNodeData, 'fontWeight' | 'fontStyle' | 'textDecoration' | 'fontSize' | 'color'>>) => void;
}

// ============================================================
// Component
// ============================================================
export default function TextFormatToolbar({
  containerRef,
  data,
  onFormatChange,
}: TextFormatToolbarProps) {
  const [visible, setVisible] = useState(false);
  const [position, setPosition] = useState<ToolbarPosition>({ top: 0, left: 0 });
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [showFontSizePicker, setShowFontSizePicker] = useState(false);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ----------------------------------------------------------
  // Calculate toolbar position from the current selection
  // ----------------------------------------------------------
  const updatePosition = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) {
      setVisible(false);
      return;
    }

    const range = sel.getRangeAt(0);
    const container = containerRef.current;
    if (!container) return;

    // Only show if the selection is inside our container
    if (!container.contains(range.commonAncestorContainer)) {
      setVisible(false);
      return;
    }

    const rect = range.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();

    // Position above the selection, centered
    const top = rect.top - containerRect.top - 40; // 40px above selection
    const left = rect.left - containerRect.left + rect.width / 2;

    setPosition({ top: Math.max(top, -4), left });
    setVisible(true);
  }, [containerRef]);

  // ----------------------------------------------------------
  // Listen for selection changes inside the container
  // ----------------------------------------------------------
  useEffect(() => {
    const handleSelectionChange = () => {
      // Debounce: clear any pending hide, then check position
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      updatePosition();
    };

    document.addEventListener('selectionchange', handleSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', handleSelectionChange);
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
      }
    };
  }, [updatePosition]);

  // ----------------------------------------------------------
  // Hide on mouse down outside toolbar (blur-like behavior)
  // ----------------------------------------------------------
  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        // Small delay to allow selection to settle
        hideTimerRef.current = setTimeout(() => {
          setVisible(false);
          setShowColorPicker(false);
          setShowFontSizePicker(false);
        }, 150);
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, []);

  // ----------------------------------------------------------
  // Toggle handlers
  // ----------------------------------------------------------
  const toggleBold = useCallback(() => {
    const next = data.fontWeight === 700 ? 400 : 700;
    onFormatChange({ fontWeight: next });
  }, [data.fontWeight, onFormatChange]);

  const toggleItalic = useCallback(() => {
    const next: 'normal' | 'italic' = data.fontStyle === 'italic' ? 'normal' : 'italic';
    onFormatChange({ fontStyle: next });
  }, [data.fontStyle, onFormatChange]);

  const toggleUnderline = useCallback(() => {
    const next: 'none' | 'underline' = data.textDecoration === 'underline' ? 'none' : 'underline';
    onFormatChange({ textDecoration: next });
  }, [data.textDecoration, onFormatChange]);

  const setFontSize = useCallback(
    (size: number) => {
      onFormatChange({ fontSize: size });
      setShowFontSizePicker(false);
    },
    [onFormatChange],
  );

  const setColor = useCallback(
    (color: string) => {
      onFormatChange({ color });
      setShowColorPicker(false);
    },
    [onFormatChange],
  );

  // ----------------------------------------------------------
  // Prevent toolbar interactions from stealing focus/selection
  // ----------------------------------------------------------
  const handleToolbarMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault(); // prevent focus loss / selection collapse
  }, []);

  if (!visible) return null;

  // ----------------------------------------------------------
  // Render
  // ----------------------------------------------------------
  return (
    <div
      ref={toolbarRef}
      className="absolute z-50 flex items-center gap-0.5 px-1.5 py-1 rounded-[var(--r-sm)] bg-[var(--color-bg-elevated)] border border-[var(--color-workspace-border)] shadow-xl"
      style={{
        top: position.top,
        left: position.left,
        transform: 'translateX(-50%)',
      }}
      onMouseDown={handleToolbarMouseDown}
    >
      {/* Bold */}
      <button
        onClick={toggleBold}
        className={`w-7 h-7 flex items-center justify-center rounded-[var(--r-sm)] text-xs font-bold transition ${
          data.fontWeight === 700
            ? 'bg-[var(--color-accent)] text-[var(--color-accent-contrast)]'
            : 'text-[var(--color-workspace-secondary)] hover:bg-[var(--color-workspace-hover)]'
        }`}
        title="加粗"
      >
        B
      </button>

      {/* Italic */}
      <button
        onClick={toggleItalic}
        className={`w-7 h-7 flex items-center justify-center rounded-[var(--r-sm)] text-xs italic transition ${
          data.fontStyle === 'italic'
            ? 'bg-[var(--color-accent)] text-[var(--color-accent-contrast)]'
            : 'text-[var(--color-workspace-secondary)] hover:bg-[var(--color-workspace-hover)]'
        }`}
        title="斜体"
      >
        I
      </button>

      {/* Underline */}
      <button
        onClick={toggleUnderline}
        className={`w-7 h-7 flex items-center justify-center rounded-[var(--r-sm)] text-xs underline transition ${
          data.textDecoration === 'underline'
            ? 'bg-[var(--color-accent)] text-[var(--color-accent-contrast)]'
            : 'text-[var(--color-workspace-secondary)] hover:bg-[var(--color-workspace-hover)]'
        }`}
        title="下划线"
      >
        U
      </button>

      {/* Divider */}
      <div className="w-px h-5 bg-[var(--color-workspace-border)] mx-0.5" />

      {/* Font size */}
      <div className="relative">
        <button
          onClick={() => {
            setShowFontSizePicker((v) => !v);
            setShowColorPicker(false);
          }}
          className="h-7 px-1.5 flex items-center justify-center rounded-[var(--r-sm)] text-xs text-[var(--color-workspace-secondary)] hover:bg-[var(--color-workspace-hover)] transition min-w-[32px]"
          title="字号"
        >
          {data.fontSize}
        </button>
        {showFontSizePicker && (
          <div className="absolute top-full left-1/2 -translate-x-1/2 mt-1 py-1 rounded-[var(--r-sm)] bg-[var(--color-bg-elevated)] border border-[var(--color-workspace-border)] shadow-xl">
            {FONT_SIZES.map((size) => (
              <button
                key={size}
                onClick={() => setFontSize(size)}
                className={`block w-full px-3 py-1 text-xs text-left transition ${
                  data.fontSize === size
                    ? 'bg-[var(--color-accent)] text-[var(--color-accent-contrast)]'
                    : 'text-[var(--color-workspace-secondary)] hover:bg-[var(--color-workspace-hover)]'
                }`}
              >
                {size}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Divider */}
      <div className="w-px h-5 bg-[var(--color-workspace-border)] mx-0.5" />

      {/* Color picker */}
      <div className="relative">
        <button
          onClick={() => {
            setShowColorPicker((v) => !v);
            setShowFontSizePicker(false);
          }}
          className="w-7 h-7 flex items-center justify-center rounded-[var(--r-sm)] transition hover:bg-[var(--color-workspace-hover)]"
          title="颜色"
        >
          <span
            className="w-4 h-4 rounded-[var(--r-full)] border border-[var(--color-accent-border)]"
            style={{ backgroundColor: data.color ?? 'var(--color-accent)' }}
          />
        </button>
        {showColorPicker && (
          <div className="absolute top-full left-1/2 -translate-x-1/2 mt-1 p-1.5 rounded-[var(--r-sm)] bg-[var(--color-bg-elevated)] border border-[var(--color-workspace-border)] shadow-xl">
            <div className="grid grid-cols-4 gap-1">
              {PRESET_COLORS.map((c) => (
                <button
                  key={c}
                  onClick={() => setColor(c)}
                  className={`w-5 h-5 rounded-[var(--r-full)] border-2 transition ${
                    (data.color ?? 'var(--color-accent)') === c
                      ? 'border-[var(--color-accent)] scale-110'
                      : 'border-transparent hover:border-[var(--color-accent-border)]'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
