import { useEffect, useCallback, useState } from 'react';
import {
  formatShortcutLabel,
  getShortcutKey,
  normalizeShortcutKey,
  SHORTCUT_DEFINITIONS,
  type ShortcutId,
} from '../../lib/appPreferences';

export interface KeyboardShortcutGroup {
  group: string;
  shortcuts: { key: string; description: string }[];
}

function getDefaultShortcutGroups(): KeyboardShortcutGroup[] {
  return SHORTCUT_DEFINITIONS.reduce<KeyboardShortcutGroup[]>((groups, shortcut) => {
    const group = groups.find((item) => item.group === shortcut.group);
    const item = {
      key: getShortcutKey(shortcut.id),
      description: shortcut.description,
    };
    if (group) group.shortcuts.push(item);
    else groups.push({ group: shortcut.group, shortcuts: [item] });
    return groups;
  }, []);
}

export function useKeyboardShortcuts(handlers: Record<string, () => void>): void {
  const [preferenceVersion, setPreferenceVersion] = useState(0);
  useEffect(() => {
    const refresh = () => setPreferenceVersion((value) => value + 1);
    window.addEventListener('app-preferences:changed', refresh);
    return () => window.removeEventListener('app-preferences:changed', refresh);
  }, []);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const combo = normalizeShortcutKey(e);
      for (const [action, handler] of Object.entries(handlers)) {
        const configuredKey = SHORTCUT_DEFINITIONS.some((shortcut) => shortcut.id === action)
          ? getShortcutKey(action as ShortcutId)
          : action;
        if (configuredKey === combo) {
          e.preventDefault();
          handler();
          return;
        }
      }
    },
    [handlers, preferenceVersion],
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleKeyDown]);
}

interface KeyboardShortcutsModalProps {
  shortcutGroups?: KeyboardShortcutGroup[];
  onClose: () => void;
}

function KeyboardShortcutsModal({
  shortcutGroups,
  onClose,
}: KeyboardShortcutsModalProps) {
  const resolvedShortcutGroups = shortcutGroups ?? getDefaultShortcutGroups();
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{
        backgroundColor: 'var(--color-overlay)',
        backdropFilter: 'blur(4px)',
      }}
      onClick={handleBackdropClick}
    >
      <div
        className="w-full max-w-lg rounded-[var(--r-sm)] border border-[var(--color-border-default)] p-6 shadow-2xl"
        style={{
          backgroundColor: 'var(--color-bg-elevated)',
          color: 'var(--color-text-primary)',
        }}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold" style={{ color: 'var(--color-text-primary)' }}>
            键盘快捷键
          </h2>
          <button
            onClick={onClose}
            className="rounded-[var(--r-sm)] px-2 py-1 text-base transition-colors hover:bg-[var(--color-bg-hover)]"
            style={{ color: 'var(--color-text-secondary)' }}
          >
            ESC
          </button>
        </div>

        <div className="space-y-5">
          {resolvedShortcutGroups.map((group) => (
            <div key={group.group}>
              <h3
                className="mb-2 text-xs font-medium uppercase tracking-wider"
                style={{ color: 'var(--color-text-secondary)' }}
              >
                {group.group}
              </h3>
              <div className="space-y-1.5">
                {group.shortcuts.map((shortcut) => (
                  <div
                    key={shortcut.key}
                    className="flex items-center justify-between rounded-[var(--r-sm)] px-2 py-1.5"
                    style={{ backgroundColor: 'var(--color-accent-muted)' }}
                  >
                    <span className="text-base" style={{ color: 'var(--color-text-primary)' }}>
                      {shortcut.description}
                    </span>
                    <div className="flex items-center gap-1">
                      {shortcut.key.split(' / ').map((keyCombo, idx) => (
                        <span key={idx} className="flex items-center gap-0.5">
                          {idx > 0 && (
                            <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                              /
                            </span>
                          )}
                          {formatShortcutLabel(keyCombo).split('  ').map((part, partIdx) => (
                            <kbd
                              key={partIdx}
                              className="inline-flex min-w-[1.5rem] items-center justify-center rounded-[var(--r-sm)] border px-1.5 py-0.5 text-xs font-mono"
                              style={{
                                backgroundColor: 'var(--color-bg-hover)',
                                borderColor: 'var(--color-border-default)',
                                color: 'var(--color-text-primary)',
                                boxShadow: 'var(--shadow-xs)',
                              }}
                            >
                              {part}
                            </kbd>
                          ))}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div
          className="mt-5 border-t pt-3 text-center text-xs"
          style={{ borderColor: 'var(--color-border-default)', color: 'var(--color-text-muted)' }}
        >
          按 <kbd
            className="inline-flex min-w-[1.25rem] items-center justify-center rounded-[var(--r-sm)] border px-1 py-0.5 font-mono"
            style={{
              backgroundColor: 'var(--color-bg-hover)',
              borderColor: 'var(--color-border-default)',
              color: 'var(--color-text-primary)',
              boxShadow: 'var(--shadow-xs)',
            }}
          >?</kbd> 随时打开此面板
        </div>
      </div>
    </div>
  );
}

export function useKeyboardShortcutsToggle(): [boolean, () => void] {
  const [isOpen, setIsOpen] = useState(false);

  const toggle = useCallback(() => {
    setIsOpen((prev) => !prev);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (normalizeShortcutKey(e) === getShortcutKey('show-shortcuts')) {
        const target = e.target as HTMLElement;
        const isInput =
          target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable;
        if (!isInput) {
          e.preventDefault();
          toggle();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggle]);

  return [isOpen, toggle];
}

export default KeyboardShortcutsModal;
export { KeyboardShortcutsModal };
