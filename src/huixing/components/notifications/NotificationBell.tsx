import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { getUnreadCount, getNotifications, markAsRead, markAllRead } from './notifications';
import type { NotificationItem } from './notifications';
import api from '../../api/client';
import { useAuthStore } from '../../store/useAuthStore';
import {
  APP_PREFERENCES_EVENT,
  getCurrentPreferenceScope,
  getAppPreferences,
  playFeedbackTone,
} from '../../lib/appPreferences';

function BellIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}

export default function NotificationBell() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const authenticated = api.isAuthenticated() || Boolean(user);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const unreadRef = useRef(0);
  const [notificationsEnabled, setNotificationsEnabled] = useState(
    () => getAppPreferences(getCurrentPreferenceScope()).notifications,
  );

  useEffect(() => {
    const refreshPreferences = () => {
      setNotificationsEnabled(getAppPreferences(getCurrentPreferenceScope()).notifications);
    };
    window.addEventListener(APP_PREFERENCES_EVENT, refreshPreferences);
    return () => window.removeEventListener(APP_PREFERENCES_EVENT, refreshPreferences);
  }, []);

  useEffect(() => {
    if (!authenticated) {
      setUnread(0);
      unreadRef.current = 0;
      setNotifications([]);
      return;
    }
    if (!notificationsEnabled) {
      setUnread(0);
      unreadRef.current = 0;
      return;
    }
    fetchUnread();
    const interval = setInterval(fetchUnread, 30000);
    return () => clearInterval(interval);
  }, [authenticated, notificationsEnabled]);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  async function fetchUnread() {
    try {
      const res = await getUnreadCount();
      if (res.ok && res.data) {
        if (res.data.count > unreadRef.current && getAppPreferences(getCurrentPreferenceScope()).notifications) {
          playFeedbackTone();
        }
        unreadRef.current = res.data.count;
        setUnread(res.data.count);
      }
    } catch {
      // ignore
    }
  }

  async function toggle() {
    setOpen(!open);
    if (!open) {
      setLoading(true);
      try {
        const res = await getNotifications(1, 10);
        if (res.ok && res.data) {
          setNotifications(res.data.items || []);
        }
      } finally {
        setLoading(false);
      }
    }
  }

  async function handleClickNotification(n: NotificationItem) {
    await handleRead(n.id);
    // navigate based on link or projectId
    if (n.link) {
      navigate(n.link);
    } else if ((n as any).projectId) {
      navigate('/workspace/' + (n as any).projectId);
    }
    setOpen(false);
  }

  async function handleRead(id: string) {
    await markAsRead(id);
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
    );
    setUnread((prev) => Math.max(0, prev - 1));
  }

  async function handleReadAll() {
    await markAllRead();
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnread(0);
  }

  return (
    <div ref={ref} className="relative">
      <button
        onClick={toggle}
        className="relative p-2 rounded-[var(--r-sm)] hover:bg-[var(--color-workspace-hover)] transition cursor-pointer"
      >
        <BellIcon size={18} />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 w-4 h-4 bg-[var(--color-danger)] text-[var(--color-danger-contrast)] text-xs font-bold rounded-[var(--r-full)] flex items-center justify-center">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-80 max-h-96 bg-[var(--color-workspace-panel)] border border-[var(--color-workspace-border)] rounded-[var(--r-md)] shadow-xl overflow-hidden z-50">
          <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--color-workspace-border)]">
            <span className="text-xs font-medium text-[var(--color-workspace-text)]">
              通知
            </span>
            {unread > 0 && (
              <button
                onClick={handleReadAll}
                className="text-xs text-[var(--color-accent)] hover:underline cursor-pointer"
              >
                全部已读
              </button>
            )}
          </div>
          <div className="overflow-y-auto max-h-80">
            {loading ? (
              <div className="flex items-center justify-center py-8">
                <div className="w-4 h-4 border-2 border-[var(--color-accent)] border-t-transparent rounded-[var(--r-full)] animate-spin" />
              </div>
            ) : notifications.length === 0 ? (
              <div className="text-center py-8 text-xs text-[var(--color-workspace-secondary)]">
                暂无通知
              </div>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  className={`px-4 py-3 border-b border-[var(--color-workspace-border)] hover:bg-[var(--color-workspace-hover)] transition cursor-pointer ${
                    !n.isRead ? 'bg-[var(--color-accent)]/5' : ''
                  }`}
                  onClick={() => handleClickNotification(n)}
                >
                  <div className="flex items-start gap-2">
                    {!n.isRead && (
                      <div className="w-1.5 h-1.5 mt-1.5 bg-[var(--color-accent)] rounded-[var(--r-full)] shrink-0" />
                    )}
                    <div className={!n.isRead ? '' : 'ml-[10px]'}>
                      <div className="text-xs font-medium text-[var(--color-workspace-text)]">
                        {n.title}
                      </div>
                      <div className="text-xs text-[var(--color-workspace-secondary)] mt-0.5 line-clamp-2">
                        {n.content}
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
