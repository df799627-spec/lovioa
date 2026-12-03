import { memo } from 'react';
import { BookOpen, Clapperboard } from 'lucide-react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import type { LegacyCanvasNodeData } from '../../types';
import RelationDot from './RelationDot';
import NodeConnectHandle from './NodeConnectHandle';

type LegacyCanvasNode = Node<LegacyCanvasNodeData> & {
  parentId?: string;
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function firstText(...values: unknown[]): string {
  return values.map(asText).find(Boolean) || '';
}

/**
 * Renderer for canvas nodes written by the older AI/canvas pipeline.
 * Keep their original node types so persisted edges and node actions remain valid.
 */
function LegacyCanvasNode({ id, type, data, selected, width, height }: NodeProps<LegacyCanvasNode>) {
  const isChapter = type === 'chapterNode' || data.type === 'chapterNode' || data.kind === 'chapter';
  const title = firstText(data.title, data.label) || (isChapter ? '章节' : '分镜');
  const description = firstText(data.description, data.subtitle);
  const prompt = firstText(data.prompt, data.composition);
  const metadata = [
    firstText(data.shotType) && `景别：${firstText(data.shotType)}`,
    firstText(data.camera) && `机位：${firstText(data.camera)}`,
    firstText(data.sceneId) && `场景：${firstText(data.sceneId)}`,
  ].filter(Boolean);
  const nodeWidth = typeof data.width === 'number' ? data.width : width ?? (isChapter ? 340 : 300);
  const nodeHeight = typeof data.height === 'number' ? data.height : height ?? (isChapter ? 170 : 220);
  const Icon = isChapter ? BookOpen : Clapperboard;
  const accent = isChapter ? 'var(--color-info)' : 'var(--color-text-secondary)';

  return (
    <div
      className={`relative overflow-hidden rounded-[var(--r-md)] ${
        selected ? 'ring-1 ring-[var(--color-border-strong)] shadow-lg' : 'border border-[var(--color-border-default)] shadow-lg'
      } bg-[var(--color-bg-tertiary)]`}
      style={{
        width: nodeWidth,
        height: nodeHeight,
      }}
    >
      <div
        className="flex items-center gap-2 border-b px-3 py-2"
        style={{ borderColor: `${accent}44` }}
      >
        <Icon size={14} style={{ color: accent }} />
        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--color-workspace-text)]">
          {title}
        </span>
        <span className="shrink-0 text-xs uppercase tracking-wide text-[var(--color-workspace-secondary)]">
          {isChapter ? 'Chapter' : 'Shot'}
        </span>
      </div>

      <div className="space-y-1.5 px-3 py-2 text-xs leading-relaxed text-[var(--color-workspace-secondary)]">
        {metadata.length > 0 && (
          <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-xs opacity-80">
            {metadata.map((item) => (
              <span key={item}>{item}</span>
            ))}
          </div>
        )}
        {description && <p className="line-clamp-3 whitespace-pre-wrap break-words">{description}</p>}
        {!isChapter && prompt && (
          <p className="line-clamp-4 whitespace-pre-wrap break-words opacity-80">{prompt}</p>
        )}
      </div>

      <Handle
        type="target"
        position={Position.Left}
        className={`!h-2 !w-2 !border-2 !border-[var(--color-workspace-panel)] ${selected ? '' : '!opacity-0'}`}
        style={{ backgroundColor: 'var(--color-accent)' }}
      />
      <RelationDot nodeId={id} />
      <NodeConnectHandle nodeId={id} />
    </div>
  );
}

export default memo(LegacyCanvasNode);
