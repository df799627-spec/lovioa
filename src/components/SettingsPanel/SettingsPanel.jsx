import { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  CircleUserRound,
  Eye,
  LockKeyhole,
  Monitor,
  Moon,
  Sun,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useApp } from '../../context/AppContext';
import { useTheme } from '../../context/ThemeContext';
import './SettingsPanel.css';

const SECTIONS = [
  { key: 'account', icon: CircleUserRound },
  { key: 'appearance', icon: Monitor },
  { key: 'notifications', icon: Bell },
  { key: 'privacy', icon: LockKeyhole },
];

function readPreference(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value === 'true';
  } catch {
    return fallback;
  }
}

function writePreference(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Preferences still apply for the current session if storage is unavailable.
  }
}

export default function SettingsPanel({ open, onClose }) {
  const { t } = useTranslation();
  const { currentUser } = useApp();
  const { theme, setTheme } = useTheme();
  const [section, setSection] = useState('account');
  const [notifications, setNotifications] = useState(() => readPreference('pf_notifications', true));
  const [history, setHistory] = useState(() => readPreference('pf_history_enabled', true));

  useEffect(() => {
    if (!open) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, open]);

  if (!open) return null;

  const updateNotifications = (value) => {
    setNotifications(value);
    writePreference('pf_notifications', value);
  };

  const updateHistory = (value) => {
    setHistory(value);
    writePreference('pf_history_enabled', value);
  };

  return (
    <div
      className="settings-panel-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="settings-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-panel-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <aside className="settings-panel__sidebar">
          <div className="settings-panel__brand">
            <div className="settings-panel__brand-mark">
              <Monitor size={17} />
            </div>
            <div>
              <span className="settings-panel__eyebrow">{t('settingsPanel.eyebrow')}</span>
              <h2 id="settings-panel-title">{t('settingsPanel.title')}</h2>
            </div>
          </div>

          <nav className="settings-panel__nav" aria-label={t('settingsPanel.title')}>
            {SECTIONS.map(({ key, icon: Icon }) => (
              <button
                key={key}
                type="button"
                className={section === key ? 'is-active' : ''}
                onClick={() => setSection(key)}
              >
                <Icon size={16} />
                <span>{t(`settingsPanel.sections.${key}`)}</span>
              </button>
            ))}
          </nav>

          <p className="settings-panel__note">{t('settingsPanel.localNote')}</p>
        </aside>

        <div className="settings-panel__main">
          <header className="settings-panel__header">
            <div>
              <span className="settings-panel__eyebrow">{t('settingsPanel.sectionEyebrow')}</span>
              <h3>{t(`settingsPanel.sections.${section}`)}</h3>
            </div>
            <button type="button" className="settings-panel__close" onClick={onClose} aria-label={t('settingsPanel.close')}>
              <X size={19} />
            </button>
          </header>

          <div className="settings-panel__content">
            {section === 'account' && (
              <div className="settings-panel__stack">
                <div className="settings-panel__profile">
                  <img src={currentUser?.avatar} alt="" />
                  <div>
                    <strong>{currentUser?.username}</strong>
                    <span>{currentUser?.email}</span>
                  </div>
                  <span className="settings-panel__status">
                    <span />
                    {t('settingsPanel.account.active')}
                  </span>
                </div>
                <div className="settings-panel__info-grid">
                  <div>
                    <span>{t('settingsPanel.account.userId')}</span>
                    <strong>{currentUser?.id || '-'}</strong>
                  </div>
                  <div>
                    <span>{t('settingsPanel.account.accountType')}</span>
                    <strong>{currentUser?.isAdmin ? t('settingsPanel.account.admin') : t('settingsPanel.account.creator')}</strong>
                  </div>
                </div>
              </div>
            )}

            {section === 'appearance' && (
              <div className="settings-panel__stack">
                <div className="settings-panel__section-title">{t('settingsPanel.appearance.themeTitle')}</div>
                <div className="settings-panel__theme-grid">
                  <button
                    type="button"
                    className={`settings-panel__theme-option ${theme === 'editorial' ? 'is-active' : ''}`}
                    onClick={() => setTheme('editorial')}
                  >
                    <span className="settings-panel__theme-preview settings-panel__theme-preview--light"><Sun size={18} /></span>
                    <span>{t('settings.themeEditorial')}</span>
                    {theme === 'editorial' && <Check size={15} />}
                  </button>
                  <button
                    type="button"
                    className={`settings-panel__theme-option ${theme === 'studio' ? 'is-active' : ''}`}
                    onClick={() => setTheme('studio')}
                  >
                    <span className="settings-panel__theme-preview settings-panel__theme-preview--dark"><Moon size={18} /></span>
                    <span>{t('settings.themeStudio')}</span>
                    {theme === 'studio' && <Check size={15} />}
                  </button>
                </div>
                <p className="settings-panel__helper">{t('settingsPanel.appearance.themeHint')}</p>
              </div>
            )}

            {section === 'notifications' && (
              <div className="settings-panel__stack">
                <div className="settings-panel__section-title">{t('settingsPanel.notifications.title')}</div>
                <label className="settings-panel__toggle-row">
                  <span>
                    <strong>{t('settings.notificationsLabel')}</strong>
                    <small>{t('settings.notificationsHint')}</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={notifications}
                    onChange={(event) => updateNotifications(event.target.checked)}
                  />
                </label>
                <p className="settings-panel__helper">{t('settingsPanel.notifications.hint')}</p>
              </div>
            )}

            {section === 'privacy' && (
              <div className="settings-panel__stack">
                <div className="settings-panel__section-title">{t('settingsPanel.privacy.title')}</div>
                <label className="settings-panel__toggle-row">
                  <span>
                    <strong>{t('settingsPanel.privacy.historyTitle')}</strong>
                    <small>{t('settingsPanel.privacy.historyHint')}</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={history}
                    onChange={(event) => updateHistory(event.target.checked)}
                  />
                </label>
                <div className="settings-panel__privacy-callout">
                  <Eye size={16} />
                  <span>{t('settingsPanel.privacy.localOnly')}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
