import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import api from '../../api/client';

export default function AdminGuard({ children }: { children: React.ReactNode }) {
  const [checked, setChecked] = useState(false);
  const [hasAccess, setHasAccess] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem('adminToken');
    const userStr = localStorage.getItem('adminUser');

    if (!token || !userStr) {
      api.setRuntimeToken(null, 'admin');
      setHasAccess(false);
      setChecked(true);
      return;
    }

    // Use a runtime-only token so entering the admin console cannot log the
    // main application user out.
    if (api.getToken() !== token) {
      api.setRuntimeToken(token, 'admin');
    }

    // 向后端验证 token 有效性
    api
      .get<{ id: string; role: string }>('/comic/v2/admin/stats')
      .then((res) => {
        if (res.ok) {
          setHasAccess(true);
        } else {
          api.setRuntimeToken(null, 'admin');
          localStorage.removeItem('adminToken');
          localStorage.removeItem('adminUser');
          setHasAccess(false);
        }
        setChecked(true);
      })
      .catch(() => {
        api.setRuntimeToken(null, 'admin');
        localStorage.removeItem('adminToken');
        localStorage.removeItem('adminUser');
        setHasAccess(false);
        setChecked(true);
      });
    // Revalidating on every child route change causes navigation flicker and
    // can race with the page requests.
  }, []);

  if (!checked) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--color-brand-bg)',
          color: 'var(--color-workspace-secondary)',
          fontSize: 'var(--text-base)',
        }}
      >
        验证身份...
      </div>
    );
  }

  if (!hasAccess) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}
