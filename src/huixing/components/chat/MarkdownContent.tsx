import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import remarkCjkFriendlyStrong from './remarkCjkFriendlyStrong';
import { previewPanelFromHref } from './cards/linkCards';
import { resolveMediaUrl } from '../../api/client';

const MARKDOWN_REMARK_PLUGINS = [remarkGfm, remarkCjkFriendlyStrong as any];
const MARKDOWN_SANITIZE_SCHEMA = {
  ...defaultSchema,
  protocols: {
    ...defaultSchema.protocols,
    href: [...(defaultSchema.protocols?.href || []), 'preview'],
  },
};
const MARKDOWN_REHYPE_PLUGINS = [
  [rehypeSanitize, MARKDOWN_SANITIZE_SCHEMA] as [
    typeof rehypeSanitize,
    typeof MARKDOWN_SANITIZE_SCHEMA,
  ],
];

const INLINE_LATEX_SYMBOLS: Record<string, string> = {
  to: '→',
  rightarrow: '→',
  Rightarrow: '⇒',
  Longrightarrow: '⟹',
  longrightarrow: '⟶',
  leftarrow: '←',
  Leftarrow: '⇐',
  Longleftarrow: '⟸',
  longleftarrow: '⟵',
  times: '×',
  cdot: '·',
  le: '≤',
  leq: '≤',
  ge: '≥',
  geq: '≥',
  neq: '≠',
  pm: '±',
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  Delta: 'Δ',
  theta: 'θ',
  lambda: 'λ',
  mu: 'μ',
  pi: 'π',
  sigma: 'σ',
  omega: 'ω',
};

function normalizeInlineLatex(markdown: string) {
  return markdown.replace(
    /(```[\s\S]*?```|`[^`\n]*`)|\$([^$\n]+)\$/g,
    (match, protectedSegment: string | undefined, expression: string | undefined) => {
      if (protectedSegment !== undefined || expression === undefined) {
        return match;
      }

      const normalized = expression
        .replace(/\\([A-Za-z]+)/g, (symbol, name: string) => (
          INLINE_LATEX_SYMBOLS[name] || symbol
        ))
        .replace(/\\text\{([^{}]*)\}/g, '$1')
        .replace(/\^\{([^{}]+)\}/g, '^$1')
        .replace(/_\{([^{}]+)\}/g, '_$1')
        .replace(/[{}]/g, '')
        .replace(/\s+/g, ' ')
        .trim();

      return normalized || match;
    },
  );
}

const MARKDOWN_COMPONENTS: Components = {
  a: ({ children: linkChildren, ...props }) => (
    <a {...props} target="_blank" rel="noreferrer">
      {linkChildren}
    </a>
  ),
  img: ({ alt, src, ...props }) => (
    <img {...props} src={resolveMediaUrl(src)} alt={alt || ''} />
  ),
  table: ({ children, ...props }) => (
    <div className="markdown-table-wrap">
      <table {...props}>{children}</table>
    </div>
  ),
};

interface MarkdownContentProps {
  children: string;
  className?: string;
  components?: Components;
  projectId?: string;
  sessionId?: string;
  messageId?: string;
}

/**
 * Shared assistant-message renderer.
 *
 * Raw HTML is sanitized and GFM is enabled so streamed assistant text keeps
 * headings, lists, tables, links, and fenced code blocks as real elements.
 */
export default function MarkdownContent({
  children,
  className = '',
  components,
  projectId,
  sessionId,
  messageId,
}: MarkdownContentProps) {
  const markdownComponents: Components = {
    ...MARKDOWN_COMPONENTS,
    a: ({ children: linkChildren, href, ...props }) => {
      const rawHref = String(href || '');
      const linkHref = resolveMediaUrl(rawHref);
      const panel = previewPanelFromHref(linkHref);
      return (
        <a
          {...props}
          href={panel ? `#preview-${panel}` : linkHref}
          {...(panel ? {} : { target: '_blank', rel: 'noreferrer' })}
          onClick={(event) => {
            if (!panel) return;
            event.preventDefault();
            window.dispatchEvent(new CustomEvent('comic:open-preview', {
              detail: {
                panel,
                ...(projectId ? { projectId } : {}),
                ...(sessionId ? { sessionId } : {}),
                ...(messageId ? { messageId } : {}),
              },
            }));
          }}
        >
          {linkChildren}
        </a>
      );
    },
  };

  return (
    <div className={`markdown-content ${className}`.trim()}>
      <ReactMarkdown
        remarkPlugins={MARKDOWN_REMARK_PLUGINS}
        rehypePlugins={MARKDOWN_REHYPE_PLUGINS}
        components={{ ...markdownComponents, ...components }}
      >
        {normalizeInlineLatex(children)}
      </ReactMarkdown>
    </div>
  );
}
