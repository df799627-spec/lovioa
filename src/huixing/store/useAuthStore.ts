import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import api from '../api/client';

export interface UserData {
  id: string;
  email: string;
  nickname: string;
  avatarUrl: string;
  credits: number;
  role: string;
  subscriptionTier?: 'free' | 'standard' | 'pro';
  [key: string]: any;
}

interface AuthState {
  user: UserData | null;
  loading: boolean;
  initialized: boolean;
  fetchMe: () => Promise<void>;
  setUser: (user: UserData | null) => void;
  clearUser: () => void;
}

let fetchMePromise: Promise<void> | null = null;

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      loading: false,
      initialized: false,

      fetchMe: async () => {
        if (fetchMePromise) return fetchMePromise;

        fetchMePromise = (async () => {
          if (!api.isAuthenticated()) {
            set({ user: null, loading: false, initialized: true });
            return;
          }
          set({ loading: true });
          try {
            const res = await api.getMe();
            if (res.code === 0 && res.data) {
              set({ user: res.data, loading: false, initialized: true });
            } else {
              set({ user: null, loading: false, initialized: true });
            }
          } catch {
            set({ user: null, loading: false, initialized: true });
          }
        })().finally(() => {
          fetchMePromise = null;
        });

        return fetchMePromise;
      },

      setUser: (user) => set({ user }),
      clearUser: () => {
        // 清除 localStorage 中的 persist 数据
        localStorage.removeItem('auth-store');
        set({ user: null });
      },
    }),
    {
      name: 'auth-store',
      partialize: (state) => ({ user: state.user }),
    },
  ),
);
