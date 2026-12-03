import React from 'react';
import { BookOpen, Clapperboard, Eye, FileText, FolderOpen, Image, Mic, Play } from 'lucide-react';
import CardShell from './CardShell';

export type ArtifactKind =
  | 'outline'
  | 'novel'
  | 'script'
  | 'storyboard'
  | 'images'
  | 'voiceover'
  | 'video'
  | 'file';

export interface ArtifactCardData {
  title: string;
  subtitle?: string;
  description?: string;
  kind: ArtifactKind;
  status?: 'generating' | 'ready' | 'confirmed';
  chapterCount?: number;
  itemCount?: number;
  sizeLabel?: string;
  previewPanel?: string;
  previewLabel?: string;
}

const iconMap: Record<ArtifactKind, React.ReactNode> = {
  outline: <FileText size={16} />,
  novel: <BookOpen size={16} />,
  script: <Clapperboard size={16} />,
  storyboard: <Clapperboard size={16} />,
  images: <Image size={16} />,
  voiceover: <Mic size={16} />,
  video: <Play size={16} />,
  file: <FolderOpen size={16} />,
};

const statusLabels: Record<NonNullable<ArtifactCardData['status']>, string> = {
  generating: '生成中',
  ready: '已生成',
  confirmed: '已确认',
};

const kindLabels: Record<ArtifactKind, string> = {
  outline: '大纲',
  novel: '小说正文',
  script: '短剧剧本',
  storyboard: '分镜表',
  images: '画面资产',
  voiceover: '配音资产',
  video: '视频预览',
  file: '项目文件',
};

const ArtifactCard: React.FC<{
  data: ArtifactCardData;
  onPreview?: () => void;
}> = ({ data, onPreview }) => {
  const status = data.status || 'ready';
  const hasPreview = Boolean(data.previewPanel && onPreview);
  const stats = [
    data.chapterCount ? `${data.chapterCount} 章` : '',
    data.itemCount ? `${data.itemCount} 项` : '',
    data.sizeLabel || '',
  ].filter(Boolean);

  return (
    <CardShell
      title={data.title}
      subtitle={data.subtitle}
      icon={iconMap[data.kind] || <FileText size={16} />}
      statusBadge={
        <span className={`artifact-card__status artifact-card__status--${status}`}>
          {statusLabels[status]}
        </span>
      }
      actions={hasPreview ? (
        <button
          type="button"
          onClick={onPreview}
          aria-label={`${data.previewLabel || '预览'}${data.title}`}
          className="artifact-card__preview"
        >
          <Eye size={14} />
          {data.previewLabel || '打开预览'}
        </button>
      ) : undefined}
    >
      <div className="artifact-card__summary">
        <div className="artifact-card__summary-copy">
          <div className="artifact-card__kind">
            {kindLabels[data.kind] || '生成产物'}
          </div>
          <div className="artifact-card__description">
            {data.description || '已写入项目'}
          </div>
        </div>
        <FileText size={14} className="artifact-card__summary-icon" />
      </div>
      {stats.length > 0 && (
        <div className="artifact-card__stats">
          {stats.map((stat) => (
            <span key={stat} className="artifact-card__stat">
              {stat}
            </span>
          ))}
        </div>
      )}
    </CardShell>
  );
};

export default ArtifactCard;
