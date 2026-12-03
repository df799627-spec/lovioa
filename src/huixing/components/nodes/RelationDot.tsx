/**
 * RelationDot — a small purple dot shown on hover when a node
 * has incoming or outgoing relation edges.
 *
 * Uses React Flow's indexed connection lookup instead of scanning the full
 * edge list from every node on every canvas update.
 */
import { useState } from 'react';
import { useNodeConnections } from '@xyflow/react';

interface RelationDotProps {
  nodeId: string;
}

export default function RelationDot({ nodeId }: RelationDotProps) {
  const connections = useNodeConnections({ id: nodeId });
  const hasRelations = connections.length > 0;
  const [visible, setVisible] = useState(false);

  if (!hasRelations) return null;

  return (
    <div
      className="absolute top-1 right-1 z-20 cursor-pointer"
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
    >
      {/* Dot indicator */}
      <div className="w-2 h-2 rounded-[var(--r-full)] bg-[var(--color-workspace-secondary)] shadow-[0_0_4px_var(--color-workspace-secondary)]" />
      {/* Tooltip on hover */}
      {visible && (
        <div className="absolute top-3 right-0 whitespace-nowrap bg-[var(--color-bg-tertiary)] text-xs text-[var(--color-accent)] px-2 py-0.5 rounded-[var(--r-sm)] shadow-lg border border-[var(--color-workspace-border)] pointer-events-none z-30">
          有关联关系
        </div>
      )}
    </div>
  );
}
