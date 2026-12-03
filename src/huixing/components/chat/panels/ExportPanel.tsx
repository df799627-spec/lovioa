import React, { useState, useEffect, useRef } from 'react';
import { Download, FileVideo, FileText, Share2, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import api from '../../../api/client';
import { useAuthStore } from '../../../store/useAuthStore';
import { canAccessFeature } from '../../../lib/featureFlags';
import ShareDialog from './ShareDialog';
import PreviewHeaderPortal from './PreviewHeaderPortal';

export interface ExportFormat {
  id: string;
  label: string;
  description: string;
  icon: 'FileVideo' | 'FileText';
}

export interface ExportStep {
  label: string;
  status: 'pending' | 'running' | 'done' | 'error';
  message?: string;
}

export interface ExportPanelProps {
  previewHeaderTarget?: Element | null;
  title?: string;
  formats?: ExportFormat[];
  downloadUrl?: string;
  fileSize?: string;
  onExport?: (formatId: string) => void;
  onDownload?: () => void;
  onShare?: () => void;
  projectId?: string;
  chapterCount?: number;
  shotCount?: number;
}

const DEFAULT_FORMATS: ExportFormat[] = [
  { id: 'mp4', label: 'MP4', description: '高清视频文件', icon: 'FileVideo' },
  { id: 'pdf', label: 'PDF 剧本', description: '剧本转 PDF 文档', icon: 'FileText' },
  { id: 'csv', label: 'CSV 分镜表', description: '分镜表格导出', icon: 'FileText' },
];

type ExportIcon = React.ComponentType<React.SVGProps<SVGSVGElement> & { size?: number }>;
const iconMap: Record<string, ExportIcon> = {
  FileVideo, FileText,
};

// 格式 → 步骤描述映射
const FORMAT_STEPS: Record<string, ExportStep[]> = {
  mp4: [
    { label: '合成视频', status: 'pending' },
    { label: '编码压缩', status: 'pending' },
    { label: '生成下载链接', status: 'pending' },
  ],
  pdf: [
    { label: '排版剧本', status: 'pending' },
    { label: '生成 PDF', status: 'pending' },
    { label: '生成下载链接', status: 'pending' },
  ],
  csv: [
    { label: '整理分镜数据', status: 'pending' },
    { label: '生成 CSV', status: 'pending' },
    { label: '生成下载链接', status: 'pending' },
  ],
};

const ExportPanel: React.FC<ExportPanelProps> = ({
  previewHeaderTarget,
  title,
  formats,
  downloadUrl,
  fileSize,
  onExport,
  onDownload,
  onShare,
  projectId,
  chapterCount,
  shotCount,
}) => {
  const [selectedFormat, setSelectedFormat] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [localDownloadUrl, setLocalDownloadUrl] = useState<string | null>(null);
  const [localFileSize, setLocalFileSize] = useState<string | null>(null);
  const [exportSteps, setExportSteps] = useState<ExportStep[]>([]);
  const [exportProgress, setExportProgress] = useState(0);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number; label: string } | null>(null);
  const [showShareDialog, setShowShareDialog] = useState(false);
  const user = useAuthStore((s) => s.user);
  const userTier = user?.subscriptionTier ?? 'free';
  const supportedFormats = new Set(['mp4', 'pdf', 'csv']);
  const safeFormats = (formats || DEFAULT_FORMATS).filter((format) => supportedFormats.has(format.id));
  const hasChapters = chapterCount == null || chapterCount > 0;
  const hasShots = shotCount == null || shotCount > 0;
  const hasExport = Boolean(downloadUrl || localDownloadUrl);
  const progressTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const canExportFormat = (formatId: string) => {
    if (formatId === 'pdf') return hasChapters;
    if (formatId === 'csv' || formatId === 'mp4') return hasShots;
    return true;
  };
  const batchFormats = ['pdf', 'csv'].filter(canExportFormat);

  const unavailableReason = (formatId: string) => {
    if (formatId === 'pdf') return '需要章节';
    if (formatId === 'csv') return '需要镜头';
    if (formatId === 'mp4') return '需要镜头';
    return '当前项目暂无可导出内容';
  };

  // 模拟步骤推进的进度动画
  const startStepProgress = (steps: ExportStep[]) => {
    setExportSteps(steps.map((s, i) => i === 0 ? { ...s, status: 'running' } : s));
    setExportProgress(0);
    let stepIdx = 0;
    const totalSteps = steps.length;
    if (progressTimerRef.current) clearInterval(progressTimerRef.current);
    // 每步用不同速度推进
    progressTimerRef.current = setInterval(() => {
      setExportProgress((prev) => {
        const stepProgress = 60 / totalSteps; // 每步占 60%
        const stepBase = stepIdx * stepProgress;
        const stepElapsed = prev - stepBase;
        if (stepElapsed >= 50) {
          // 标记当前步完成，进入下一步
          setExportSteps((prevSteps) =>
            prevSteps.map((s, i) =>
              i === stepIdx ? { ...s, status: 'done' as const }
                : i === stepIdx + 1 ? { ...s, status: 'running' as const }
                : s
            )
          );
          stepIdx++;
          if (stepIdx >= totalSteps) {
            if (progressTimerRef.current) clearInterval(progressTimerRef.current);
            return 100;
          }
          return stepBase + stepProgress;
        }
        return prev + 1 + Math.random() * 2;
      });
    }, 300);
  };

  const stopStepProgress = () => {
    if (progressTimerRef.current) {
      clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
    setExportProgress(100);
    setExportSteps((prev) => prev.map((s) => ({ ...s, status: 'done' as const })));
    setTimeout(() => {
      setExportSteps([]);
      setExportProgress(0);
    }, 1500);
  };

  // 单格式导出
  useEffect(() => {
    if (!selectedFormat || !projectId || exporting) return;
    const doExport = async () => {
      setExporting(true);
      setExportError(null);
      const steps = FORMAT_STEPS[selectedFormat] || [
        { label: `正在导出 ${selectedFormat.toUpperCase()}`, status: 'pending' as const },
        { label: '生成下载链接', status: 'pending' as const },
      ];
      startStepProgress(steps);
      try {
        onExport?.(selectedFormat);
        let res: any;
        if (selectedFormat === 'mp4') {
          const generation = await api.generateAnimatic(projectId, {});
          const generationId = String(
            generation.data?.id
              ?? generation.data?.generation_id
              ?? generation.data?.generationId
              ?? '',
          );
          if (!generationId) throw new Error('视频生成任务创建失败');
          let result: any = null;
          for (let attempt = 0; attempt < 60; attempt += 1) {
            await new Promise((resolve) => setTimeout(resolve, 2000));
            const status = await api.getAnimaticStatus(projectId, generationId);
            if (String(status.data?.status ?? '').toLowerCase() === 'error') {
              throw new Error(status.message || '视频生成失败');
            }
            if (String(status.data?.status ?? '').toLowerCase() === 'completed') {
              result = await api.getAnimaticResult(projectId, generationId);
              break;
            }
          }
          const videoUrl = String(result?.data?.videoUrl ?? result?.data?.video_url ?? '').trim();
          if (!videoUrl) throw new Error('视频生成超时或没有下载地址');
          res = { code: 0, data: { downloadUrl: videoUrl, filename: `animatic_${projectId}.mp4` } };
        } else {
          res = await api.exportProject(projectId, selectedFormat);
        }
        if (res.code === 0 && res.data) {
          const data = res.data as any;
          const url = data.downloadUrl || data.url || '';
          const size = data.fileSize ? formatFileSize(data.fileSize) : null;
          if (url) {
            setLocalDownloadUrl(url);
            setLocalFileSize(size);
          }
          stopStepProgress();
        } else {
          try {
            const dlRes = await api.downloadExportProject(projectId, selectedFormat);
            if (dlRes.code === 0 && dlRes.data) {
              const data = dlRes.data as any;
              setLocalDownloadUrl(data.downloadUrl || data.url || '');
              setLocalFileSize(data.fileSize ? formatFileSize(data.fileSize) : null);
              stopStepProgress();
            } else {
              setExportError(dlRes.message || '导出失败');
              setExportSteps((prev) => prev.map((s) => s.status === 'running' ? { ...s, status: 'error' as const, message: dlRes.message } : s));
            }
          } catch (dlErr: any) {
            setExportError(dlErr?.message || '导出下载失败');
            setExportSteps((prev) => prev.map((s) => s.status === 'running' ? { ...s, status: 'error' as const, message: dlErr.message } : s));
          }
        }
      } catch (err: any) {
        setExportError(err?.message || '导出请求失败');
        setExportSteps((prev) => prev.map((s) => s.status === 'running' ? { ...s, status: 'error' as const, message: err.message } : s));
      } finally {
        setExporting(false);
      }
    };
    doExport();
  }, [selectedFormat, projectId]);

  return (
    <div className="export-preview-panel">
      <PreviewHeaderPortal target={previewHeaderTarget}>
        <div className="preview-panel-inline-header">
          <span className="preview-panel-inline-title">
            {title || '导出'}
          </span>
          {exporting && <Loader2 size={14} className="is-spinning" />}
          {hasExport && (fileSize || localFileSize) && (
            <span className="preview-panel-inline-meta">{fileSize || localFileSize}</span>
          )}
        </div>
      </PreviewHeaderPortal>

      <div className="export-preview-panel__formats">
        {safeFormats.map((fmt) => {
          const Icon = iconMap[fmt.icon] || Download;
          const isSelected = selectedFormat === fmt.id;
          const formatAvailable = canExportFormat(fmt.id);

          return (
            <button
              key={fmt.id}
              onClick={() => {
                if (exporting || !formatAvailable) return;
                // Check feature gate
                const gateKey = fmt.id === 'mp4' ? 'export_hd' : fmt.id === 'pdf' ? 'export_pdf' : fmt.id === 'csv' ? 'export_csv' : null;
                if (gateKey && !canAccessFeature(gateKey, userTier)) {
                  setExportError(`该功能需要升级订阅。${fmt.id === 'mp4' ? '免费版仅支持 720p 导出' : ''}`);
                  return;
                }
                setSelectedFormat(fmt.id);
                setExportError(null);
              }}
              disabled={exporting || !formatAvailable}
              aria-disabled={!formatAvailable}
              title={!formatAvailable ? unavailableReason(fmt.id) : undefined}
              className={`export-preview-panel__format${isSelected ? ' is-selected' : ''}${!formatAvailable ? ' is-unavailable' : ''}`}
            >
              <Icon size={22} />
              <span className="export-preview-panel__format-label">{fmt.label}</span>
              <span className="export-preview-panel__format-description">{fmt.description}</span>
            </button>
          );
        })}
      </div>

      {/* 导出进度步骤指示器 */}
      {exporting && exportSteps.length > 0 && (
        <div className="export-preview-panel__progress">
          <div className="export-preview-panel__progress-label">
            {batchProgress ? `批量导出 (${batchProgress.current}/${batchProgress.total})` : '导出中...'}
          </div>
          <div className="export-preview-panel__progress-track">
            <div className="export-preview-panel__progress-value" style={{ transform: `scaleX(${Math.min(1, exportProgress / 100)})` }} />
          </div>
          <div className="export-preview-panel__steps">
            {exportSteps.map((step, i) => (
              <div key={i} className={`export-preview-panel__step is-${step.status}`}>
                {step.status === 'done' ? <CheckCircle2 size={12} /> : step.status === 'error' ? <AlertCircle size={12} /> : step.status === 'running' ? <Loader2 size={12} className="is-spinning" /> : <span className="export-preview-panel__step-pending" />}
                <span>{step.label}</span>
                {step.message && <small>{step.message}</small>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 批量导出进度指示器 */}
      {batchProgress && (
        <div className="export-preview-panel__batch-progress">
          <div>
            <Loader2 size={14} className="is-spinning" />
            <span>{batchProgress.label}</span>
            <small>{batchProgress.current}/{batchProgress.total}</small>
          </div>
        </div>
      )}

      {/* 导出错误提示 */}
      {exportError && (
        <div className="export-preview-panel__error">
          <AlertCircle size={14} />
          <span>{exportError}</span>
          {exportError.includes('升级') && (
            <a href="/vip">
              升级订阅
            </a>
          )}
        </div>
      )}

      {/* 导出完成后的操作 */}
      {(hasExport && !exporting) && (
        <div className="export-preview-panel__actions">
          {onDownload && (
            <button onClick={() => {
              if (localDownloadUrl) {
                const a = document.createElement('a');
                a.href = localDownloadUrl;
                a.download = `export_${projectId || 'project'}`;
                a.click();
              }
              onDownload?.();
            }} className="export-preview-panel__action export-preview-panel__action--primary">
              <Download size={14} /> 下载
            </button>
          )}
          {onShare && localDownloadUrl && (
            <button onClick={async () => {
              try {
                await navigator.clipboard.writeText(localDownloadUrl);
                onShare?.();
                setShowShareDialog(true);
              } catch {}
            }} className="export-preview-panel__action">
              <Share2 size={14} /> 分享链接
            </button>
          )}
          <button
            onClick={() => { setSelectedFormat(null); setLocalDownloadUrl(null); setLocalFileSize(null); }}
            className="export-preview-panel__action export-preview-panel__action--secondary"
          >
            继续导出
          </button>
        </div>
      )}

      {!hasExport && !exporting && !exportError && (
        <div className="export-preview-panel__empty">
          <p>
            选择一个格式开始导出
          </p>
          <div className="export-preview-panel__batch">
          <button
            onClick={async () => {
                if (!projectId || exporting || batchFormats.length === 0) return;
                setExporting(true);
                setExportError(null);
                const batchSteps = batchFormats.map((format) => ({
                  label: format === 'pdf' ? '生成 PDF 剧本' : '生成 CSV 分镜表',
                  status: 'pending' as const,
                }));
                startStepProgress(batchSteps);
                try {
                  for (let i = 0; i < batchFormats.length; i++) {
                    const fmt = batchFormats[i];
                    setBatchProgress({ current: i + 1, total: batchFormats.length, label: `正在导出 ${fmt.toUpperCase()}...` });
                    const res = await api.exportProject(projectId, fmt);
                    if (res.code === 0 && res.data) {
                      const data = res.data as any;
                      const url = data.downloadUrl || data.url || '';
                      if (url) {
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `export_${projectId}_${fmt}.${fmt}`;
                        a.click();
                      }
                    }
                  }
                  stopStepProgress();
                } catch (err: any) {
                  setExportError(err?.message || '批量导出失败');
                  setExportSteps((prev) => prev.map((s) => s.status === 'running' ? { ...s, status: 'error' as const } : s));
                } finally {
                  setExporting(false);
                  setBatchProgress(null);
                }
              }}
              disabled={exporting || batchFormats.length === 0}
              className="export-preview-panel__batch-action"
              title={batchFormats.length === 0 ? '当前没有可导出的章节或镜头' : undefined}
            >
              {exporting ? <Loader2 size={14} className="is-spinning" /> : <Download size={14} />}
              {exporting ? '导出中...' : `一键导出 (${batchFormats.map((format) => format.toUpperCase()).join(' + ') || '暂无格式'})`}
            </button>
          </div>
        </div>
      )}

      {showShareDialog && projectId && (
        <ShareDialog
          projectId={typeof projectId === 'string' && projectId !== 'current' ? projectId : ''}
          onClose={() => setShowShareDialog(false)}
        />
      )}
    </div>
  );
};

export default ExportPanel;

/** 格式化文件大小 */
function formatFileSize(bytes: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
