import React, { useState } from 'react';
import { Download, FileVideo, FileText, FileSpreadsheet, Check, Share2 } from 'lucide-react';
import CardShell from './CardShell';

// ── Types ──────────────────────────────────────────────────────────

export interface ExportFormat {
  id: string;
  label: string;
  description: string;
  icon: string;
}

export interface ExportResultData {
  title: string;
  subtitle?: string;
  status: 'generating' | 'ready' | 'confirmed';
  formats: ExportFormat[];
  downloadUrl?: string;
  fileSize?: string;
  selectedFormat?: string;
}

// ── Icon resolver ───────────────────────────────────────────────────

const iconMap: Record<string, React.FC<React.SVGProps<SVGSVGElement>>> = {
  FileVideo, FileText, FileSpreadsheet, Download,
};

function resolveIcon(name: string): React.FC<React.SVGProps<SVGSVGElement>> {
  return iconMap[name] ?? FileVideo;
}

// ── Default format presets ──────────────────────────────────────────

export const DEFAULT_EXPORT_FORMATS: ExportFormat[] = [
  { id: 'mp4', label: 'MP4', description: '高清视频文件', icon: 'FileVideo' },
  { id: 'pdf', label: 'PDF', description: '分镜文档', icon: 'FileText' },
  { id: 'csv', label: 'CSV', description: '分镜表格', icon: 'FileSpreadsheet' },
];

// ── Component ───────────────────────────────────────────────────────

interface ExportResultCardProps {
  data: ExportResultData;
  onExport: (formatId: string) => void;
  onDownload: () => void;
  onShare?: () => void;
}

const ExportResultCard: React.FC<ExportResultCardProps> = ({
  data, onExport, onDownload, onShare,
}) => {
  const safeFormats = Array.isArray(data.formats) ? data.formats : [];
  const [selectedFormat, setSelectedFormat] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);

  React.useEffect(() => { setSelectedFormat(data.selectedFormat || null); }, [data.selectedFormat]);

  React.useEffect(() => {
    if (data.status !== 'generating') { setProgress(0); return; }
    setProgress(0);
    const interval = setInterval(() => {
      setProgress((prev) => {
        if (prev >= 90) { clearInterval(interval); return 90; }
        return prev + Math.random() * 12;
      });
    }, 400);
    return () => clearInterval(interval);
  }, [data.status]);

  const isGenerating = data.status === 'generating';
  const isReady = data.status === 'ready';
  const isConfirmed = data.status === 'confirmed';

  const handleFormatClick = (formatId: string) => {
    setSelectedFormat(formatId); onExport(formatId);
  };

  return (
    <CardShell
      title={data.title}
      subtitle={data.subtitle}
      actions={
        isConfirmed ? (
          <div style={{ display: 'flex', gap: 'var(--spacing-2)', width: '100%' }}>
            <button onClick={onDownload} aria-label="再次下载"
              style={{
                flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--spacing-2)',
                padding: 'var(--spacing-2) 0', background: 'var(--color-accent)', border: 'none', borderRadius: 'var(--r-sm)',
                color: 'var(--color-accent-contrast)', fontSize: 'var(--text-base)', fontWeight: 600, cursor: 'pointer', transition: 'all 0.2s ease',
              }}>
              <Download width={14} height={14} />
              再次下载
            </button>
            {onShare && (
              <button onClick={onShare} aria-label="分享"
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--spacing-2)',
                  padding: 'var(--spacing-2) var(--spacing-3)', background: 'transparent', border: '1px solid var(--color-border-default)',
                  borderRadius: 'var(--r-sm)', color: 'var(--color-text-secondary)', fontSize: 'var(--text-base)', fontWeight: 500, cursor: 'pointer',
                  transition: 'all 0.2s ease',
                }}>
                <Share2 width={14} height={14} />
                分享
              </button>
            )}
          </div>
        ) : isReady ? (
          <button onClick={onDownload} aria-label="下载导出文件"
            style={{
              width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--spacing-2)',
              padding: 'var(--spacing-3) 0', background: 'var(--color-accent)', border: 'none', borderRadius: 'var(--r-sm)',
              color: 'var(--color-accent-contrast)', fontSize: 'var(--text-base)', fontWeight: 600, cursor: 'pointer', transition: 'all 0.2s ease',
            }}>
            <Download width={16} height={16} />
            下载文件
          </button>
        ) : undefined
      }
    >
      {/* Format selection grid */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--spacing-2)', marginBottom: 'var(--spacing-4)' }}>
        {safeFormats.map((fmt) => {
          const Icon = resolveIcon(fmt.icon);
          const isActive = selectedFormat === fmt.id;
          return (
            <button key={fmt.id} onClick={() => handleFormatClick(fmt.id)}
              disabled={isGenerating}
              aria-label={`选择导出格式: ${fmt.label}`}
              style={{
                display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', padding: 'var(--spacing-2) var(--spacing-3)',
                background: isActive ? 'var(--color-border-subtle)' : 'transparent',
                border: isActive ? '1px solid var(--color-accent)' : '1px solid var(--color-border-subtle)',
                borderRadius: 'var(--r-sm)', cursor: isGenerating ? 'not-allowed' : 'pointer',
                opacity: isGenerating ? 0.5 : 1, transition: 'all 0.2s ease', color: 'var(--color-text-primary)', textAlign: 'left',
              }}
            >
              <Icon width={18} height={18} style={{ color: isActive ? 'var(--color-accent)' : 'var(--color-text-secondary)', flexShrink: 0 }} />
              <div>
                <div style={{ fontSize: 'var(--text-base)', fontWeight: 500, color: isActive ? 'var(--color-accent)' : 'var(--color-text-primary)' }}>
                  {fmt.label}
                </div>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', marginTop: 2 }}>{fmt.description}</div>
              </div>
            </button>
          );
        })}
        {safeFormats.length === 0 && (
          <div style={{ gridColumn: '1 / -1', padding: 'var(--spacing-6) 0', textAlign: 'center', color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)' }}>
            暂无可用导出项
          </div>
        )}
      </div>

      {/* Generating state */}
      {isGenerating && (
        <div style={{ marginBottom: 'var(--spacing-3)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 'var(--spacing-2)' }}>
            <span style={{ fontSize: 'var(--text-base)', color: 'var(--color-text-secondary)' }}>生成中...</span>
            <span style={{ fontSize: 'var(--text-base)', color: 'var(--color-text-secondary)' }}>{Math.min(Math.round(progress), 90)}%</span>
          </div>
          <div style={{ height: 4, background: 'var(--color-border-subtle)', borderRadius: 'var(--r-sm)', overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${Math.min(progress, 90)}%`, background: 'var(--color-text-secondary)', borderRadius: 'var(--r-sm)', transition: 'width 0.4s ease' }} />
          </div>
        </div>
      )}

      {/* Confirmed state */}
      {isConfirmed && (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', marginBottom: 'var(--spacing-3)', padding: 'var(--spacing-2) var(--spacing-3)', background: 'var(--color-success-muted)', borderRadius: 'var(--r-sm)'}}>
            <Check width={16} height={16} style={{ color: 'var(--color-success)', flexShrink: 0 }} />
            <span style={{ fontSize: 'var(--text-base)', color: 'var(--color-success)', fontWeight: 500 }}>导出完成</span>
            {data.fileSize && <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', marginLeft: 'auto' }}>{data.fileSize}</span>}
          </div>
        </div>
      )}
    </CardShell>
  );
};

export default ExportResultCard;
