import { useEffect, useState } from 'react';
import api from '../../api/client';

type FeedbackType = 'feedback' | 'bug' | 'feature';

const TYPE_OPTIONS: { value: FeedbackType; label: string }[] = [
  { value: 'feedback', label: '反馈' },
  { value: 'bug', label: '缺陷' },
  { value: 'feature', label: '功能建议' },
];

export default function FeedbackButton() {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<FeedbackType>('feedback');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<{ show: boolean; message: string; error?: boolean }>({
    show: false,
    message: '',
  });

  useEffect(() => {
    const openFeedback = () => setOpen(true);
    window.addEventListener('feedback:open', openFeedback);
    return () => window.removeEventListener('feedback:open', openFeedback);
  }, []);

  const showToast = (message: string, error = false) => {
    setToast({ show: true, message, error });
    setTimeout(() => setToast({ show: false, message: '' }), 3000);
  };

  const handleSubmit = async () => {
    if (!title.trim() || !content.trim()) return;
    setSubmitting(true);
    try {
      const res = await api.post<any>('/comic/v2/feedback', { type, title: title.trim(), content: content.trim() });
      if (res.ok) {
        showToast('反馈已提交，感谢您的建议！');
        setTitle('');
        setContent('');
        setType('feedback');
        setOpen(false);
      } else {
        showToast(res.error || '提交失败，请稍后重试', true);
      }
    } catch {
      showToast('网络错误，请稍后重试', true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      {/* Floating button */}
      <button
        className="app-feedback-button"
        onClick={() => setOpen(true)}
        style={{
          position: 'fixed',
          // Keep the floating control above the chat composer so it cannot
          // intercept the composer send button.
          bottom: 96,
          right: 24,
          zIndex: 100,
          padding: 'var(--spacing-3) var(--spacing-5)',
          borderRadius: 'var(--r-full)',
          border: 'none',
          background: 'var(--color-accent)',
          color: 'var(--color-accent-contrast)',
          fontSize: 'var(--text-base)',
          fontWeight: 600,
          cursor: 'pointer',
          boxShadow: 'var(--shadow-md)',
          transition: 'opacity 0.15s, transform 0.15s',
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--spacing-2)',
        }}
        onMouseEnter={(e) => {
          (e.currentTarget as HTMLButtonElement).style.opacity = '0.9';
          (e.currentTarget as HTMLButtonElement).style.transform = 'translateY(-1px)';
        }}
        onMouseLeave={(e) => {
          (e.currentTarget as HTMLButtonElement).style.opacity = '1';
          (e.currentTarget as HTMLButtonElement).style.transform = 'translateY(0)';
        }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
        反馈
      </button>

      {/* Toast */}
      {toast.show && (
        <div
          style={{
            position: 'fixed',
            bottom: 80,
            right: 24,
            zIndex: 200,
            padding: 'var(--spacing-3) var(--spacing-5)',
            borderRadius: 'var(--r-md)',
            background: toast.error
              ? 'var(--color-danger)'
              : 'var(--color-success)',
            color: 'var(--color-on-solid)',
            fontSize: 'var(--text-base)',
            fontWeight: 500,
            boxShadow: 'var(--shadow-md)',
            animation: 'fadeIn 0.2s ease-out',
          }}
        >
          {toast.message}
        </div>
      )}

      {/* Modal */}
      {open && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'var(--color-bg-elevated)',
            backdropFilter: 'blur(4px)',
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div
            style={{
              background: 'var(--color-workspace-panel)',
              border: '1px solid var(--color-workspace-border)',
              borderRadius: 'var(--r-xl)',
              padding: 'var(--spacing-6)',
              width: '90%',
              maxWidth: 480,
              boxShadow: 'var(--shadow-lg)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--spacing-4)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <h3
                style={{
                  margin: 0,
                  fontSize: 'var(--text-lg)',
                  fontWeight: 700,
                  color: 'var(--color-workspace-text)',
                }}
              >
                提交反馈
              </h3>
              <button
                onClick={() => setOpen(false)}
                style={{
                  padding: 'var(--spacing-1) var(--spacing-3)',
                  borderRadius: 'var(--r-sm)',
                  border: '1px solid var(--color-workspace-border)',
                  background: 'transparent',
                  color: 'var(--color-workspace-secondary)',
                  cursor: 'pointer',
                  fontSize: 'var(--text-base)',
                }}
              >
                x
              </button>
            </div>

            {/* Type selector */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-2)' }}>
              <label
                style={{
                  fontSize: 'var(--text-xs)',
                  fontWeight: 600,
                  color: 'var(--color-workspace-secondary)',
                }}
              >
                反馈类型
              </label>
              <div style={{ display: 'flex', gap: 'var(--spacing-2)' }}>
                {TYPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => setType(opt.value)}
                    style={{
                      padding: 'var(--spacing-2) var(--spacing-4)',
                      borderRadius: 'var(--r-xl)',
                      border: type === opt.value
                        ? '2px solid var(--color-accent)'
                        : '1px solid var(--color-workspace-border)',
                      background: type === opt.value
                        ? 'var(--color-accent-muted)'
                        : 'transparent',
                      color: type === opt.value
                        ? 'var(--color-accent)'
                        : 'var(--color-workspace-secondary)',
                      cursor: 'pointer',
                      fontSize: 'var(--text-base)',
                      fontWeight: type === opt.value ? 600 : 400,
                      transition: 'all 0.15s',
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Title */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-2)' }}>
              <label
                style={{
                  fontSize: 'var(--text-xs)',
                  fontWeight: 600,
                  color: 'var(--color-workspace-secondary)',
                }}
              >
                标题
              </label>
              <input
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="简要描述你的问题或建议"
                style={{
                  width: '100%',
                  padding: 'var(--spacing-3) var(--spacing-4)',
                  borderRadius: 'var(--r-md)',
                  border: '1px solid var(--color-workspace-border)',
                  background: 'var(--color-workspace-input)',
                  color: 'var(--color-workspace-text)',
                  fontSize: 'var(--text-base)',
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            {/* Content */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-2)' }}>
              <label
                style={{
                  fontSize: 'var(--text-xs)',
                  fontWeight: 600,
                  color: 'var(--color-workspace-secondary)',
                }}
              >
                详细内容
              </label>
              <textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="请详细描述你的反馈内容..."
                rows={5}
                style={{
                  width: '100%',
                  padding: 'var(--spacing-3) var(--spacing-4)',
                  borderRadius: 'var(--r-md)',
                  border: '1px solid var(--color-workspace-border)',
                  background: 'var(--color-workspace-input)',
                  color: 'var(--color-workspace-text)',
                  fontSize: 'var(--text-base)',
                  outline: 'none',
                  resize: 'vertical',
                  fontFamily: 'inherit',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            {/* Submit */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--spacing-3)', marginTop: 'var(--spacing-1)' }}>
              <button
                onClick={() => setOpen(false)}
                style={{
                  padding: 'var(--spacing-2) var(--spacing-5)',
                  borderRadius: 'var(--r-md)',
                  border: '1px solid var(--color-workspace-border)',
                  background: 'transparent',
                  color: 'var(--color-workspace-secondary)',
                  cursor: 'pointer',
                  fontSize: 'var(--text-base)',
                }}
              >
                取消
              </button>
              <button
                onClick={handleSubmit}
                disabled={submitting || !title.trim() || !content.trim()}
                style={{
                  padding: 'var(--spacing-2) var(--spacing-5)',
                  borderRadius: 'var(--r-md)',
                  border: 'none',
                  background:
                    submitting || !title.trim() || !content.trim()
                      ? 'var(--color-choice-border)'
                      : 'var(--color-accent)',
                  color: 'var(--color-accent-contrast)',
                  cursor:
                    submitting || !title.trim() || !content.trim()
                      ? 'not-allowed'
                      : 'pointer',
                  fontSize: 'var(--text-base)',
                  fontWeight: 600,
                  transition: 'opacity 0.15s',
                }}
              >
                {submitting ? '提交中...' : '提交'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
