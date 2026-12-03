import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Heart, Copy, Check, Bookmark, BookmarkCheck, ImageOff } from 'lucide-react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { useApp } from '../../context/AppContext';
import { trackAction } from '../../services/analytics';
import ShareButton from '../ShareButton/ShareButton';
import Avatar from '../Avatar/Avatar';
import './PromptCard.css';

export default function PromptCard({ prompt, compact = false }) {
  const { likedIds, savedIds, toggleLike, toggleSave } = useApp();
  const { t, i18n } = useTranslation();
  const liked = likedIds.has(prompt.id);
  const saved = savedIds.has(prompt.id);
  const [copied, setCopied] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const isGenerated = prompt.category === 'Generated';
  const isChinese = (i18n.resolvedLanguage || i18n.language || '').toLowerCase().startsWith('zh');
  const displayPrompt = isChinese ? (prompt.promptZh || prompt.prompt) : prompt.prompt;
  const cardTitle = prompt.title || prompt.tags?.slice(0, 2).join(' · ') || prompt.category;
  const hasImage = Boolean(prompt.imageUrl) && !imgFailed;

  const handleCopy = (e) => {
    e.preventDefault();
    e.stopPropagation();
    navigator.clipboard.writeText(prompt.prompt).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      trackAction('act_copy_prompt', { promptId: prompt.id });
    });
  };

  const handleTry = (e) => {
    e.preventDefault();
    e.stopPropagation();
    window.dispatchEvent(new CustomEvent('__prompt_try__', {
      detail: {
        prompt: prompt.prompt,
      },
    }));
  };

  return (
    <motion.div
      className={`prompt-card ${compact ? 'prompt-card--compact' : ''}`}
      initial={false}
      animate={{ opacity: 1, y: 0 }}
    >
      <div className={`prompt-card__image-wrap ${hasImage ? '' : 'prompt-card__image-wrap--empty'}`}>
        <Link
          to={`/prompt/${prompt.id}`}
          className="prompt-card__image-link"
          aria-label={t('promptCard.viewPrompt')}
        >
          {hasImage ? (
            <img
              src={prompt.imageUrl}
              alt={prompt.category}
              className="prompt-card__image"
              loading="lazy"
              onError={() => setImgFailed(true)}
            />
          ) : (
            <div className="prompt-card__image-placeholder" role="img" aria-label={t('promptCard.imageUnavailable')}>
              <ImageOff size={24} aria-hidden="true" />
              <span>{t('promptCard.imageUnavailable')}</span>
            </div>
          )}
          {saved && (
            <div className="prompt-card__saved-badge">
              <BookmarkCheck size={13} />
            </div>
          )}
          {isGenerated && (
            <div className="prompt-grid__featured-label">{t('promptCard.generated')}</div>
          )}
        </Link>

        {/* Keep controls outside the detail link so interactive elements are valid. */}
        <div className="prompt-card__overlay">
          <div className="prompt-card__overlay-content">
            <p className="prompt-card__prompt-text">{displayPrompt}</p>
            <div className="prompt-card__overlay-actions">
              <ShareButton
                url={`/prompt/${prompt.id}`}
                title={`${displayPrompt.slice(0, 80)}...`}
              />
              <button
                type="button"
                className={`prompt-card__action-btn ${copied ? 'copied' : ''}`}
                onClick={handleCopy}
                title={t('promptCard.copyPrompt')}
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                <span>{copied ? t('promptCard.copied') : t('promptCard.copy')}</span>
              </button>
              <button
                type="button"
                className="prompt-card__try-btn"
                onClick={handleTry}
              >
                {t('promptCard.tryThis')} →
              </button>
            </div>
          </div>
        </div>
      </div>

      {compact && (
        <Link to={`/prompt/${prompt.id}`} className="prompt-card__content-link">
          <div className="prompt-card__content">
            <strong className="prompt-card__title">{cardTitle}</strong>
            <p className="prompt-card__excerpt">{displayPrompt}</p>
          </div>
        </Link>
      )}

      {/* Card footer */}
      <div className="prompt-card__footer">
        <div className="prompt-card__author">
          {prompt.author.userId ? (
            <Link
              to={`/profile/${prompt.author.userId}`}
              className="prompt-card__author-link"
            >
              <Avatar
                src={prompt.author.avatar}
                alt={prompt.author.name}
                name={prompt.author.name}
                seed={prompt.author.userId || prompt.author.name}
                className="prompt-card__avatar"
                iconSize={14}
              />
            </Link>
          ) : (
            <Avatar
              src={prompt.author.avatar}
              alt={prompt.author.name}
              name={prompt.author.name}
              seed={prompt.author.userId || prompt.author.name}
              className="prompt-card__avatar"
              iconSize={14}
            />
          )}
          <div className="prompt-card__author-info">
            {prompt.author.userId ? (
              <Link
                to={`/profile/${prompt.author.userId}`}
                className="prompt-card__author-link"
              >
                <span className="prompt-card__author-name">{prompt.author.name}</span>
              </Link>
            ) : (
              <span className="prompt-card__author-name">{prompt.author.name}</span>
            )}
            <span className="prompt-card__category">{prompt.category}</span>
          </div>
        </div>
        <div className="prompt-card__actions">
          <button
            type="button"
            className={`prompt-card__action ${liked ? 'liked' : ''}`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              toggleLike(prompt.id);
              trackAction('act_like', { promptId: prompt.id });
            }}
            aria-label={liked ? t('promptCard.unlike') : t('promptCard.like')}
          >
            <Heart size={13} fill={liked ? 'currentColor' : 'none'} />
            <span>{prompt.likes.toLocaleString()}</span>
          </button>
          <button
            type="button"
            className={`prompt-card__action ${saved ? 'saved' : ''}`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              toggleSave(prompt.id);
              trackAction('act_save', { promptId: prompt.id });
            }}
            aria-label={saved ? t('promptCard.unsave') : t('promptCard.save')}
          >
            <Bookmark size={13} fill={saved ? 'currentColor' : 'none'} />
          </button>
        </div>
      </div>
    </motion.div>
  );
}
