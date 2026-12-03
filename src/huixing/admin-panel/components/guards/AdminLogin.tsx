import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api/client';

// Login attempt tracking (per-session)
const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_LOCKOUT_MINUTES = 15;

function getLoginAttempts(): number {
  try {
    return parseInt(localStorage.getItem('adminLoginAttempts') || '0', 10);
  } catch { return 0; }
}

function incrementLoginAttempts(): number {
  const next = getLoginAttempts() + 1;
  localStorage.setItem('adminLoginAttempts', String(next));
  if (next >= LOGIN_MAX_ATTEMPTS) {
    localStorage.setItem('adminLoginLockedUntil', String(Date.now() + LOGIN_LOCKOUT_MINUTES * 60 * 1000));
  }
  return next;
}

function resetLoginAttempts() {
  localStorage.removeItem('adminLoginAttempts');
  localStorage.removeItem('adminLoginLockedUntil');
}

function getLockoutTimeRemaining(): number {
  try {
    const until = parseInt(localStorage.getItem('adminLoginLockedUntil') || '0', 10);
    return Math.max(0, until - Date.now());
  } catch { return 0; }
}

export default function AdminLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [lockoutRemaining, setLockoutRemaining] = useState(0);

  useEffect(() => {
    document.title = '管理员登录 - 绘星管理后台';
    const remaining = getLockoutTimeRemaining();
    if (remaining > 0) {
      setLockoutRemaining(remaining);
      setError('登录尝试次数过多，请稍后再试');
    }
  }, []);

  // Countdown for lockout
  useEffect(() => {
    if (lockoutRemaining <= 0) return;
    const timer = setInterval(() => {
      const remaining = getLockoutTimeRemaining();
      setLockoutRemaining(remaining);
      if (remaining <= 0) {
        setError('');
        clearInterval(timer);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [lockoutRemaining]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password.trim()) {
      setError('请填写邮箱和密码');
      return;
    }

    // Check lockout
    if (getLockoutTimeRemaining() > 0) {
      setError('登录尝试次数过多，请稍后再试');
      return;
    }

    setLoading(true);
    setError('');

    try {
      // Do not send a previous admin or main-app token with the login
      // request, but keep both persisted sessions untouched.
      api.setRuntimeToken(null, 'admin');
      const res = await api.login(email.trim(), password);
      if (res.code !== 0 || !res.data) {
        const attempts = incrementLoginAttempts();
        const remaining = LOGIN_MAX_ATTEMPTS - attempts;
        setError(
          remaining > 0
            ? `${res.message || '登录失败'}，还剩 ${remaining} 次尝试机会`
            : '登录尝试次数过多，请 15 分钟后再试',
        );
        setLoading(false);
        return;
      }

      const user = res.data.user;
      const role: string = user?.role || '';

      if (role !== 'admin' && role !== 'superadmin') {
        setError('无管理员权限，请使用管理员账号登录');
        setLoading(false);
        return;
      }

      // Success — reset attempt counter
      resetLoginAttempts();

      localStorage.setItem('adminUser', JSON.stringify(user));
      localStorage.setItem('adminToken', res.data.token);
      const refreshToken = res.data.refresh_token || res.data.refreshToken;
      if (refreshToken) localStorage.setItem('admin_refresh_token', refreshToken);
      api.setRuntimeToken(res.data.token, 'admin');

      navigate('/');
    } catch {
      setError('登录请求失败');
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--color-brand-bg)',
      }}
    >
      <div
        style={{
          background: 'var(--color-workspace-panel)',
          border: '1px solid var(--color-workspace-border)',
          borderRadius: 'var(--r-xl)',
          padding: 'var(--spacing-10)',
          width: 400,
          maxWidth: '90vw',
          boxShadow: 'var(--shadow-xl)',
        }}
      >
        <div style={{ textAlign: 'center', marginBottom: 'var(--spacing-8)' }}>
          <h1
            style={{
              fontSize: 'var(--text-2xl)',
              fontWeight: 700,
              margin: '0 0 var(--spacing-2)',
              color: 'var(--color-brand-text)',
            }}
          >
            管理员登录
          </h1>
          <p
            style={{
              fontSize: 'var(--text-base)',
              margin: 0,
              color: 'var(--color-workspace-secondary)',
            }}
          >
            绘星 · 管理后台
          </p>
        </div>

        {error && (
          <div
            style={{
              background: 'var(--color-status-danger-muted)',
              border: '1px solid var(--color-status-danger-border)',
              color: 'var(--color-status-danger)',
              fontSize: 'var(--text-base)',
              borderRadius: 'var(--r-md)',
              padding: 'var(--spacing-2) var(--spacing-4)',
              marginBottom: 'var(--spacing-4)',
              textAlign: 'center',
            }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <label
            style={{
              fontSize: 'var(--text-xs)',
              color: 'var(--color-workspace-secondary)',
              display: 'block',
              marginBottom: 'var(--spacing-2)',
            }}
          >
            邮箱
          </label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="admin@example.com"
            autoComplete="username"
            autoFocus
            className="ui-form-field"
            style={{
              width: '100%',
              background: 'var(--color-workspace-input)',
              border: '1px solid var(--color-workspace-border)',
              borderRadius: 'var(--r-md)',
              padding: 'var(--spacing-3) var(--spacing-4)',
              fontSize: 'var(--text-base)',
              color: 'var(--color-brand-text)',
              outline: 'none',
              boxSizing: 'border-box',
              marginBottom: 'var(--spacing-4)',
            }}
          />

          <label
            style={{
              fontSize: 'var(--text-xs)',
              color: 'var(--color-workspace-secondary)',
              display: 'block',
              marginBottom: 'var(--spacing-2)',
            }}
          >
            密码
          </label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            autoComplete="current-password"
            className="ui-form-field"
            style={{
              width: '100%',
              background: 'var(--color-workspace-input)',
              border: '1px solid var(--color-workspace-border)',
              borderRadius: 'var(--r-md)',
              padding: 'var(--spacing-3) var(--spacing-4)',
              fontSize: 'var(--text-base)',
              color: 'var(--color-brand-text)',
              outline: 'none',
              boxSizing: 'border-box',
              marginBottom: 'var(--spacing-7)',
            }}
          />

          <button
            type="submit"
            disabled={loading}
            style={{
              width: '100%',
              padding: 'var(--spacing-3) 0',
              borderRadius: 'var(--r-md)',
              fontSize: 'var(--text-base)',
              fontWeight: 600,
              color: 'var(--color-accent-contrast)',
              cursor: loading ? 'not-allowed' : 'pointer',
              border: 'none',
              opacity: loading ? 0.5 : 1,
              background: 'var(--color-accent)',
            }}
          >
            {loading ? '验证中...' : '登录'}
          </button>
        </form>
      </div>
    </div>
  );
}
