import { useState, useEffect, useCallback } from 'react';
import { X, Copy, Link, Check, Trash2, Clock, Globe, Lock, Share2 } from 'lucide-react';
import api from '../../../api/client';

interface ShareLinkItem {
  id: string;
  token: string;
  url: string;
  isEditable: boolean;
  expiresIn: number | null;
  createdAt: number;
}

interface ShareDialogProps {
  projectId: string;
  onClose: () => void;
}

const EXPIRY_OPTIONS: { label: string; value: number | null }[] = [
  { label: '1 小时', value: 1 },
  { label: '24 小时', value: 24 },
  { label: '7 天', value: 168 },
  { label: '永久', value: null },
];

export default function ShareDialog({ projectId, onClose }: ShareDialogProps) {
  const [isEditable, setIsEditable] = useState(false);
  const [expiresIn, setExpiresIn] = useState<number | null>(24);
  const [creating, setCreating] = useState(false);
  const [links, setLinks] = useState<ShareLinkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; error?: boolean } | null>(null);

  const showToast = (message: string, error = false) => {
    setToast({ message, error });
    setTimeout(() => setToast(null), 2500);
  };

  const loadLinks = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const res = await api.listShareLinks(projectId);
      if (res.code === 0 && Array.isArray(res.data)) {
        setLinks(res.data.map((item: any) => ({
          id: item.id,
          token: item.token,
          url: `${window.location.origin}/share/${item.token}`,
          isEditable: item.isEditable ?? false,
          expiresIn: item.expiresIn ?? null,
          createdAt: item.createdAt ?? Date.now(),
        })));
      }
    } catch {
      // 静默失败
    }
    setLoading(false);
  }, [projectId]);

  useEffect(() => {
    loadLinks();
  }, [loadLinks]);

  const handleCreate = async () => {
    setCreating(true);
    try {
      const res = await api.createShareLink(projectId, { isEditable, expiresIn });
      if (res.code === 0 && res.data) {
        showToast('分享链接已生成');
        await loadLinks();
      } else {
        showToast(res.message || '生成失败', true);
      }
    } catch {
      showToast('网络错误', true);
    }
    setCreating(false);
  };

  const handleCopy = async (link: ShareLinkItem) => {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopiedId(link.id);
      setTimeout(() => setCopiedId(null), 1500);
      showToast('链接已复制到剪贴板');
    } catch {
      showToast('复制失败', true);
    }
  };

  const handleDelete = async (linkId: string) => {
    try {
      const res = await api.deleteShareLink(projectId, linkId);
      if (res.code === 0) {
        setLinks((prev) => prev.filter((l) => l.id !== linkId));
        showToast('链接已删除');
      } else {
        showToast(res.message || '删除失败', true);
      }
    } catch {
      showToast('网络错误', true);
    }
  };

  const formatExpiry = (hours: number | null): string => {
    if (hours === null) return '永久';
    if (hours < 24) return `${hours} 小时`;
    return `${Math.floor(hours / 24)} 天`;
  };

  const formatDate = (ts: number): string => {
    return new Date(ts).toLocaleString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'var(--color-bg-elevated)', backdropFilter: 'blur(4px)',
      }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        style={{
          background: 'var(--color-workspace-panel)',
          border: '1px solid var(--color-workspace-border)',
          borderRadius: 'var(--r-xl)',
          padding: 'var(--spacing-6)',
          width: '90%',
          maxWidth: 480,
          maxHeight: '80vh',
          overflowY: 'auto',
          boxShadow: 'var(--shadow-lg)',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 'var(--spacing-5)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)' }}>
            <Share2 size={20} style={{ color: 'var(--color-accent)' }} />
            <h3 style={{ margin: 0, fontSize: 'var(--text-lg)', fontWeight: 700, color: 'var(--color-workspace-text)' }}>
              分享项目
            </h3>
          </div>
          <button
            onClick={onClose}
            style={{
              width: 28, height: 28, borderRadius: 'var(--r-md)', border: 'none',
              background: 'var(--color-accent-muted)', color: 'var(--color-workspace-secondary)',
    cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}
          >
            <X size={14} />
          </button>
        </div>

        {/* Toast */}
        {toast && (
          <div style={{
            padding: 'var(--spacing-2) var(--spacing-3)', marginBottom: 'var(--spacing-3)', borderRadius: 'var(--r-md)',
            background: toast.error ? 'var(--color-status-danger-muted)' : 'var(--color-success-muted)',
            color: toast.error ? 'var(--color-danger)' : 'var(--color-success)',
            fontSize: 'var(--text-xs)', display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)',
          }}>
            {toast.error ? <X size={12} /> : <Check size={12} />}
            {toast.message}
          </div>
        )}

        {/* Create new link */}
        <div style={{ marginBottom: 'var(--spacing-5)', padding: 'var(--spacing-4)', borderRadius: 'var(--r-lg)', background: 'var(--color-accent-muted)', border: '1px solid var(--color-workspace-border)' }}>
          <div style={{ fontSize: 'var(--text-base)', fontWeight: 600, color: 'var(--color-workspace-text)', marginBottom: 'var(--spacing-3)' }}>
            生成新链接
          </div>

          {/* Permission toggle */}
          <div style={{ display: 'flex', gap: 'var(--spacing-2)', marginBottom: 'var(--spacing-3)' }}>
            <button
              onClick={() => setIsEditable(false)}
              style={{
                flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--spacing-2)',
                padding: 'var(--spacing-2) var(--spacing-3)', borderRadius: 'var(--r-md)', fontSize: 'var(--text-xs)', fontWeight: 500,
                border: !isEditable ? '2px solid var(--color-accent)' : '1px solid var(--color-workspace-border)',
                background: !isEditable ? 'var(--color-accent-muted)' : 'transparent',
                color: !isEditable ? 'var(--color-accent)' : 'var(--color-workspace-secondary)',
                cursor: 'pointer', transition: 'all 0.15s',
              }}
            >
              <Globe size={14} />
              仅查看
            </button>
            <button
              onClick={() => setIsEditable(true)}
              style={{
                flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--spacing-2)',
                padding: 'var(--spacing-2) var(--spacing-3)', borderRadius: 'var(--r-md)', fontSize: 'var(--text-xs)', fontWeight: 500,
                border: isEditable ? '2px solid var(--color-accent)' : '1px solid var(--color-workspace-border)',
                background: isEditable ? 'var(--color-accent-muted)' : 'transparent',
                color: isEditable ? 'var(--color-accent)' : 'var(--color-workspace-secondary)',
                cursor: 'pointer', transition: 'all 0.15s',
              }}
            >
              <Lock size={14} />
              可编辑
            </button>
          </div>

          {/* Expiry selector */}
          <div style={{ display: 'flex', gap: 'var(--spacing-2)', marginBottom: 'var(--spacing-3)', flexWrap: 'wrap' }}>
            {EXPIRY_OPTIONS.map((opt) => (
              <button
                key={String(opt.value)}
                onClick={() => setExpiresIn(opt.value)}
                style={{
                  padding: 'var(--spacing-1) var(--spacing-3)', borderRadius: 'var(--r-xl)', fontSize: 'var(--text-xs)', fontWeight: 500,
                  border: expiresIn === opt.value ? '2px solid var(--color-accent)' : '1px solid var(--color-workspace-border)',
                  background: expiresIn === opt.value ? 'var(--color-accent-muted)' : 'transparent',
                  color: expiresIn === opt.value ? 'var(--color-accent)' : 'var(--color-workspace-secondary)',
                  cursor: 'pointer', transition: 'all 0.15s',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)' }}>
                  <Clock size={12} />
                  {opt.label}
                </div>
              </button>
            ))}
          </div>

          <button
            onClick={handleCreate}
            disabled={creating}
            style={{
              width: '100%', padding: 'var(--spacing-3)', borderRadius: 'var(--r-md)', border: 'none',
              background: 'var(--color-accent)',
              color: 'var(--color-accent-contrast)', fontSize: 'var(--text-base)', fontWeight: 600,
              cursor: creating ? 'wait' : 'pointer', opacity: creating ? 0.6 : 1,
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--spacing-2)',
            }}
          >
            {creating ? (
              <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)' }}>
                <span style={{ width: 14, height: 14, border: '2px solid var(--color-border-default)', borderTopColor: 'var(--color-accent)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                生成中...
              </span>
            ) : (
              <><Link size={14} /> 生成分享链接</>
            )}
          </button>
        </div>

        {/* Link list */}
        <div>
          <div style={{ fontSize: 'var(--text-base)', fontWeight: 600, color: 'var(--color-workspace-text)', marginBottom: 'var(--spacing-2)' }}>
            已生成的链接 ({links.length})
          </div>
          {loading ? (
            <div style={{ textAlign: 'center', padding: 'var(--spacing-4)', color: 'var(--color-workspace-secondary)', fontSize: 'var(--text-xs)' }}>
              加载中...
            </div>
          ) : links.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 'var(--spacing-4)', color: 'var(--color-workspace-secondary)', fontSize: 'var(--text-xs)' }}>
              暂无分享链接
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-2)' }}>
              {links.map((link) => (
                <div
                  key={link.id}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)',
                    padding: 'var(--spacing-3) var(--spacing-3)', borderRadius: 'var(--r-md)',
                    background: 'var(--color-accent-muted)',
                    border: '1px solid var(--color-workspace-border)',
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', marginBottom: 2 }}>
                      <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-accent)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {link.url}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', fontSize: 'var(--text-xs)', color: 'var(--color-workspace-secondary)' }}>
                      <span>{link.isEditable ? '可编辑' : '仅查看'}</span>
                      <span>有效期: {formatExpiry(link.expiresIn)}</span>
                      <span>{formatDate(link.createdAt)}</span>
                    </div>
                  </div>
                  <button
                    onClick={() => handleCopy(link)}
                    title="复制链接"
                    style={{
                      width: 28, height: 28, borderRadius: 'var(--r-sm)', border: 'none',
                      background: copiedId === link.id ? 'var(--color-success-muted)' : 'var(--color-accent-muted)',
            color: copiedId === link.id ? 'var(--color-accent)' : 'var(--color-workspace-secondary)',
                      cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {copiedId === link.id ? <Check size={12} /> : <Copy size={12} />}
                  </button>
                  <button
                    onClick={() => handleDelete(link.id)}
                    title="删除链接"
                    style={{
                      width: 28, height: 28, borderRadius: 'var(--r-sm)', border: 'none',
                      background: 'var(--color-accent-muted)',
                    }}
                    onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.color = 'var(--color-danger)'; }}
                    onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.color = ''; }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
