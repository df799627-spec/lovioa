import Select from '../ui/Select.tsx';
import { useState, useEffect } from 'react';
import { X, Link, Copy, Trash2, Clock, Edit3, Eye } from 'lucide-react';
import { useProjectStore } from '../../store/useProjectStore';
import ConfirmDialog from '../ConfirmDialog';
import { useToast } from '../Toast';

interface ShareDialogProps {
  open: boolean;
  onClose: () => void;
}

const EXPIRY_OPTIONS = [
  { label: '24小时', value: 24 },
  { label: '7天', value: 24 * 7 },
  { label: '30天', value: 24 * 30 },
  { label: '永久', value: null },
];

export function ShareDialog({ open, onClose }: ShareDialogProps) {
  const { project, shareLinks, loadShareLinks, createShareLink, deleteShareLink } = useProjectStore();
  const [isEditable, setIsEditable] = useState(false);
  const [expiresIn, setExpiresIn] = useState<number | null>(24 * 7);
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; token: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (open && project) {
      loadShareLinks();
    }
  }, [open, project, loadShareLinks]);

  if (!open) return null;

  const handleCreate = async () => {
    if (!project) return;
    setCreating(true);
    try {
      const link = await createShareLink({ isEditable, expiresIn });
      if (link) {
        await copyToClipboard(link.token);
      }
    } finally {
      setCreating(false);
    }
  };

  const copyToClipboard = async (token: string) => {
    const shareUrl = `${window.location.origin}/share/${token}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedId(token);
      setTimeout(() => setCopiedId(null), 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  };

  const requestDelete = (linkId: string, token: string) => {
    setDeleteTarget({ id: linkId, token });
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const deleted = await deleteShareLink(deleteTarget.id);
    setDeleting(false);
    setDeleteTarget(null);
    if (deleted) toast.success('分享链接已删除');
    else toast.error('分享链接删除失败，请重试');
  };

  const formatExpiry = (expiresAt: string | null) => {
    if (!expiresAt) return '永久有效';
    const date = new Date(expiresAt);
    const now = new Date();
    const diff = date.getTime() - now.getTime();
    if (diff < 0) return '已过期';
    const days = Math.ceil(diff / (1000 * 60 * 60 * 24));
    if (days === 1) return '1天后过期';
    return `${days}天后过期`;
  };

  return (
    <div className="fixed inset-0 bg-[var(--color-overlay-soft)] flex items-center justify-center z-50">
      <div className="bg-[var(--color-bg-primary)] rounded-[var(--r-sm)] shadow-xl w-full max-w-md mx-4">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-[var(--color-border-default)]">
          <h2 className="text-lg font-semibold text-[var(--color-text-primary)]">分享项目</h2>
          <button
            onClick={onClose}
            className="p-1 hover:bg-[var(--color-bg-hover)] rounded-[var(--r-sm)]"
          >
            <X className="w-5 h-5 text-[var(--color-text-tertiary)]" />
          </button>
        </div>

        {/* Create new share link */}
        <div className="p-4 space-y-4 border-b border-[var(--color-border-default)]">
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 text-base text-[var(--color-text-secondary)]">
              <input
                type="radio"
                name="permission"
                checked={!isEditable}
                onChange={() => setIsEditable(false)}
                className="text-[var(--color-info)]"
              />
              <Eye className="w-4 h-4" />
              只读
            </label>
            <label className="flex items-center gap-2 text-base text-[var(--color-text-secondary)]">
              <input
                type="radio"
                name="permission"
                checked={isEditable}
                onChange={() => setIsEditable(true)}
                className="text-[var(--color-info)]"
              />
              <Edit3 className="w-4 h-4" />
              可编辑
            </label>
          </div>

          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[var(--color-text-tertiary)]" />
            <Select
              value={expiresIn === null ? 'permanent' : expiresIn}
              onChange={(e) => setExpiresIn(e.target.value === 'permanent' ? null : Number(e.target.value))}
              className="flex-1 text-base border rounded-[var(--r-sm)] px-3 py-1.5 bg-[var(--color-bg-secondary)] border-[var(--color-border-default)] text-[var(--color-text-primary)]"
            >
              {EXPIRY_OPTIONS.map((opt) => (
                <option key={opt.label} value={opt.value ?? 'permanent'}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>

          <button
            onClick={handleCreate}
            disabled={creating}
            className="w-full flex items-center justify-center gap-2 bg-[var(--color-info)] hover:bg-[var(--color-action-hover)] text-[var(--color-on-solid)] py-2 px-4 rounded-[var(--r-sm)] text-base font-medium disabled:opacity-50"
          >
            <Link className="w-4 h-4" />
            {creating ? '创建中...' : '创建分享链接'}
          </button>
        </div>

        {/* Existing share links */}
        <div className="p-4">
          <h3 className="text-base font-medium text-[var(--color-text-secondary)] mb-3">已有分享链接</h3>
          {shareLinks.length === 0 ? (
            <p className="text-base text-[var(--color-text-tertiary)] text-center py-4">暂无分享链接</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {shareLinks.map((link) => (
                <div
                  key={link.id}
                  className="flex items-center justify-between p-3 bg-[var(--color-bg-secondary)] rounded-[var(--r-sm)]"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 text-base">
                      <span className="text-[var(--color-text-secondary)]">
                        {link.isEditable ? '可编辑' : '只读'}
                      </span>
                      <span className="text-[var(--color-text-tertiary)]">·</span>
                      <span className="text-[var(--color-text-tertiary)] text-xs">
                        {formatExpiry(link.expiresAt)}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--color-text-tertiary)] mt-1 truncate">
                      {link.token.slice(0, 8)}...
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => copyToClipboard(link.token)}
                      className="p-1.5 hover:bg-[var(--color-bg-hover)] rounded-[var(--r-sm)] text-[var(--color-text-tertiary)]"
                      title="复制链接"
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => requestDelete(link.id, link.token)}
                      className="p-1.5 hover:bg-[var(--color-bg-hover)] rounded-[var(--r-sm)] text-[var(--color-text-tertiary)]"
                      title="删除"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Copy feedback */}
        {copiedId && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-[var(--color-success)] text-[var(--color-on-solid)] text-base px-4 py-2 rounded-[var(--r-sm)] shadow-lg">
            已复制到剪贴板
          </div>
        )}
      </div>
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除分享链接"
        message={deleteTarget ? `确定删除分享链接“${deleteTarget.token.slice(0, 8)}...”吗？删除后无法恢复。` : ''}
        confirmLabel="删除"
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
    </div>
  );
}

export default ShareDialog;
