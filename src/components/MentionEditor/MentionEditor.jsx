import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from 'react';
import {
  findReferenceAssetByMention,
  normalizeReferenceMentionName,
} from '../../utils/mentionTokens';
import './MentionEditor.css';

const MENTION_PATTERN = /(^|[\s（(《【「,，。.、;；!！?？\u3400-\u9fff])(@asset\[[^\]\s]+\]|@[^\s@，。！？,.;；：（）[\]【】<>"]+)/gu;

function escapeHtml(value) {
  return String(value || '')
    .replace(/[&<>"']/g, character => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[character]))
    .replace(/\r\n?/g, '\n')
    .replace(/\n/g, '<br>');
}

function assetImage(asset) {
  return asset?.src || asset?.imageUrl || asset?.url || asset?.thumbnailUrl || '';
}

function findMentionImage(mentionName, imageAssets = [], referenceAsset) {
  const referenceId = String(referenceAsset?.id || '').trim();
  if (referenceId) {
    const byReferenceId = imageAssets.find(image => (
      String(image?.referenceAssetId || '').trim() === referenceId
      || (Array.isArray(image?.referenceAssetIds)
        && image.referenceAssetIds.some(id => String(id).trim() === referenceId))
    ));
    if (byReferenceId) return byReferenceId;
  }

  const normalizedName = normalizeReferenceMentionName(mentionName);
  if (!normalizedName) return null;
  return imageAssets.find(image => (
    [image?.name, image?.title]
      .map(normalizeReferenceMentionName)
      .filter(Boolean)
      .some(alias => alias === normalizedName)
  )) || null;
}

function mentionDisplayName(mentionName, referenceAsset) {
  const rawKey = String(mentionName || '')
    .replace(/^@asset\[/i, '')
    .replace(/^@asset:/i, '')
    .replace(/^@/, '')
    .replace(/\]$/, '');
  const fallbackName = rawKey.includes(':')
    ? rawKey.slice(rawKey.indexOf(':') + 1)
    : rawKey;
  return String(referenceAsset?.name || referenceAsset?.title || fallbackName).trim();
}

function renderMentionHtml(value, {
  referenceAssets = [],
  imageAssets = [],
  resolveMention,
} = {}) {
  const text = String(value || '');
  const parts = [];
  let lastIndex = 0;
  let match;
  MENTION_PATTERN.lastIndex = 0;

  while ((match = MENTION_PATTERN.exec(text)) !== null) {
    const prefix = match[1];
    const mentionText = match[2];
    if (match.index > lastIndex) parts.push(escapeHtml(text.slice(lastIndex, match.index)));
    if (prefix) parts.push(escapeHtml(prefix));

    const resolved = resolveMention?.(mentionText) || {};
    const referenceAsset = resolved.asset
      || findReferenceAssetByMention(mentionText, referenceAssets);
    const image = resolved.image
      || findMentionImage(mentionText, imageAssets, referenceAsset);
    const displayName = mentionDisplayName(mentionText, referenceAsset);
    const imageUrl = assetImage(image) || assetImage(referenceAsset);
    const imageMarkup = imageUrl
      ? `<img src="${escapeHtml(imageUrl)}" alt="" />`
      : `<span class="mention-editor__chip-placeholder">${escapeHtml(displayName.slice(0, 1) || '?')}</span>`;

    parts.push(
      `<a class="mention-editor__chip" href="#asset-reference" data-mention="${escapeHtml(mentionText)}" contenteditable="false" role="link" tabindex="0" aria-label="${escapeHtml(`引用 ${displayName}`)}" title="${escapeHtml(mentionText)}"><span class="mention-editor__chip-thumb">${imageMarkup}</span><span class="mention-editor__chip-label">@${escapeHtml(displayName)}</span></a>`,
    );
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) parts.push(escapeHtml(text.slice(lastIndex)));
  return parts.join('');
}

function getNodeTextLength(node) {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue.length;
  if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'BR') return 1;
  if (node.nodeType === Node.ELEMENT_NODE && node.dataset?.mention) {
    return node.dataset.mention.length;
  }
  return [...node.childNodes].reduce((total, child) => total + getNodeTextLength(child), 0);
}

function getSelectionPoint(root, offset) {
  let remaining = Math.max(0, Number(offset) || 0);

  const findPoint = parent => {
    for (const child of parent.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const length = child.nodeValue.length;
        if (remaining <= length) return { node: child, offset: remaining };
        remaining -= length;
        continue;
      }
      if (child.nodeType === Node.ELEMENT_NODE && child.tagName === 'BR') {
        if (remaining <= 1) {
          return remaining === 0
            ? { node: parent, offset: [...parent.childNodes].indexOf(child) }
            : { node: parent, offset: [...parent.childNodes].indexOf(child) + 1 };
        }
        remaining -= 1;
        continue;
      }
      if (child.nodeType === Node.ELEMENT_NODE && child.dataset?.mention) {
        const length = child.dataset.mention.length;
        if (remaining <= length) {
          const index = [...parent.childNodes].indexOf(child);
          return remaining === 0
            ? { node: parent, offset: index }
            : { node: parent, offset: index + 1 };
        }
        remaining -= length;
        continue;
      }
      const point = findPoint(child);
      if (point) return point;
    }
    return null;
  };

  return findPoint(root) || { node: root, offset: root.childNodes.length };
}

function getEditableText(root) {
  return [...root.childNodes].map(child => {
    if (child.nodeType === Node.ELEMENT_NODE && child.tagName === 'BR') return '\n';
    if (child.nodeType === Node.TEXT_NODE) return child.nodeValue;
    if (child.nodeType === Node.ELEMENT_NODE && child.dataset?.mention) return child.dataset.mention;
    return getEditableText(child);
  }).join('');
}

function getSelectionOffset(root) {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !root.contains(selection.anchorNode)) {
    return getEditableText(root).length;
  }

  let total = selection.anchorNode.nodeType === Node.TEXT_NODE
    ? selection.anchorOffset
    : [...selection.anchorNode.childNodes]
      .slice(0, selection.anchorOffset)
      .reduce((sum, child) => sum + getNodeTextLength(child), 0);
  let current = selection.anchorNode;

  while (current && current !== root) {
    let sibling = current.previousSibling;
    while (sibling) {
      total += getNodeTextLength(sibling);
      sibling = sibling.previousSibling;
    }
    current = current.parentNode;
  }
  return total;
}

function setSelectionOffset(root, offset) {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  const point = getSelectionPoint(root, offset);
  range.setStart(point.node, point.offset);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

function setSelectionRange(root, start, end) {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  const startPoint = getSelectionPoint(root, start);
  const endPoint = getSelectionPoint(root, end);
  range.setStart(startPoint.node, startPoint.offset);
  range.setEnd(endPoint.node, endPoint.offset);
  selection.removeAllRanges();
  selection.addRange(range);
}

function selectContents(root) {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(root);
  selection.removeAllRanges();
  selection.addRange(range);
}

function insertText(root, value) {
  const selection = window.getSelection();
  if (!selection?.rangeCount) {
    root.focus();
    setSelectionOffset(root, getEditableText(root).length);
  }
  const nextSelection = window.getSelection();
  if (!nextSelection?.rangeCount) return;
  const range = nextSelection.getRangeAt(0);
  range.deleteContents();
  const fragment = document.createDocumentFragment();
  String(value).split('\n').forEach((line, index, lines) => {
    if (index > 0) fragment.appendChild(document.createElement('br'));
    fragment.appendChild(document.createTextNode(line));
    if (index === lines.length - 1) return;
  });
  range.insertNode(fragment);
  range.collapse(false);
  root.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
}

function replaceTextRange(root, start, end, value) {
  root.focus();
  setSelectionRange(root, start, end);
  insertText(root, value);
}

const MentionEditor = forwardRef(function MentionEditor({
  value = '',
  onChange,
  onKeyDown,
  onPaste,
  onClick,
  onMouseDown,
  onBlur,
  onFocus,
  placeholder = '',
  className = '',
  referenceAssets = [],
  imageAssets = [],
  resolveMention,
  disabled = false,
  ...props
}, forwardedRef) {
  const elementRef = useRef(null);
  const selectionRef = useRef(null);
  const composingRef = useRef(false);

  useImperativeHandle(forwardedRef, () => ({
    focus: () => elementRef.current?.focus(),
    select: () => elementRef.current && selectContents(elementRef.current),
    getElement: () => elementRef.current,
    getText: () => elementRef.current ? getEditableText(elementRef.current) : '',
    getSelectionOffset: () => elementRef.current ? getSelectionOffset(elementRef.current) : 0,
    setSelectionOffset: offset => {
      if (elementRef.current) setSelectionOffset(elementRef.current, offset);
    },
    replaceTextRange: (start, end, value) => {
      if (elementRef.current) replaceTextRange(elementRef.current, start, end, value);
    },
  }), []);

  const html = renderMentionHtml(value, {
    referenceAssets,
    imageAssets,
    resolveMention,
  });

  useLayoutEffect(() => {
    const element = elementRef.current;
    if (!element || element.innerHTML === html) return;
    element.innerHTML = html;
    if (document.activeElement === element && selectionRef.current !== null) {
      setSelectionOffset(element, selectionRef.current);
    }
    selectionRef.current = null;
  }, [html]);

  const handleInput = event => {
    const element = event.currentTarget;
    if (composingRef.current) {
      selectionRef.current = getSelectionOffset(element);
      return;
    }
    const nextValue = getEditableText(element);
    selectionRef.current = getSelectionOffset(element);
    const nextHtml = renderMentionHtml(nextValue, {
      referenceAssets,
      imageAssets,
      resolveMention,
    });
    if (element.innerHTML !== nextHtml) element.innerHTML = nextHtml;
    if (document.activeElement === element) setSelectionOffset(element, selectionRef.current);
    onChange?.(nextValue, event);
  };

  const handleKeyDown = event => {
    if (!(event.nativeEvent?.isComposing || event.keyCode === 229)) {
      onKeyDown?.(event);
      if (!event.defaultPrevented && event.key === 'Enter') {
        event.preventDefault();
        insertText(event.currentTarget, '\n');
      }
    } else {
      onKeyDown?.(event);
    }
  };

  const handlePaste = event => {
    onPaste?.(event);
    if (event.defaultPrevented) return;
    const pastedText = event.clipboardData?.getData('text/plain');
    if (!pastedText) return;
    event.preventDefault();
    insertText(event.currentTarget, pastedText);
  };

  return (
    <div
      {...props}
      ref={elementRef}
      className={`mention-editor ${className}`.trim()}
      contentEditable={!disabled}
      suppressContentEditableWarning
      spellCheck={false}
      role="textbox"
      aria-multiline="true"
      aria-disabled={disabled || undefined}
      data-placeholder={placeholder}
      onInput={handleInput}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
      onClick={onClick}
      onMouseDown={onMouseDown}
      onBlur={onBlur}
      onFocus={onFocus}
      onCompositionStart={() => { composingRef.current = true; }}
      onCompositionEnd={event => {
        composingRef.current = false;
        handleInput(event);
      }}
    />
  );
});

export default MentionEditor;
