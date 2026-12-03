import api from '../../api/client';

const client = {
  get: <T>(url: string) =>
    api.get<T>(url.startsWith('/') ? url : `/${url}`),
  post: <T>(url: string, body?: unknown) =>
    api.post<T>(url.startsWith('/') ? url : `/${url}`, body),
  patch: <T>(url: string, body?: unknown) =>
    api.patch<T>(url.startsWith('/') ? url : `/${url}`, body),
  del: <T>(url: string) =>
    api.del<T>(url.startsWith('/') ? url : `/${url}`),
  login: (email: string, password: string) =>
    api.login(email, password),
  getToken: () => api.getToken(),
  setToken: (token: string | null, remember?: boolean) =>
    api.setToken(token, remember),
  setRuntimeToken: (token: string | null, scope: 'user' | 'admin' = 'admin') =>
    api.setRuntimeToken(token, scope),
};

export default client;
