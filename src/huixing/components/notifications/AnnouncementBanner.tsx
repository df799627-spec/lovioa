import { useState, useEffect } from 'react';
import { getAnnouncements } from './notifications';
import api from '../../api/client';
import { useAuthStore } from '../../store/useAuthStore';

const BANNER_TYPES: Record<
  string,
  { bg: string; border: string; text: string; icon: string }
> = {
  info: {
    bg: 'bg-[var(--color-info-muted)]',
    border: 'border-[var(--color-info-muted)]',
    text: 'text-[var(--color-info)]',
    icon: 'i',
  },
  warning: {
    bg: 'bg-[var(--color-warning-muted)]',
    border: 'border-[var(--color-warning-muted)]',
    text: 'text-[var(--color-warning)]',
    icon: '!',
  },
  update: {
    bg: 'bg-[var(--color-success-muted)]',
    border: 'border-[var(--color-success-muted)]',
    text: 'text-[var(--color-success)]',
    icon: '*',
  },
  maintenance: {
    bg: 'bg-[var(--color-warning-muted)]',
    border: 'border-[var(--color-warning-muted)]',
    text: 'text-[var(--color-warning)]',
    icon: '#',
  },
};

export default function AnnouncementBanner() {
  const user = useAuthStore((state) => state.user);
  const authenticated = api.isAuthenticated() || Boolean(user);
  const [announcement, setAnnouncement] = useState<any>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!authenticated) {
      setAnnouncement(null);
      return;
    }
    getAnnouncements()
      .then((res) => {
        if (res.ok && res.data?.items?.length) {
          setAnnouncement(res.data.items[0]);
        }
      })
      .catch(() => {});
  }, [authenticated]);

  if (!announcement || dismissed) return null;

  const style = BANNER_TYPES[announcement.type] || BANNER_TYPES.info;

  return (
    <div
      className={`flex items-center gap-3 px-6 py-2 ${style.bg} border-b ${style.border}`}
    >
      <span className="text-base">{style.icon}</span>
      <span className={`text-xs ${style.text} flex-1`}>
        {announcement.content || announcement.title}
      </span>
      <button
        onClick={() => setDismissed(true)}
        className="text-xs text-[var(--color-workspace-secondary)] hover:text-[var(--color-workspace-text)] cursor-pointer"
      >
        x
      </button>
    </div>
  );
}
