import { useMemo } from 'react';
import { useProjectStore } from '../../store/useProjectStore';
import type { CanvasNode } from '../../types';
import { CANVAS_FRAMES_ENABLED } from '../../lib/canvasFeatures';
import {
  StudioFilmIcon,
  WorkspaceArtboardIcon,
  WorkspaceAudioIcon,
  WorkspaceBookIcon,
  WorkspaceFileIcon,
  WorkspaceGridIcon,
  WorkspaceImagesIcon,
  WorkspaceVideoIcon,
  type WorkspaceIconComponent,
} from '../icons/WorkspaceIcons';

type NodeTypeMeta = {
  label: string;
  icon: WorkspaceIconComponent;
};

const NODE_TYPE_META: Record<string, NodeTypeMeta> = {
  frameNode: { label: '批量 Frame', icon: WorkspaceImagesIcon },
  shotContainer: { label: '分镜', icon: StudioFilmIcon },
  shotNode: { label: '分镜', icon: StudioFilmIcon },
  chapterNode: { label: '章节', icon: WorkspaceBookIcon },
  storyboardTableNode: { label: '分镜表', icon: WorkspaceGridIcon },
  textNode: { label: '文本', icon: WorkspaceFileIcon },
  imageNode: { label: '图片', icon: WorkspaceArtboardIcon },
  videoNode: { label: '视频', icon: WorkspaceVideoIcon },
  audioNode: { label: '音频', icon: WorkspaceAudioIcon },
};

const toText = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();

function getNodeData(node: CanvasNode): Record<string, unknown> {
  return (node.data as Record<string, unknown> | undefined) ?? {};
}

function getNodeType(node: CanvasNode): string {
  const dataType = getNodeData(node).type;
  return toText(dataType) || toText(node.type) || 'unknown';
}

function firstNonEmpty(...values: unknown[]): string {
  return values.map(toText).find(Boolean) || '';
}

function shorten(value: string, length = 36): string {
  const singleLine = value.replace(/\s+/g, ' ').trim();
  return singleLine.length > length ? `${singleLine.slice(0, length - 1)}…` : singleLine;
}

function getNodeAssetSource(node: CanvasNode): string {
  const data = getNodeData(node);
  return firstNonEmpty(
    data.src,
    data.url,
    data.imageUrl,
    data.videoUrl,
    data.audioUrl,
    data.storyboardUrl,
  );
}

function getNodePrompt(node: CanvasNode): string {
  const data = getNodeData(node);
  return firstNonEmpty(
    data.description,
    data.prompt,
    data.storyboardPrompt,
    data.videoPrompt,
    data.alt,
  );
}

function hasNodeIndexContent(node: CanvasNode): boolean {
  const type = getNodeType(node);
  if (type === 'imageNode' || type === 'videoNode' || type === 'audioNode') {
    return Boolean(getNodeAssetSource(node) || getNodePrompt(node));
  }
  if (type === 'textNode') return Boolean(toText(getNodeData(node).text));
  return true;
}

function getNodeTitle(node: CanvasNode, index: number): string {
  const data = getNodeData(node);
  const type = getNodeType(node);
  const title = firstNonEmpty(data.title, data.label, data.name);
  if (title) return title;

  if (type === 'shotContainer' || type === 'shotNode') {
    return shorten(
      firstNonEmpty(
        data.shotTitle,
        data.sceneTitle,
        data.description,
        data.prompt,
      ),
    ) || `分镜 ${index + 1}`;
  }
  if (type === 'textNode') {
    const text = toText(data.text);
    return shorten(text.split(/\r?\n/)[0], 28) || `文本 ${index + 1}`;
  }
  if (type === 'storyboardTableNode') return `分镜表 ${index + 1}`;

  if (type === 'imageNode' || type === 'videoNode' || type === 'audioNode') {
    const shotLabel = firstNonEmpty(
      data.shotTitle,
      data.sceneTitle,
      data.scene,
      data.sceneId,
      data.shotId,
    );
    const mediaLabel = NODE_TYPE_META[type]?.label ?? '素材';
    if (shotLabel) return `镜头 ${shorten(shotLabel, 22)} · ${mediaLabel}`;
    return shorten(firstNonEmpty(data.alt, data.description, data.prompt), 28)
      || `${mediaLabel} ${index + 1}`;
  }

  return shorten(firstNonEmpty(data.description, data.prompt, data.text), 28)
    || `${NODE_TYPE_META[type]?.label ?? '节点'} ${index + 1}`;
}

function getNodeSummary(node: CanvasNode): string {
  const data = getNodeData(node);
  const type = getNodeType(node);

  if (type === 'storyboardTableNode') {
    const rows = Array.isArray(data.rows) ? data.rows.length : 0;
    return rows > 0 ? `${rows} 行分镜数据` : '暂无内容';
  }
  if (type === 'textNode') {
    return shorten(toText(data.text), 56) || '暂无内容';
  }
  if (type === 'shotContainer' || type === 'shotNode') {
    return shorten(getNodePrompt(node), 56) || '暂无内容';
  }
  if (type === 'imageNode' || type === 'videoNode' || type === 'audioNode') {
    if (getNodeAssetSource(node)) return '已有素材';
    return shorten(getNodePrompt(node), 56) || '暂无内容';
  }
  return shorten(firstNonEmpty(data.description, data.text, data.prompt), 56) || '暂无内容';
}

function isNodeInsideContainer(
  node: CanvasNode,
  containerId: string,
  nodeById: Map<string, CanvasNode>,
): boolean {
  let current: CanvasNode | undefined = node;
  let safety = 0;
  while (current && safety < 30) {
    if (current.id === containerId) return true;
    current = current.parentId ? nodeById.get(current.parentId) : undefined;
    safety += 1;
  }
  return false;
}

function getNodeMeta(node: CanvasNode): NodeTypeMeta {
  const type = getNodeType(node);
  return NODE_TYPE_META[type] ?? { label: '节点', icon: WorkspaceGridIcon };
}

export default function NodeListPanel() {
  const canvasNodes = useProjectStore((state) => state.canvasNodes);
  const activeCanvasNodeId = useProjectStore((state) => state.activeCanvasNodeId);
  const activeContainerId = useProjectStore((state) => state.activeContainerId);
  const exitContainer = useProjectStore((state) => state.exitContainer);
  const visibleCanvasNodes = useMemo(
    () => CANVAS_FRAMES_ENABLED
      ? canvasNodes.filter((node) => (
        hasNodeIndexContent(node)
          || node.id === activeCanvasNodeId
          || Boolean(node.selected)
      ))
      : canvasNodes.filter((node) => (
        getNodeType(node) !== 'frameNode'
          && (
            hasNodeIndexContent(node)
              || node.id === activeCanvasNodeId
              || Boolean(node.selected)
          )
      )),
    [activeCanvasNodeId, canvasNodes],
  );

  const orderedCanvasNodes = useMemo(
    () => visibleCanvasNodes
      .map((node, index) => ({ node, index }))
      .sort((a, b) => {
        const aY = Number.isFinite(a.node.position?.y) ? a.node.position.y : Number.POSITIVE_INFINITY;
        const bY = Number.isFinite(b.node.position?.y) ? b.node.position.y : Number.POSITIVE_INFINITY;
        if (aY !== bY) return aY - bY;

        const aX = Number.isFinite(a.node.position?.x) ? a.node.position.x : Number.POSITIVE_INFINITY;
        const bX = Number.isFinite(b.node.position?.x) ? b.node.position.x : Number.POSITIVE_INFINITY;
        if (aX !== bX) return aX - bX;
        return a.index - b.index;
      })
      .map(({ node }) => node),
    [visibleCanvasNodes],
  );

  const nodeById = useMemo(
    () => new Map(visibleCanvasNodes.map((node) => [node.id, node] as const)),
    [visibleCanvasNodes],
  );

  const focusNode = (node: CanvasNode) => {
    const dispatchFocus = () => {
      window.dispatchEvent(new CustomEvent('canvas:focusNode', {
        detail: { nodeId: node.id },
      }));
    };

    if (activeContainerId && !isNodeInsideContainer(node, activeContainerId, nodeById)) {
      exitContainer();
      window.setTimeout(dispatchFocus, 0);
      return;
    }

    dispatchFocus();
  };

  if (visibleCanvasNodes.length === 0) {
    return (
      <div className="left-script-index-empty">
        <WorkspaceAudioIcon size={20} />
        <span>暂无可索引内容</span>
        <small>有提示词或生成结果的节点会显示在这里</small>
      </div>
    );
  }

  return (
    <nav className="left-script-index left-node-index" aria-label="节点索引">
      <div className="left-script-index-heading">
        <div className="left-script-index-heading-label">
          <WorkspaceGridIcon size={14} />
          <span>节点索引</span>
        </div>
        <span className="left-script-index-count">{orderedCanvasNodes.length}</span>
      </div>
      <div className="left-script-index-list">
        {orderedCanvasNodes.map((node, index) => {
          const meta = getNodeMeta(node);
          const Icon = meta.icon;
          const isSelected = Boolean(node.selected) || activeCanvasNodeId === node.id;
          const title = getNodeTitle(node, index);
          const summary = getNodeSummary(node);

          return (
            <button
              key={node.id}
              type="button"
              onClick={() => focusNode(node)}
              className={`left-script-index-item left-node-index-item ${isSelected ? 'is-selected' : ''}`}
              aria-current={isSelected ? 'location' : undefined}
              title={`定位到${title}`}
            >
              <span className="left-node-index-icon" aria-hidden="true">
                <Icon size={14} />
              </span>
              <span className="left-script-index-copy">
                <strong>{title}</strong>
                <span>{summary}</span>
                <small>{meta.label}</small>
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
