import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

interface ToastItem {
  id: string;
  type: ToastType;
  message: string;
}

interface ToastContextType {
  toasts: ToastItem[];
  addToast: (type: ToastType, message: string) => void;
  removeToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextType | null>(null);

const TOAST_DURATION_MS = 3200;

const TYPE_ICON: Record<ToastType, ReactNode> = {
  success: <CheckCircle2 size={16} strokeWidth={2} />,
  error: <XCircle size={16} strokeWidth={2} />,
  info: <Info size={16} strokeWidth={2} />,
  warning: <AlertTriangle size={16} strokeWidth={2} />,
};

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      toasts: [],
      addToast: (_type: ToastType, message: string) => console.log(`[${_type}] ${message}`),
      removeToast: () => {},
    };
  }
  return ctx;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const counterRef = useRef(0);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (type: ToastType, message: string) => {
      const id = `toast-${++counterRef.current}-${Date.now()}`;
      setToasts((prev) => [...prev, { id, type, message }]);
      window.setTimeout(() => removeToast(id), TOAST_DURATION_MS);
    },
    [removeToast],
  );

  const value = useMemo(
    () => ({ toasts, addToast, removeToast }),
    [toasts, addToast, removeToast],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastContainer toasts={toasts} onClose={removeToast} />
    </ToastContext.Provider>
  );
}

export function useToastActions() {
  const ctx = useContext(ToastContext);
  const addToast = ctx?.addToast;
  const success = useCallback(
    (msg: string) => (addToast ? addToast('success', msg) : console.log(`[success] ${msg}`)),
    [addToast],
  );
  const error = useCallback(
    (msg: string) => (addToast ? addToast('error', msg) : console.log(`[error] ${msg}`)),
    [addToast],
  );
  const info = useCallback(
    (msg: string) => (addToast ? addToast('info', msg) : console.log(`[info] ${msg}`)),
    [addToast],
  );
  const warning = useCallback(
    (msg: string) => (addToast ? addToast('warning', msg) : console.log(`[warning] ${msg}`)),
    [addToast],
  );

  return useMemo(() => ({ success, error, info, warning }), [success, error, info, warning]);
}

function ToastContainer({
  toasts,
  onClose,
}: {
  toasts: ToastItem[];
  onClose: (id: string) => void;
}) {
  return (
    <div
      className="admin-toast-region"
      role="status"
      aria-live="polite"
      aria-atomic="false"
    >
      {toasts.map((toast) => (
        <div key={toast.id} className={`admin-toast admin-toast-${toast.type}`}>
          <span className="admin-toast-icon" aria-hidden="true">
            {TYPE_ICON[toast.type]}
          </span>
          <span className="admin-toast-message">{toast.message}</span>
          <button
            type="button"
            className="admin-toast-close"
            aria-label="关闭提示"
            onClick={() => onClose(toast.id)}
          >
            <X size={14} strokeWidth={2} />
          </button>
        </div>
      ))}
    </div>
  );
}
