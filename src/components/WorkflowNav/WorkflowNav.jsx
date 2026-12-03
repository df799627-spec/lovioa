import { Clock3, Film, Frame, LayoutDashboard } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router-dom';
import './WorkflowNav.css';

const items = [
  { to: '/workspace', labelKey: 'nav.workspace', icon: LayoutDashboard, end: true },
  { to: '/workspace/canvas', labelKey: 'nav.canvas', icon: Frame },
  { to: '/video-studio', labelKey: 'nav.videoStudio', icon: Film },
  { to: '/history#jobs', labelKey: 'nav.jobsHistory', icon: Clock3 },
];

export default function WorkflowNav({ compact = false }) {
  const { t } = useTranslation();

  return (
    <nav className={`workflow-nav${compact ? ' workflow-nav--compact' : ''}`} aria-label="创作工作流">
      {items.map(({ to, labelKey, icon: Icon, end }) => {
        const label = t(labelKey);
        return (
        <NavLink
          className={({ isActive }) => `workflow-nav__item${isActive ? ' is-active' : ''}`}
          end={end}
          key={to}
          to={to}
          title={label}
        >
          <Icon size={14} aria-hidden="true" />
          <span>{label}</span>
        </NavLink>
        );
      })}
    </nav>
  );
}
