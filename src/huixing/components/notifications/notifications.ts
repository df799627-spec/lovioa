import api from '../../api/client';

export interface NotificationItem {
  id: string;
  userId: string;
  type: string;
  title: string;
  content: string;
  link?: string;
  isRead: boolean;
  createdAt: number;
}

export async function getNotifications(page = 1, limit = 20) {
  return api.get<{ items: NotificationItem[]; total: number }>(
    `/comic/v2/notifications?page=${page}&limit=${limit}`,
  );
}

export async function getUnreadCount() {
  return api.get<{ count: number }>('/comic/v2/notifications/unread-count');
}

export async function markAsRead(id: string) {
  return api.patch(`/comic/v2/notifications/${id}/read`);
}

export async function markAllRead() {
  return api.patch('/comic/v2/notifications/read-all');
}

export async function getAnnouncements() {
  return api.get<{ items: any[]; total: number }>('/comic/v2/announcements');
}