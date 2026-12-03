import AdminApp from './App';
import { ToastProvider } from './components/common/Toast';
import './index.css';

export default function AdminEntry() {
  return (
    <div className="admin-entry admin-scope">
      <ToastProvider>
        <AdminApp />
      </ToastProvider>
    </div>
  );
}
