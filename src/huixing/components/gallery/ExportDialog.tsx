import { useState, useCallback } from 'react';
import { X, FileText, FileSpreadsheet, Image, ImageOff, Loader2 } from 'lucide-react';
import api, { COMIC_V2, buildApiUrl, readExportBlob } from '../../api/client';
import type { Chapter } from '../../types';
import { useToast } from '../Toast';

interface ExportDialogProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: string;
  projectTitle: string;
  chapters: Chapter[];
  currentChapterId?: string;
}

type ExportFormat = 'pdf' | 'csv';
type ExportRange = 'all' | 'current';

const dialogOverlayStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  backgroundColor: 'var(--color-bg-elevated)',
  backdropFilter: 'blur(4px)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 100,
};

const dialogContentStyle: React.CSSProperties = {
  position: 'relative',
  backgroundColor: 'var(--color-workspace-panel)',
  border: '1px solid var(--color-workspace-border)',
  borderRadius: 'var(--r-lg)',
  padding: 'var(--spacing-6)',
  minWidth: '400px',
  maxWidth: '90vw',
  boxShadow: 'var(--shadow-lg)',
};

const closeButtonStyle: React.CSSProperties = {
  position: 'absolute',
  top: '16px',
  right: '16px',
  background: 'none',
  border: 'none',
  cursor: 'pointer',
  color: 'var(--color-workspace-secondary)',
  padding: 'var(--spacing-1)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

const optionGroupStyle: React.CSSProperties = {
  display: 'flex',
  gap: 'var(--spacing-2)',
  marginTop: 'var(--spacing-3)',
};

const optionButtonBaseStyle: React.CSSProperties = {
  flex: 1,
  padding: 'var(--spacing-3) var(--spacing-4)',
  borderRadius: 'var(--r-md)',
  border: '1px solid var(--color-workspace-border)',
  background: 'transparent',
  color: 'var(--color-workspace-text)',
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 'var(--spacing-2)',
  fontSize: 'var(--text-base)',
  transition: 'all 0.15s',
};

const optionButtonActiveStyle: React.CSSProperties = {
  ...optionButtonBaseStyle,
  border: '1px solid var(--color-accent)',
  background: 'var(--color-accent-muted)',
};

const checkboxContainerStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--spacing-3)',
  marginTop: 'var(--spacing-4)',
  padding: 'var(--spacing-3)',
  borderRadius: 'var(--r-md)',
  background: 'var(--color-workspace-hover)',
};

const checkboxStyle: React.CSSProperties = {
  width: '18px',
  height: '18px',
  cursor: 'pointer',
  accentColor: 'var(--color-accent)',
};

const exportButtonStyle: React.CSSProperties = {
  width: '100%',
  padding: 'var(--spacing-4)',
  marginTop: 'var(--spacing-5)',
  borderRadius: 'var(--r-md)',
  border: 'none',
  background: 'var(--color-accent)',
  color: 'var(--color-accent-contrast)',
  fontSize: 'var(--text-base)',
  fontWeight: 600,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 'var(--spacing-2)',
};

const exportButtonDisabledStyle: React.CSSProperties = {
  ...exportButtonStyle,
  opacity: 0.5,
  cursor: 'not-allowed',
};

export default function ExportDialog({
  isOpen,
  onClose,
  projectId,
  projectTitle,
  chapters,
  currentChapterId,
}: ExportDialogProps) {
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [range, setRange] = useState<ExportRange>('all');
  const [includeImages, setIncludeImages] = useState(true);
  const [exporting, setExporting] = useState(false);
  const toast = useToast();

  const handleExport = useCallback(async () => {
    if (exporting) return;

    setExporting(true);
    try {
      const token = api.getToken();
      const params = new URLSearchParams();
      params.set('format', format);
      params.set('include_images', String(includeImages));

      if (range === 'current' && currentChapterId) {
        params.set('chapter_ids', currentChapterId);
      }

      const url = `${COMIC_V2}/projects/${projectId}/export?${params.toString()}`;
      const fullUrl = buildApiUrl(url);

      const res = await fetch(fullUrl, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || `导出失败 (${res.status})`);
      }

      const blob = await readExportBlob(res, format);
      const downloadUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = downloadUrl;
      const ext = format === 'pdf' ? 'pdf' : 'csv';
      a.download = `${projectTitle || projectId.slice(0, 8)}_分镜.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(downloadUrl);

      onClose();
    } catch (err: any) {
      console.error('Export failed:', err);
      toast.error(err.message || '导出失败，请稍后重试');
    } finally {
      setExporting(false);
    }
  }, [format, range, includeImages, projectId, currentChapterId, projectTitle, exporting, onClose, toast]);

  if (!isOpen) return null;

  const hasMultipleChapters = chapters.length > 1;
  const canExportCurrent = range === 'current' && !currentChapterId;

  return (
    <div style={dialogOverlayStyle} onClick={onClose}>
      <div style={dialogContentStyle} onClick={(e) => e.stopPropagation()}>
        <button style={closeButtonStyle} onClick={onClose} aria-label="关闭">
          <X size={20} />
        </button>

        <h2 style={{ margin: 0, fontSize: 'var(--text-xl)', fontWeight: 600, color: 'var(--color-workspace-text)' }}>
          导出分镜
        </h2>

        {/* Format selection */}
        <div style={{ marginTop: 'var(--spacing-5)' }}>
          <label style={{ fontSize: 'var(--text-base)', color: 'var(--color-workspace-secondary)' }}>导出格式</label>
          <div style={optionGroupStyle}>
            <button
              style={format === 'pdf' ? optionButtonActiveStyle : optionButtonBaseStyle}
              onClick={() => setFormat('pdf')}
            >
              <FileText size={20} />
              PDF 文档
            </button>
            <button
              style={format === 'csv' ? optionButtonActiveStyle : optionButtonBaseStyle}
              onClick={() => setFormat('csv')}
            >
              <FileSpreadsheet size={20} />
              CSV 表格
            </button>
          </div>
        </div>

        {/* Range selection */}
        {hasMultipleChapters && (
          <div style={{ marginTop: 'var(--spacing-4)' }}>
            <label style={{ fontSize: 'var(--text-base)', color: 'var(--color-workspace-secondary)' }}>导出范围</label>
            <div style={optionGroupStyle}>
              <button
                style={range === 'all' ? optionButtonActiveStyle : optionButtonBaseStyle}
                onClick={() => setRange('all')}
              >
                全部分镜
              </button>
              <button
                style={range === 'current' ? optionButtonActiveStyle : optionButtonBaseStyle}
                onClick={() => setRange('current')}
                disabled={!currentChapterId}
              >
                当前章节
              </button>
            </div>
          </div>
        )}

        {/* Include images toggle (PDF only) */}
        {format === 'pdf' && (
          <div style={checkboxContainerStyle}>
            {includeImages ? (
              <Image size={20} style={{ color: 'var(--color-accent)' }} />
            ) : (
              <ImageOff size={20} style={{ color: 'var(--color-workspace-secondary)' }} />
            )}
            <label style={{ flex: 1, fontSize: 'var(--text-base)', color: 'var(--color-workspace-text)', cursor: 'pointer' }}>
              包含图片
            </label>
            <input
              type="checkbox"
              checked={includeImages}
              onChange={(e) => setIncludeImages(e.target.checked)}
              style={checkboxStyle}
            />
          </div>
        )}

        {/* Export button */}
        <button
          style={exporting || canExportCurrent ? exportButtonDisabledStyle : exportButtonStyle}
          onClick={handleExport}
          disabled={exporting || canExportCurrent}
        >
          {exporting ? (
            <>
              <Loader2 size={20} className="animate-spin" />
              正在导出...
            </>
          ) : (
            '开始导出'
          )}
        </button>

        {/* Info text */}
        <p style={{ margin: 'var(--spacing-3) 0 0', fontSize: 'var(--text-xs)', color: 'var(--color-workspace-secondary)', textAlign: 'center' }}>
          {format === 'pdf' ? 'PDF 格式包含封面、页码和分镜详情' : 'CSV 格式可用 Excel 或 Google Sheets 打开'}
        </p>
      </div>
    </div>
  );
}
