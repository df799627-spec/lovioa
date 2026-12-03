import { useEffect, useRef } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import {
  Extension,
  mergeAttributes,
  Node,
  textblockTypeInputRule,
} from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import Placeholder from '@tiptap/extension-placeholder';
import { Fragment } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import { isNovelChapterHeadingLine } from '../../lib/novelChapters';

export interface NovelManuscriptEditorHandle {
  focus: () => void;
}

interface NovelManuscriptEditorProps {
  value: string;
  onChange: (value: string) => void;
  editorHandleRef?: { current: NovelManuscriptEditorHandle | null };
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  onBlur?: () => void;
  onRequestSave?: () => void;
  onCompositionStart?: () => void;
  onCompositionEnd?: () => void;
}

function normalizeText(value: string): string {
  return value.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

type ManuscriptHeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

interface ManuscriptHeading {
  level: ManuscriptHeadingLevel;
  text: string;
  markdownPrefix: string;
  kind: 'markdown' | 'chapter';
}

export function detectManuscriptHeading(line: string): ManuscriptHeading | null {
  const markdownMatch = line.match(/^\s{0,3}(#{1,6})[ \t]+(.+?)\s*$/);
  if (markdownMatch) {
    const level = Math.min(6, Math.max(1, markdownMatch[1].length)) as ManuscriptHeadingLevel;
    return {
      level,
      text: markdownMatch[2].trim(),
      markdownPrefix: `${'#'.repeat(level)} `,
      kind: 'markdown',
    };
  }

  if (isNovelChapterHeadingLine(line)) {
    return {
      level: 2,
      text: line.trim(),
      markdownPrefix: '',
      kind: 'chapter',
    };
  }

  return null;
}

function renderHeadingHtml(heading: ManuscriptHeading): string {
  return `<h${heading.level} data-manuscript-heading="${heading.kind}" data-manuscript-prefix="${escapeHtml(heading.markdownPrefix)}">${escapeHtml(heading.text)}</h${heading.level}>`;
}

export function plainTextToHtml(value: string): string {
  const normalized = normalizeText(value).replace(/^\uFEFF/, '').trim();
  if (!normalized) return '<p></p>';

  const blocks: string[] = [];
  let paragraphLines: string[] = [];

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    blocks.push(
      `<p>${escapeHtml(paragraphLines.join('\n')).replace(/\n/g, '<br>')}</p>`,
    );
    paragraphLines = [];
  };

  for (const line of normalized.split('\n')) {
    const heading = detectManuscriptHeading(line);
    if (heading) {
      flushParagraph();
      blocks.push(renderHeadingHtml(heading));
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      continue;
    }
    paragraphLines.push(line);
  }
  flushParagraph();

  return blocks.join('') || '<p></p>';
}

type ManuscriptEditorNode = {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: ManuscriptEditorNode[];
};

function inlineNodeText(node: ManuscriptEditorNode): string {
  if (node.type === 'text') return node.text || '';
  if (node.type === 'hardBreak') return '\n';
  return (node.content || []).map(inlineNodeText).join('');
}

function blockNodeText(node: ManuscriptEditorNode): string {
  const content = node.content || [];
  if (node.type === 'heading') {
    const level = Number(node.attrs?.level) || 2;
    const prefix = typeof node.attrs?.markdownPrefix === 'string'
      ? node.attrs.markdownPrefix
      : node.attrs?.headingKind === 'chapter'
        ? ''
        : `${'#'.repeat(Math.min(6, Math.max(1, level)))} `;
    return `${prefix}${inlineNodeText(node)}`;
  }
  if (node.type === 'bulletList') {
    return content
      .map((item) => `- ${blockNodeText(item).trim()}`)
      .join('\n');
  }
  if (node.type === 'orderedList') {
    return content
      .map((item, index) => `${index + 1}. ${blockNodeText(item).trim()}`)
      .join('\n');
  }
  if (node.type === 'listItem' || node.type === 'blockquote') {
    return content.map(blockNodeText).join('\n\n');
  }
  if (node.type === 'codeBlock') {
    return inlineNodeText(node);
  }
  return inlineNodeText(node);
}

export function editorText(editor: Editor): string {
  const document = editor.getJSON() as ManuscriptEditorNode;
  const blocks = (document.content || []).map(blockNodeText);
  return normalizeText(blocks.join('\n\n'))
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const ManuscriptHeading = Node.create({
  name: 'heading',
  content: 'inline*',
  group: 'block',
  defining: true,

  addAttributes() {
    return {
      level: {
        default: 2,
        rendered: false,
      },
      headingKind: {
        default: 'markdown',
        parseHTML: (element: HTMLElement) => element.dataset.manuscriptHeading || 'markdown',
        renderHTML: (attributes: Record<string, unknown>) => (
          attributes.headingKind
            ? { 'data-manuscript-heading': attributes.headingKind }
            : {}
        ),
      },
      markdownPrefix: {
        default: null,
        parseHTML: (element: HTMLElement) => element.dataset.manuscriptPrefix || null,
        renderHTML: (attributes: Record<string, unknown>) => (
          attributes.markdownPrefix
            ? { 'data-manuscript-prefix': attributes.markdownPrefix }
            : {}
        ),
      },
    };
  },

  parseHTML() {
    return [1, 2, 3, 4, 5, 6].map((level) => ({
      tag: `h${level}`,
      attrs: { level },
    }));
  },

  renderHTML({ node, HTMLAttributes }) {
    const level = Math.min(6, Math.max(1, Number(node.attrs.level) || 2));
    return [`h${level}`, mergeAttributes(HTMLAttributes), 0];
  },

  addInputRules() {
    return [1, 2, 3, 4, 5, 6].map((level) => (
      textblockTypeInputRule({
        find: new RegExp(`^(#{${level}})\\s$`),
        type: this.type,
        getAttributes: {
          level,
          headingKind: 'markdown',
          markdownPrefix: `${'#'.repeat(level)} `,
        },
      })
    ));
  },
});

export const ManuscriptHeadingRecognition = Extension.create({
  name: 'manuscriptHeadingRecognition',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction: (transactions, _oldState, newState) => {
          if (!transactions.some((transaction) => transaction.docChanged)) return null;

          const paragraphType = newState.schema.nodes.paragraph;
          const headingType = newState.schema.nodes.heading;
          if (!paragraphType || !headingType) return null;

          let transaction = newState.tr;
          let changed = false;
          newState.doc.descendants((node, position) => {
            if (node.type !== paragraphType) return;
            const mappedPosition = transaction.mapping.map(position);
            const mappedNode = transaction.doc.nodeAt(mappedPosition);
            if (!mappedNode || mappedNode.type !== paragraphType) return;
            const heading = detectManuscriptHeading(mappedNode.textContent);
            if (!heading) return;

            transaction = transaction.setNodeMarkup(mappedPosition, headingType, {
              level: heading.level,
              headingKind: heading.kind,
              markdownPrefix: heading.markdownPrefix,
            });
            const textNode = heading.text
              ? newState.schema.text(heading.text)
              : Fragment.empty;
            transaction = transaction.replaceWith(
              mappedPosition + 1,
              mappedPosition + mappedNode.nodeSize - 1,
              textNode,
            );
            changed = true;
          });

          return changed ? transaction : null;
        },
      }),
    ];
  },
});

export function NovelManuscriptEditor({
  value,
  onChange,
  editorHandleRef,
  placeholder = '从这里开始写……',
  ariaLabel = '正文',
  disabled = false,
  autoFocus = false,
  onBlur,
  onRequestSave,
  onCompositionStart,
  onCompositionEnd,
}: NovelManuscriptEditorProps) {
  const valueRef = useRef(normalizeText(value).trim());
  const hydratedRef = useRef(false);

  useEffect(() => {
    valueRef.current = normalizeText(value).trim();
  }, [value]);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({ heading: false }),
      ManuscriptHeading,
      ManuscriptHeadingRecognition,
      Placeholder.configure({
        placeholder,
        emptyEditorClass: 'is-editor-empty',
      }),
    ],
    content: plainTextToHtml(value),
    editorProps: {
      attributes: {
        class: 'imm-manuscript-prosemirror',
        role: 'textbox',
        'aria-label': ariaLabel,
        'aria-multiline': 'true',
      },
    },
    onUpdate: ({ editor: nextEditor }) => {
      // Ignore any update emitted while Tiptap is mounting or receiving its
      // first controlled value. Only user edits should reach persistence.
      if (!hydratedRef.current) return;
      const next = editorText(nextEditor);
      if (next === valueRef.current) return;
      valueRef.current = next;
      onChange(next);
    },
  });

  useEffect(() => {
    if (!editor) return;
    if (editorHandleRef) {
      editorHandleRef.current = {
        focus: () => editor.commands.focus('end'),
      };
    }
    return () => {
      if (editorHandleRef) editorHandleRef.current = null;
    };
  }, [editor, editorHandleRef]);

  useEffect(() => {
    if (!editor) return;
    hydratedRef.current = false;
    const current = editorText(editor);
    const next = normalizeText(value).trim();
    if (current !== next) {
      editor.commands.setContent(plainTextToHtml(next), { emitUpdate: false });
      const frame = window.requestAnimationFrame(() => {
        editor.view.dom.scrollTop = 0;
      });
      valueRef.current = next;
      hydratedRef.current = true;
      return () => window.cancelAnimationFrame(frame);
    }
    valueRef.current = next;
    hydratedRef.current = true;
  }, [editor, value]);

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!disabled);
  }, [disabled, editor]);

  useEffect(() => {
    if (!editor || !autoFocus || disabled) return;
    const frame = window.requestAnimationFrame(() => editor.commands.focus('end'));
    return () => window.cancelAnimationFrame(frame);
  }, [autoFocus, disabled, editor]);

  if (!editor) {
    return <div className="imm-manuscript-editor is-loading" aria-label={ariaLabel} />;
  }

  return (
    <div
      className={`imm-manuscript-editor${disabled ? ' is-disabled' : ''}`}
      onBlur={onBlur}
      onCompositionStart={onCompositionStart}
      onCompositionEnd={onCompositionEnd}
      onKeyDown={(event) => {
        if (
          event.key === 'Enter'
          && (event.metaKey || event.ctrlKey)
          && !event.nativeEvent.isComposing
        ) {
          event.preventDefault();
          onRequestSave?.();
        }
      }}
    >
      <EditorContent editor={editor} />
    </div>
  );
}
