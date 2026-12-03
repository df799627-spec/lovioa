import { lazy, memo, Suspense, type ComponentType } from 'react';
import { Handle, Position, type Node, type NodeProps, type NodeTypes } from '@xyflow/react';
import type { CanvasNodeData } from '../../types';

type CanvasNodeRendererProps = NodeProps<Node<CanvasNodeData>>;
type HydratedNodeComponent = ComponentType<CanvasNodeRendererProps>;

const lazyShotContainer = lazy(() => import('./ShotContainer')) as unknown as HydratedNodeComponent;
const lazyImageNode = lazy(() => import('./ImageNode')) as unknown as HydratedNodeComponent;
const lazyVideoNode = lazy(() => import('./VideoNode')) as unknown as HydratedNodeComponent;
const lazyAudioNode = lazy(() => import('./AudioNode')) as unknown as HydratedNodeComponent;
const lazyTextNode = lazy(() => import('./TextNode')) as unknown as HydratedNodeComponent;
const lazyStoryboardTableNode = lazy(() => import('./StoryboardTableNode')) as unknown as HydratedNodeComponent;
const lazyLegacyCanvasNode = lazy(() => import('./LegacyCanvasNode')) as unknown as HydratedNodeComponent;
const lazyChapterNode = lazy(() => import('./ChapterNode')) as unknown as HydratedNodeComponent;
const lazyFrameNode = lazy(() => import('./FrameNode')) as unknown as HydratedNodeComponent;

function createNodeRenderer(Component: HydratedNodeComponent): HydratedNodeComponent {
  return memo(function CanvasNodeRenderer(props: CanvasNodeRendererProps) {
    return (
      <Suspense fallback={<NodeHandleFallback />}>
        <Component {...props} />
      </Suspense>
    );
  });
}

function NodeHandleFallback() {
  return (
    <div aria-hidden="true">
      <Handle type="target" position={Position.Left} style={{ opacity: 0 }} />
      <Handle id="pipeline-output" type="source" position={Position.Right} style={{ opacity: 0 }} />
    </div>
  );
}

export const nodeTypes: NodeTypes = {
  frameNode: createNodeRenderer(lazyFrameNode),
  shotContainer: createNodeRenderer(lazyShotContainer),
  imageNode: createNodeRenderer(lazyImageNode),
  videoNode: createNodeRenderer(lazyVideoNode),
  audioNode: createNodeRenderer(lazyAudioNode),
  textNode: createNodeRenderer(lazyTextNode),
  storyboardTableNode: createNodeRenderer(lazyStoryboardTableNode),
  shotNode: createNodeRenderer(lazyLegacyCanvasNode),
  chapterNode: createNodeRenderer(lazyChapterNode),
};
