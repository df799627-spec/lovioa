import { useEffect, useState } from 'react';

export interface AdminSessionUser {
  id?: string;
  email?: string;
  nickname?: string;
  role?: string;
}

interface AdminSession {
  user: AdminSessionUser | null;
  role: string;
  isSuperAdmin: boolean;
}

function readUser(): AdminSessionUser | null {
  try {
    const raw = localStorage.getItem('adminUser');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as AdminSessionUser) : null;
  } catch {
    return null;
  }
}

/**
 * 读取当前管理员会话。
 * 订阅 storage 事件，使多标签页下的登录/登出可以同步。
 */
export function useAdminSession(): AdminSession {
  const [user, setUser] = useState<AdminSessionUser | null>(readUser);

  useEffect(() => {
    const sync = () => setUser(readUser());
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  const role = user?.role || 'admin';

  return {
    user,
    role,
    isSuperAdmin: role === 'superadmin',
  };
}
