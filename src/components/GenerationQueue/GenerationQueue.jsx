import {
  ArrowRight,
  Film,
  ImagePlus,
  ListTodo,
  LoaderCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useApp } from '../../context/AppContext';
import './GenerationQueue.css';

function getStatusKey(status) {
  if (status === 'running' || status === 'fast_running') return 'running';
  return 'queued';
}

function getKind(job) {
  const mode = String(job?.mode || '').toLowerCase();
  return mode.includes('video') ? 'video' : 'image';
}

function getProgress(job) {
  const progress = Number(job?.progress);
  if (!Number.isFinite(progress)) return null;
  return Math.max(0, Math.min(100, progress));
}

export default function GenerationQueue({ compact = false }) {
  const { t } = useTranslation();
  const { generationJobs } = useApp();
  const items = Array.isArray(generationJobs) ? generationJobs : [];

  return (
    <section className={`generation-queue${compact ? ' generation-queue--compact' : ''}`} id="jobs">
      <div className="generation-queue__header">
        <div className="generation-queue__title">
          <span className="generation-queue__icon"><ListTodo size={16} /></span>
          <div>
            <span className="generation-queue__eyebrow">{t('workspace.queue.eyebrow')}</span>
            <strong>{t('workspace.queue.title')}</strong>
          </div>
        </div>
        <Link className="generation-queue__link" to="/workspace">
          <span>{t('workspace.queue.openWorkspace')}</span>
          <ArrowRight size={13} />
        </Link>
      </div>

      {items.length > 0 ? (
        <div className="generation-queue__list">
          {items.map((job) => {
            const kind = getKind(job);
            const progress = getProgress(job);
            const statusKey = getStatusKey(job.status);
            return (
              <article className={`generation-queue__item generation-queue__item--${kind}`} key={job.id}>
                <span className="generation-queue__item-icon">
                  {kind === 'video' ? <Film size={16} /> : <ImagePlus size={16} />}
                </span>
                <div className="generation-queue__item-copy">
                  <div className="generation-queue__item-heading">
                    <strong>{kind === 'video' ? t('workspace.queue.video') : t('workspace.queue.image')}</strong>
                    <span className={`generation-queue__status is-${statusKey}`}>
                      <span />
                      {t(`workspace.status.${statusKey}`)}
                    </span>
                  </div>
                  <p title={job.prompt || job.promptZh || ''}>{job.prompt || job.promptZh || t('workspace.queue.title')}</p>
                  {progress !== null && (
                    <div className="generation-queue__progress" aria-label={`${progress}%`}>
                      <span style={{ width: `${progress}%` }} />
                    </div>
                  )}
                  <div className="generation-queue__meta">
                    <span>{job.model || t('workspace.queue.sync')}</span>
                    <span>{job.attemptCount ? `${job.attemptCount}/${job.maxAttempts || '-'}` : t('workspace.queue.sync')}</span>
                  </div>
                </div>
                <LoaderCircle size={16} className="generation-queue__loader is-spinning" aria-hidden="true" />
              </article>
            );
          })}
        </div>
      ) : (
        <div className="generation-queue__empty">
          <ListTodo size={18} />
          <span>{t('workspace.queue.emptyTitle')}</span>
          <small>{t('workspace.queue.emptyHint')}</small>
        </div>
      )}
    </section>
  );
}
