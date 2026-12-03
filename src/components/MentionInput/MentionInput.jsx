import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import MentionEditor from '../MentionEditor/MentionEditor';
import MentionMenu, {
  buildMentionReferences,
  filterMentionReferences,
  getMentionCategories,
  getMentionTrigger,
} from '../../huixing/components/chat/MentionMenu';
import { useProjectStore } from '../../huixing/store/useProjectStore';
import './MentionInput.css';

function getTextareaSelection(element) {
  return Number.isFinite(element?.selectionStart)
    ? element.selectionStart
    : String(element?.value || '').length;
}

function setTextareaSelection(element, offset) {
  if (!element) return;
  element.focus();
  element.setSelectionRange(offset, offset);
}

function getMentionAsset(reference) {
  return {
    id: reference.id,
    key: reference.token,
    name: reference.label,
    title: reference.alias,
    src: reference.thumbnailUrl,
    url: reference.url,
    type: reference.category,
  };
}

const MentionInput = forwardRef(function MentionInput({
  value = '',
  onChange,
  references,
  mode = 'textarea',
  className = '',
  referenceAssets = [],
  imageAssets = [],
  resolveMention,
  onKeyDown,
  onClick,
  onKeyUp,
  disabled = false,
  ...props
}, forwardedRef) {
  const textareaRef = useRef(null);
  const editorRef = useRef(null);
  const menuRef = useRef(null);
  const [mentionSearch, setMentionSearch] = useState(null);
  const [mentionCategory, setMentionCategory] = useState(null);
  const [mentionIndex, setMentionIndex] = useState(0);

  const canvasNodes = useProjectStore(state => state.canvasNodes);
  const projectAssets = useProjectStore(state => state.assets);
  const project = useProjectStore(state => state.project);
  const projectReferences = useMemo(
    () => buildMentionReferences({
      canvasNodes: canvasNodes || [],
      assets: projectAssets || [],
      project,
    }),
    [canvasNodes, projectAssets, project],
  );
  const mentionReferences = references ?? projectReferences;
  const mentionCandidates = useMemo(
    () => mentionSearch === null || mentionCategory === null
      ? []
      : filterMentionReferences(mentionReferences, mentionSearch, mentionCategory),
    [mentionCategory, mentionReferences, mentionSearch],
  );
  const mentionCategories = useMemo(
    () => mentionSearch === null
      ? []
      : getMentionCategories(mentionReferences, mentionSearch),
    [mentionReferences, mentionSearch],
  );

  const getSelectionOffset = useCallback(() => (
    mode === 'editor'
      ? editorRef.current?.getSelectionOffset?.() ?? String(value || '').length
      : getTextareaSelection(textareaRef.current)
  ), [mode, value]);

  const updateMentionTrigger = useCallback((nextValue, cursorPos) => {
    const trigger = getMentionTrigger(nextValue, cursorPos);
    if (!trigger) {
      setMentionSearch(null);
      setMentionCategory(null);
      setMentionIndex(0);
      return;
    }
    setMentionSearch(trigger.query);
    setMentionCategory(null);
    setMentionIndex(0);
  }, []);

  const emitValue = useCallback((nextValue, event) => {
    onChange?.(nextValue, event);
    updateMentionTrigger(nextValue, event?.target?.selectionStart ?? nextValue.length);
  }, [onChange, updateMentionTrigger]);

  const insertMention = useCallback((reference) => {
    const currentValue = String(value || '');
    const cursorPos = getSelectionOffset();
    const trigger = getMentionTrigger(currentValue, cursorPos);
    if (!trigger) return;

    const token = `${reference.token} `;
    const nextValue = currentValue.slice(0, trigger.start)
      + token
      + currentValue.slice(trigger.end);
    const nextCaret = trigger.start + token.length;
    const nextEvent = {
      target: { value: nextValue, selectionStart: nextCaret },
      currentTarget: { value: nextValue, selectionStart: nextCaret },
      type: 'change',
    };

    emitValue(nextValue, nextEvent);
    setMentionSearch(null);
    setMentionCategory(null);
    setMentionIndex(0);
    requestAnimationFrame(() => {
      if (mode === 'editor') {
        editorRef.current?.focus?.();
        editorRef.current?.setSelectionOffset?.(nextCaret);
      } else {
        setTextareaSelection(textareaRef.current, nextCaret);
      }
    });
  }, [emitValue, getSelectionOffset, mode, value]);

  const selectMentionCategory = useCallback((category) => {
    setMentionCategory(category);
    setMentionSearch('');
    setMentionIndex(0);
  }, []);

  const handleKeyDown = useCallback((event) => {
    if (!(event.nativeEvent?.isComposing || event.keyCode === 229) && mentionSearch !== null) {
      const itemCount = mentionCategory === null
        ? mentionCategories.length
        : mentionCandidates.length;
      if (event.key === 'ArrowDown' && itemCount > 0) {
        event.preventDefault();
        setMentionIndex(index => Math.min(index + 1, itemCount - 1));
        return;
      }
      if (event.key === 'ArrowUp' && itemCount > 0) {
        event.preventDefault();
        setMentionIndex(index => Math.max(index - 1, 0));
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        if (mentionCategory === null && mentionCategories.length > 0) {
          event.preventDefault();
          selectMentionCategory(mentionCategories[mentionIndex].key);
          return;
        }
        if (mentionCandidates.length > 0) {
          event.preventDefault();
          insertMention(mentionCandidates[mentionIndex]);
          return;
        }
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        if (mentionCategory !== null) {
          setMentionCategory(null);
          setMentionIndex(0);
        } else {
          setMentionSearch(null);
        }
        return;
      }
    }
    onKeyDown?.(event);
  }, [
    insertMention,
    mentionCandidates,
    mentionCategories,
    mentionCategory,
    mentionIndex,
    mentionSearch,
    onKeyDown,
    selectMentionCategory,
  ]);

  const handleTextareaChange = useCallback((event) => {
    emitValue(event.target.value, event);
  }, [emitValue]);

  const handleEditorChange = useCallback((nextValue, event) => {
    emitValue(nextValue, {
      ...event,
      target: {
        ...(event?.target || {}),
        value: nextValue,
        selectionStart: editorRef.current?.getSelectionOffset?.() ?? nextValue.length,
      },
    });
  }, [emitValue]);

  const handleClick = useCallback((event) => {
    updateMentionTrigger(String(value || ''), getSelectionOffset());
    onClick?.(event);
  }, [getSelectionOffset, onClick, updateMentionTrigger, value]);

  const handleKeyUp = useCallback((event) => {
    updateMentionTrigger(String(value || ''), getSelectionOffset());
    onKeyUp?.(event);
  }, [getSelectionOffset, onKeyUp, updateMentionTrigger, value]);

  useImperativeHandle(forwardedRef, () => ({
    focus: () => (mode === 'editor' ? editorRef.current?.focus?.() : textareaRef.current?.focus()),
    select: () => {
      if (mode === 'editor') editorRef.current?.select?.();
      else textareaRef.current?.select?.();
    },
    getElement: () => mode === 'editor' ? editorRef.current?.getElement?.() : textareaRef.current,
    getText: () => String(value || ''),
    getSelectionOffset,
    setSelectionOffset: offset => {
      if (mode === 'editor') editorRef.current?.setSelectionOffset?.(offset);
      else setTextareaSelection(textareaRef.current, offset);
    },
    replaceTextRange: (start, end, nextValue) => {
      const currentValue = String(value || '');
      const nextText = currentValue.slice(0, start) + nextValue + currentValue.slice(end);
      emitValue(nextText, {
        target: { value: nextText, selectionStart: start + String(nextValue).length },
        currentTarget: { value: nextText, selectionStart: start + String(nextValue).length },
        type: 'change',
      });
    },
  }), [emitValue, getSelectionOffset, mode, value]);

  const resolvedMention = resolveMention || (mentionName => {
    const reference = mentionReferences.find(candidate => (
      [candidate.token, ...(candidate.legacyTokens || [])]
        .filter(Boolean)
        .includes(mentionName)
    ));
    return reference ? { asset: getMentionAsset(reference) } : {};
  });

  return (
    <div className="mention-input-shell">
      {mode === 'editor' ? (
        <MentionEditor
          {...props}
          ref={editorRef}
          className={className}
          value={value}
          onChange={handleEditorChange}
          onKeyDown={handleKeyDown}
          onClick={handleClick}
          onKeyUp={handleKeyUp}
          referenceAssets={referenceAssets}
          imageAssets={imageAssets}
          resolveMention={resolvedMention}
          disabled={disabled}
        />
      ) : (
        <textarea
          {...props}
          ref={textareaRef}
          className={className}
          value={value}
          onChange={handleTextareaChange}
          onKeyDown={handleKeyDown}
          onClick={handleClick}
          onKeyUp={handleKeyUp}
          disabled={disabled}
        />
      )}
      <MentionMenu
        menuRef={menuRef}
        open={mentionSearch !== null}
        references={mentionCandidates}
        categories={mentionCategories}
        selectedCategory={mentionCategory}
        activeIndex={mentionIndex}
        onSelect={insertMention}
        onSelectCategory={selectMentionCategory}
        onBack={() => {
          setMentionCategory(null);
          setMentionIndex(0);
        }}
        onHover={setMentionIndex}
      />
    </div>
  );
});

export default MentionInput;
